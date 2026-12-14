import type { TravelPlace } from './travelPlaces.ts'
import { isTravelDate } from './travelPlaces.ts'
import { TravelApiError, type TravelApi } from './travelCloud.ts'

export const TRAVEL_GROUPS_KEY = 'baro.travel-groups.v1'
export const MAX_TRAVEL_GROUPS = 50
export const MAX_TRAVEL_GROUP_NAME = 40
export type TravelGroup = {
	id: string
	name: string
	startDate: string
	endDate: string
	placeIds: string[]
}
export type TravelGroupsProfile = { groups: TravelGroup[]; revision: number }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const placeId = /^[a-z0-9][a-z0-9-]{0,79}$/i
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const copy = (g: TravelGroup): TravelGroup => ({
	...g,
	placeIds: [...g.placeIds],
})
const conflict = () =>
	new TravelApiError(
		409,
		'다른 기기나 탭에서 같은 여행을 수정했어요. 입력은 유지했으니 최신 내용을 확인해주세요.',
		'WRITE_CONFLICT',
	)
const deleted = () =>
	new TravelApiError(
		404,
		'다른 기기나 탭에서 삭제한 여행이에요. 장소는 그대로 보존돼요.',
		'TARGET_DELETED',
	)

export function validateTravelGroup(value: unknown): TravelGroup {
	if (!value || typeof value !== 'object' || Array.isArray(value))
		throw new Error('여행 정보를 확인해주세요.')
	if (
		Object.keys(value).some(
			key => !['id', 'name', 'startDate', 'endDate', 'placeIds'].includes(key),
		)
	)
		throw new Error('지원하지 않는 여행 정보가 있어요. 원본을 보존해요.')
	const g = value as TravelGroup
	if (typeof g.id !== 'string' || !uuid.test(g.id))
		throw new Error('여행 식별자를 확인해주세요.')
	if (typeof g.name !== 'string') throw new Error('여행 이름을 입력해주세요.')
	const name = g.name.trim().normalize('NFC')
	if (
		!name ||
		name.length > MAX_TRAVEL_GROUP_NAME ||
		/[\u0000-\u001f\u007f]/.test(name)
	)
		throw new Error('여행 이름은 1~40자로 입력해주세요.')
	if (!isTravelDate(g.startDate) || !isTravelDate(g.endDate))
		throw new Error('여행 시작일과 종료일을 선택해주세요.')
	if (g.startDate > g.endDate)
		throw new Error('종료일은 시작일보다 빠를 수 없어요.')
	if (
		!Array.isArray(g.placeIds) ||
		g.placeIds.length > 200 ||
		new Set(g.placeIds).size !== g.placeIds.length ||
		g.placeIds.some(id => typeof id !== 'string' || !placeId.test(id))
	)
		throw new Error('여행에 연결할 장소를 확인해주세요.')
	return {
		id: g.id.toLowerCase(),
		name,
		startDate: g.startDate,
		endDate: g.endDate,
		placeIds: [...g.placeIds],
	}
}
function readGroups(value: unknown): TravelGroup[] {
	if (!Array.isArray(value) || value.length > MAX_TRAVEL_GROUPS)
		throw new Error('여행 묶음은 최대 50개까지 저장할 수 있어요.')
	const groups = value.map(validateTravelGroup)
	if (new Set(groups.map(g => g.id)).size !== groups.length)
		throw new Error('여행 식별자가 중복됐어요.')
	return groups
}
export function restoreTravelGroups(raw: string | null): {
	items: TravelGroup[]
	readOnly: boolean
	warning: string
} {
	if (raw === null) return { items: [], readOnly: false, warning: '' }
	try {
		const parsed = JSON.parse(raw)
		if (parsed?.version !== 1) throw new Error()
		return { items: readGroups(parsed.items), readOnly: false, warning: '' }
	} catch {
		return {
			items: [],
			readOnly: true,
			warning:
				'여행 묶음 원본을 확인하지 못했어요. 원본을 보존하기 위해 읽기 전용으로 표시해요.',
		}
	}
}
export function serializeTravelGroups(items: TravelGroup[]) {
	return JSON.stringify({ version: 1, items: readGroups(items) })
}
export function readTravelGroupsProfile(value: unknown): TravelGroupsProfile {
	if (!value || typeof value !== 'object')
		throw new Error('여행 묶음 응답을 확인하지 못했어요.')
	const p = value as TravelGroupsProfile
	if (!Number.isSafeInteger(p.revision) || p.revision < 0)
		throw new Error('여행 묶음 저장 조건을 확인하지 못했어요.')
	return { groups: readGroups(p.groups), revision: p.revision }
}
export function travelGroupPlaces(
	places: TravelPlace[],
	group: TravelGroup | null,
) {
	if (!group) return places
	const ids = new Set(group.placeIds)
	return places.filter(place => ids.has(place.id))
}
export function travelGroupTimelinePlaces(
	places: TravelPlace[],
	group: TravelGroup | null,
) {
	const filtered = travelGroupPlaces(places, group)
	return group
		? filtered.map(place => ({
				...place,
				visits: place.visits?.filter(
					v => v.date >= group.startDate && v.date <= group.endDate,
				),
			}))
		: filtered
}

/** Capture the form baseline once; apply only its intent to each latest snapshot. */
export function saveTravelGroup(
	value: TravelGroup,
	original: TravelGroup | null = null,
) {
	const desired = validateTravelGroup(value),
		baseline = original && copy(original)
	return (latest: TravelGroup[]) => {
		const stored = latest.find(g => g.id === desired.id)
		if (baseline && (baseline.id !== desired.id || !stored)) throw deleted()
		if (!baseline) {
			if (stored) {
				if (same(stored, desired)) return latest
				throw conflict()
			}
			if (latest.length >= MAX_TRAVEL_GROUPS)
				throw new Error('여행 묶음은 최대 50개까지 저장할 수 있어요.')
			return [...latest, copy(desired)]
		}
		const merged = copy(stored!)
		if (desired.name !== baseline.name) {
			if (stored!.name !== baseline.name && stored!.name !== desired.name)
				throw conflict()
			merged.name = desired.name
		}
		const beforeDates = [baseline.startDate, baseline.endDate],
			wantedDates = [desired.startDate, desired.endDate],
			latestDates = [stored!.startDate, stored!.endDate]
		if (!same(beforeDates, wantedDates)) {
			if (!same(latestDates, beforeDates) && !same(latestDates, wantedDates))
				throw conflict()
			merged.startDate = desired.startDate
			merged.endDate = desired.endDate
		}
		// Membership is a per-place intention, not a replacement of a stale array.
		const removed = new Set(
			baseline.placeIds.filter(id => !desired.placeIds.includes(id)),
		)
		const added = desired.placeIds.filter(id => !baseline.placeIds.includes(id))
		merged.placeIds = [
			...stored!.placeIds.filter(id => !removed.has(id)),
			...added.filter(id => !stored!.placeIds.includes(id)),
		]
		return latest.map(g =>
			g.id === desired.id ? validateTravelGroup(merged) : g,
		)
	}
}
export function removeTravelGroup(id: string, original?: TravelGroup) {
	const baseline = original && copy(original)
	return (latest: TravelGroup[]) => {
		const stored = latest.find(g => g.id === id)
		if (baseline && stored && !same(stored, baseline)) throw conflict()
		return latest.filter(g => g.id !== id)
	}
}
export function linkTravelGroupPlace(
	id: string,
	target: string,
	original?: TravelGroup,
) {
	const baseline = original && copy(original)
	return (latest: TravelGroup[]) => {
		const group = latest.find(g => g.id === id)
		if (!group) throw deleted()
		if (
			baseline &&
			(baseline.id !== id ||
				baseline.name !== group.name ||
				baseline.startDate !== group.startDate ||
				baseline.endDate !== group.endDate)
		)
			throw conflict()
		if (group.placeIds.includes(target)) return latest
		return latest.map(g =>
			g.id === id
				? validateTravelGroup({ ...g, placeIds: [...g.placeIds, target] })
				: g,
		)
	}
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>
export type TravelGroupsCloudState = {
	items: TravelGroup[]
	ready: boolean
	loading: boolean
	busy: boolean
	connected: boolean
	warning: string
}
export const travelGroupsCacheKey = (owner: string) =>
	`baro.travel-groups-account.v1.${owner}`
const importKey = (owner: string) => `baro.travel-groups-import.v1.${owner}`
export type GuestGroupImport = {
	count: number
	available: boolean
	reason: string
}

/** Explicit import requires the completed place import's collision-safe mapping. */
export function planGuestTravelGroups(
	groups: TravelGroup[],
	owner: string,
	storage: Storage,
	accountPlaces: TravelPlace[],
) {
	const source = readGroups(groups)
	const hasPlaces = source.some(g => g.placeIds.length)
	let mapping: Record<string, string> = {}
	if (hasPlaces) {
		let receipt
		try {
			receipt = JSON.parse(
				storage.getItem(`baro.travel-import.v1.${owner}`) || 'null',
			)
		} catch {
			throw new Error(
				'장소 가져오기 기록을 확인하지 못했어요. 기기 원본은 그대로 보존돼요.',
			)
		}
		if (
			!receipt ||
			![1, 2].includes(receipt.version) ||
			receipt.owner !== owner ||
			receipt.completed !== true ||
			!receipt.placeIds ||
			typeof receipt.placeIds !== 'object' ||
			Array.isArray(receipt.placeIds)
		)
			throw new Error(
				'먼저 이 기기의 여행 장소를 계정으로 가져온 뒤 다시 시도해주세요.',
			)
		mapping = receipt.placeIds
	}
	const availableIds = new Set(accountPlaces.map(p => p.id))
	return source
		.map(g => ({
			...g,
			placeIds: g.placeIds.map(id => {
				const target = Object.hasOwn(mapping, id) ? mapping[id] : undefined
				if (
					typeof target !== 'string' ||
					!placeId.test(target) ||
					!availableIds.has(target)
				)
					throw new Error(
						'가져온 장소 일부를 계정에서 확인하지 못했어요. 삭제한 장소를 다시 만들지 않고 멈췄어요.',
					)
				return target
			}),
		}))
		.map(validateTravelGroup)
}

export class AccountTravelGroupsStore {
	private state: TravelGroupsCloudState = {
		items: [],
		ready: false,
		loading: false,
		busy: false,
		connected: false,
		warning: '',
	}
	private listeners = new Set<() => void>()
	private controller = new AbortController()
	private active = true
	private epoch = 0
	private owner: string
	private api: TravelApi
	private storage: Storage
	constructor(owner: string, api: TravelApi, storage: Storage) {
		this.owner = owner
		this.api = api
		this.storage = storage
		try {
			const cache = JSON.parse(
				storage.getItem(travelGroupsCacheKey(owner)) || 'null',
			)
			if (cache?.version === 1 && cache.owner === owner)
				this.state.items = readGroups(cache.groups)
		} catch {}
	}
	getSnapshot = () => this.state
	subscribe = (fn: () => void) => {
		this.listeners.add(fn)
		return () => {
			this.listeners.delete(fn)
		}
	}
	activate() {
		if (!this.active) {
			this.active = true
			this.epoch++
			this.controller = new AbortController()
			this.publish({ loading: false, busy: false })
		}
	}
	dispose() {
		this.active = false
		this.epoch++
		this.controller.abort()
	}
	private publish(patch: Partial<TravelGroupsCloudState>) {
		if (this.active) {
			this.state = { ...this.state, ...patch }
			this.listeners.forEach(fn => fn())
		}
	}
	private persist() {
		try {
			this.storage.setItem(
				travelGroupsCacheKey(this.owner),
				JSON.stringify({
					version: 1,
					owner: this.owner,
					groups: this.state.items,
				}),
			)
		} catch {
			this.publish({
				warning: '계정에는 저장됐지만 기기에 여행 묶음을 보관하지 못했어요.',
			})
		}
	}
	private async request(method = 'GET', body?: unknown) {
		const epoch = this.epoch
		const response = await this.api.request<{ data: unknown }>(
			'/travel-groups',
			method,
			body,
			this.controller.signal,
		)
		if (!this.active || epoch !== this.epoch)
			throw new DOMException('계정이 변경됐어요.', 'AbortError')
		return readTravelGroupsProfile(response.data)
	}
	private message(error: unknown) {
		return error instanceof TravelApiError &&
			error.status === 404 &&
			error.code !== 'TARGET_DELETED'
			? '여행 묶음 서버가 아직 준비되지 않았거나 연결한 장소가 삭제됐어요. 동기화 후 다시 시도해주세요.'
			: error instanceof Error
				? error.message
				: '여행 묶음을 저장하지 못했어요.'
	}
	async refresh() {
		if (!this.active || this.state.busy || this.state.loading) return
		const epoch = this.epoch
		this.publish({ loading: true, warning: '' })
		try {
			const p = await this.request()
			this.publish({ items: p.groups, connected: true })
			this.persist()
		} catch (error) {
			if (epoch === this.epoch)
				this.publish({ connected: false, warning: this.message(error) })
		} finally {
			if (epoch === this.epoch) this.publish({ ready: true, loading: false })
		}
	}
	async mutate(change: (latest: TravelGroup[]) => TravelGroup[]) {
		if (!this.active || !this.state.connected || this.state.loading)
			return '여행 묶음을 동기화한 후 다시 시도해주세요.'
		if (this.state.busy) return '여행 묶음 저장이 끝난 후 다시 시도해주세요.'
		const epoch = this.epoch
		this.publish({ busy: true, warning: '' })
		try {
			for (let attempt = 0; attempt < 3; attempt++) {
				let latest: TravelGroupsProfile
				try {
					latest = await this.request()
				} catch (error) {
					this.publish({ connected: false })
					throw error
				}
				let next: TravelGroup[]
				try {
					next = readGroups(change(latest.groups))
				} catch (error) {
					this.publish({ items: latest.groups })
					this.persist()
					throw error
				}
				if (same(next, latest.groups)) {
					this.publish({ items: latest.groups })
					this.persist()
					return null
				}
				try {
					const saved = await this.request('PUT', {
						groups: next,
						expectedRevision: latest.revision,
					})
					this.publish({ items: saved.groups })
					this.persist()
					return null
				} catch (error) {
					if (
						!(error instanceof TravelApiError) ||
						error.status !== 409 ||
						error.code !== 'REVISION_CONFLICT'
					)
						throw error
				}
			}
			throw new Error(
				'다른 기기에서 여행을 계속 변경하고 있어요. 동기화 후 다시 시도해주세요.',
			)
		} catch (error) {
			if (!this.active || epoch !== this.epoch)
				return '계정이 변경되어 작업을 중단했어요.'
			const warning = this.message(error)
			this.publish({
				warning,
				...(error instanceof TypeError ||
				(error instanceof TravelApiError &&
					(error.status === 401 || error.status >= 500))
					? { connected: false }
					: {}),
			})
			return warning
		} finally {
			if (epoch === this.epoch) this.publish({ busy: false })
		}
	}
	save = (group: TravelGroup, original?: TravelGroup | null) => {
		try {
			return this.mutate(
				saveTravelGroup(
					group,
					original === undefined
						? this.state.items.find(g => g.id === group.id) || null
						: original,
				),
			)
		} catch (error) {
			return Promise.resolve(this.message(error))
		}
	}
	remove = (id: string, original?: TravelGroup) =>
		this.mutate(
			removeTravelGroup(
				id,
				original || this.state.items.find(g => g.id === id),
			),
		)
	linkPlace = (id: string, place: string, original?: TravelGroup) =>
		this.mutate(
			linkTravelGroupPlace(
				id,
				place,
				original || this.state.items.find(g => g.id === id),
			),
		)
	async importGuest(groups: TravelGroup[], accountPlaces: TravelPlace[]) {
		if (
			!this.active ||
			!this.state.connected ||
			this.state.loading ||
			this.state.busy
		)
			return '여행 묶음을 동기화한 후 다시 시도해주세요.'
		let mapped: TravelGroup[],
			source: string,
			receipt: {
				version: 1
				owner: string
				source: string
				completed: boolean
			} | null = null
		try {
			source = serializeTravelGroups(groups)
			mapped = planGuestTravelGroups(
				groups,
				this.owner,
				this.storage,
				accountPlaces,
			)
			const raw = this.storage.getItem(importKey(this.owner))
			if (raw) {
				receipt = JSON.parse(raw)
				if (
					receipt?.version !== 1 ||
					receipt.owner !== this.owner ||
					typeof receipt.source !== 'string' ||
					typeof receipt.completed !== 'boolean'
				)
					throw new Error(
						'여행 묶음 가져오기 상태를 확인하지 못했어요. 기기 원본은 보존돼요.',
					)
				if (receipt.source !== source)
					throw new Error(
						'이 기기에서 가져온 뒤 여행 묶음이 바뀌었어요. 원본을 보존하고 자동으로 다시 가져오지 않아요.',
					)
				if (receipt.completed)
					return '이미 이 기기의 여행 묶음을 계정으로 가져왔어요.'
			} else
				this.storage.setItem(
					importKey(this.owner),
					JSON.stringify({
						version: 1,
						owner: this.owner,
						source,
						completed: false,
					}),
				)
		} catch (error) {
			return this.message(error)
		}
		const pending = !!receipt
		const error = await this.mutate(latest => {
			if (pending) {
				if (
					mapped.every(g =>
						latest.some(saved => saved.id === g.id && same(saved, g)),
					)
				)
					return latest
				throw new Error(
					'이전 가져오기의 저장 여부를 확인하지 못했어요. 삭제한 여행을 다시 만들지 않고 멈췄어요. 기기 원본은 보존돼요.',
				)
			}
			return mapped.reduce((next, g) => saveTravelGroup(g, null)(next), latest)
		})
		if (error) return error
		try {
			this.storage.setItem(
				importKey(this.owner),
				JSON.stringify({
					version: 1,
					owner: this.owner,
					source,
					completed: true,
				}),
			)
			return null
		} catch {
			return '계정에는 가져왔지만 기기에 완료 상태를 저장하지 못했어요. 기기 원본은 그대로 보존돼요.'
		}
	}
}
