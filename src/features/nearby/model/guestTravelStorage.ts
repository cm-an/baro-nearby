import {
	removeTravelVisit,
	upsertTravelPlaceWithVisit,
	upsertTravelVisit,
	type TravelPlace,
	type TravelVisit,
} from './travelPlaces.ts'
import type { TravelRecord } from './travel.ts'

export type GuestStorageLock = <T>(
	name: string,
	work: () => T | Promise<T>,
) => Promise<T>

type Restored<T> = {
	value: T
	readOnly: boolean
	warning: string
	needsWrite?: boolean
}
export type GuestStorageSnapshot<T> = Restored<T> & {
	ready: boolean
	memoryOnly?: boolean
}
type Options<T> = {
	key: string
	initial: T
	read: () => Restored<T>
	write: (value: T) => void
	withLock?: GuestStorageLock
	// Nearby lists retry queued intents only on another explicit user update.
	// Travel records keep their existing memory-only behavior by default.
	retryMemoryOnUpdate?: boolean
}

const temporaryWarning =
	'기기에 저장하지 못했어요. 이번 방문에서만 기록이 유지돼요.'
const lockWarning =
	'이 브라우저에서는 여러 탭에 안전하게 저장할 수 없어 이번 방문에서만 기록이 유지돼요.'
const readOnlyError = '원본을 보존하기 위해 읽기 전용으로 표시해요.'

export function browserGuestStorageLock(): GuestStorageLock | undefined {
	if (typeof navigator === 'undefined' || !navigator.locks?.request) return
	return async <T>(name: string, work: () => T | Promise<T>): Promise<T> =>
		await navigator.locks.request(name, { mode: 'exclusive' }, () => work())
}

// A store represents one page. Hooks retain it when their screen unmounts, so a
// failed write remains available in memory and is never silently retried later.
export function createGuestStorage<T>(options: Options<T>) {
	let snapshot: GuestStorageSnapshot<T> = {
		value: options.initial,
		ready: false,
		readOnly: false,
		warning: '',
	}
	let memoryOnly = false
	let memoryWarning = ''
	let queue = Promise.resolve()
	let pendingMutations: ((value: T) => T)[] = []
	const listeners = new Set<() => void>()
	function publish(next: GuestStorageSnapshot<T>) {
		snapshot = { ...next, memoryOnly }
		for (const listener of listeners) listener()
	}
	function keepInMemory(mutation: (value: T) => T, warning: string) {
		const value = mutation(snapshot.value)
		if (options.retryMemoryOnUpdate) pendingMutations.push(mutation)
		memoryOnly = true
		memoryWarning ||= warning
		publish({ ...snapshot, value, ready: true, warning: memoryWarning })
		return null
	}
	async function perform(mutation: (value: T) => T): Promise<string | null> {
		if (!snapshot.ready) return '기록을 불러온 후 다시 시도해주세요.'
		if (snapshot.readOnly) return readOnlyError
		try {
			if (memoryOnly && !options.retryMemoryOnUpdate)
				return keepInMemory(mutation, memoryWarning || temporaryWarning)
			if (!options.withLock) return keepInMemory(mutation, lockWarning)
			let entered = false
			try {
				return await options.withLock(`baro:guest-write:${options.key}`, () => {
					entered = true
					let latest: Restored<T>
					try {
						latest = options.read()
					} catch {
						return keepInMemory(mutation, temporaryWarning)
					}
					if (latest.readOnly) {
						publish({
							...latest,
							...(memoryOnly ? { value: snapshot.value } : {}),
							ready: true,
						})
						return latest.warning || readOnlyError
					}
					let value: T
					const mutations = options.retryMemoryOnUpdate
						? [...pendingMutations, mutation]
						: [mutation]
					try {
						value = mutations.reduce((next, apply) => apply(next), latest.value)
					} catch (error) {
						publish({
							...latest,
							...(memoryOnly ? { value: snapshot.value } : {}),
							ready: true,
						})
						throw error
					}
					try {
						options.write(value)
						pendingMutations = []
						memoryOnly = false
						memoryWarning = ''
						publish({ value, ready: true, readOnly: false, warning: '' })
					} catch {
						memoryOnly = true
						memoryWarning = temporaryWarning
						if (options.retryMemoryOnUpdate) pendingMutations = mutations
						publish({
							value,
							ready: true,
							readOnly: false,
							warning: temporaryWarning,
						})
					}
					return null
				})
			} catch (error) {
				if (!entered) return keepInMemory(mutation, lockWarning)
				throw error
			}
		} catch (error) {
			const message =
				error instanceof Error ? error.message : '기록을 확인해주세요.'
			publish({
				...snapshot,
				warning: [memoryWarning, message].filter(Boolean).join(' '),
			})
			return message
		}
	}
	function update(mutation: (value: T) => T) {
		const result = queue.then(() => perform(mutation))
		queue = result.then(
			() => undefined,
			() => undefined,
		)
		return result
	}
	return {
		getSnapshot: () => snapshot,
		subscribe(listener: () => void) {
			listeners.add(listener)
			return () => {
				listeners.delete(listener)
			}
		},
		refresh() {
			// An external storage event must not discard local, unsaved edits.
			if (memoryOnly) return
			try {
				const latest = options.read()
				publish({ ...latest, ready: true })
				if (latest.needsWrite && !latest.readOnly) void update(value => value)
			} catch {
				memoryOnly = true
				memoryWarning = temporaryWarning
				publish({ ...snapshot, ready: true, warning: temporaryWarning })
			}
		},
		update,
	}
}

const deletedPlaceError = '다른 탭에서 삭제한 장소예요. 목록을 확인해주세요.'
const deletedVisitError =
	'다른 탭에서 삭제한 방문 기록이에요. 목록을 확인해주세요.'
const equal = (left: unknown, right: unknown) =>
	JSON.stringify(left) === JSON.stringify(right)

export function saveGuestTravelPlace(
	base: TravelPlace[],
	value: TravelPlace,
	initialVisit?: TravelVisit,
) {
	const previous = base.find(item => item.id === value.id)
	return (latest: TravelPlace[]) => {
		const stored = latest.find(item => item.id === value.id)
		if (previous && !stored) throw new Error(deletedPlaceError)
		if (!previous && stored)
			throw new Error('다른 탭에서 이미 추가한 장소예요. 목록을 확인해주세요.')
		if (!previous)
			return upsertTravelPlaceWithVisit(latest, value, initialVisit)
		const patched = { ...stored! }
		// Place forms do not edit visit arrays. Preserve visits added or removed
		// elsewhere; explicit visit operations below handle their own IDs.
		for (const key of ['name', 'address', 'lat', 'lng', 'note'] as const) {
			if (!equal(previous[key], value[key]))
				Object.assign(patched, { [key]: value[key] })
		}
		return upsertTravelPlaceWithVisit(latest, patched, initialVisit)
	}
}

export function saveGuestTravelVisit(
	base: TravelPlace[],
	placeId: string,
	visit: TravelVisit,
	original?: TravelVisit | null,
) {
	const previous =
		original === undefined
			? base
					.find(item => item.id === placeId)
					?.visits?.find(item => item.id === visit.id)
			: original || undefined
	return (latest: TravelPlace[]) => {
		const place = latest.find(item => item.id === placeId)
		if (!place) throw new Error(deletedPlaceError)
		const stored = place.visits?.find(item => item.id === visit.id)
		if (previous && !stored) throw new Error(deletedVisitError)
		if (!previous && stored)
			throw new Error(
				'다른 탭에서 이미 추가한 방문 기록이에요. 목록을 확인해주세요.',
			)
		if (!previous) return upsertTravelVisit(latest, placeId, visit)
		const patched = { ...stored! }
		for (const key of ['date', 'note', 'inTimeline'] as const) {
			if (!equal(previous[key], visit[key]))
				Object.assign(patched, { [key]: visit[key] })
		}
		return upsertTravelVisit(latest, placeId, patched)
	}
}

export const removeGuestTravelPlace = (id: string) => (latest: TravelPlace[]) =>
	latest.filter(item => item.id !== id)

export const removeGuestTravelVisit =
	(placeId: string, visitId: string) => (latest: TravelPlace[]) =>
		removeTravelVisit(latest, placeId, visitId)

// Compare the mark and date together. An undated legacy visit (null) is
// distinct from a district that was never marked (undefined).
function districtVisit(record: TravelRecord, id: string) {
	return record.visitedDistrictIds.includes(id)
		? (record.visitedDistrictDates?.[id] ?? null)
		: undefined
}

export function changeGuestTravelRecord(
	base: TravelRecord,
	next: TravelRecord,
) {
	const visitIds = new Set([
		...base.visitedDistrictIds,
		...next.visitedDistrictIds,
	])
	const colorIds = new Set([
		...Object.keys(base.regionColors || {}),
		...Object.keys(next.regionColors || {}),
	])
	return (latest: TravelRecord): TravelRecord => {
		if (
			latest.boundaryVersion !== next.boundaryVersion ||
			base.boundaryVersion !== next.boundaryVersion
		)
			throw new Error('경계 기준을 확인해주세요.')
		const visited = new Set(latest.visitedDistrictIds)
		const dates = { ...latest.visitedDistrictDates }
		for (const id of visitIds) {
			const before = districtVisit(base, id)
			const after = districtVisit(next, id)
			if (before === after) continue
			const current = districtVisit(latest, id)
			if (current === after) continue
			if (current !== before)
				throw new Error(
					'다른 탭에서 방문 기록을 변경했어요. 최신 기록을 확인해주세요.',
				)
			if (after === undefined) visited.delete(id)
			else visited.add(id)
			if (after) dates[id] = after
			else delete dates[id]
		}
		const colors = { ...latest.regionColors }
		for (const id of colorIds) {
			if (base.regionColors?.[id] === next.regionColors?.[id]) continue
			if (next.regionColors?.[id] === undefined) delete colors[id]
			else colors[id] = next.regionColors[id]
		}
		const result: TravelRecord = {
			...latest,
			visitedDistrictIds: [...visited],
		}
		if (Object.keys(dates).length) result.visitedDistrictDates = dates
		else delete result.visitedDistrictDates
		if (Object.keys(colors).length) result.regionColors = colors
		else delete result.regionColors
		return result
	}
}
