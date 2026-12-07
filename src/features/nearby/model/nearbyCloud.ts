import {
	createTravelApiClient,
	TravelApiError,
	type TravelApi,
} from './travelCloud.ts'
import {
	canonical,
	emptyNearbyProfile,
	encodeNearbyProfile,
	mergeNearbyGuest,
	NEARBY_FAVORITES_LIMIT,
	readNearbyProfile,
	type NearbyProfile,
} from './nearbyProfile.ts'
import { updatePlaceFavoriteNotes } from './favorites.ts'
import { upsertSavedLocation } from './locations.ts'
import type { Favorite, SavedLocation } from './types.ts'

export { createTravelApiClient }
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>
export type NearbyCloudState = {
	profile: NearbyProfile
	initialized: boolean
	connected: boolean
	loading: boolean
	busy: boolean
	error: string
	notice: string
	lastSyncedAt: number | null
}
export const nearbyCacheKey = (owner: string) =>
	`baro.nearby-account.v1.${owner}`
export class AccountNearbyStore {
	private state: NearbyCloudState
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
		let profile = emptyNearbyProfile(),
			lastSyncedAt: number | null = null
		try {
			const cache = JSON.parse(storage.getItem(nearbyCacheKey(owner)) || 'null')
			if (cache?.owner === owner && cache.version === 1) {
				profile = readNearbyProfile(cache.data)
				lastSyncedAt = cache.fetchedAt
			}
		} catch {}
		this.state = {
			profile,
			initialized: false,
			connected: false,
			loading: false,
			busy: false,
			error: '',
			notice: '',
			lastSyncedAt,
		}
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
			this.update({ loading: false, busy: false })
		}
	}
	dispose() {
		this.active = false
		this.epoch++
		this.controller.abort()
	}
	private update(patch: Partial<NearbyCloudState>) {
		if (this.active) {
			this.state = { ...this.state, ...patch }
			this.listeners.forEach(fn => fn())
		}
	}
	private persist() {
		try {
			this.storage.setItem(
				nearbyCacheKey(this.owner),
				JSON.stringify({
					version: 1,
					owner: this.owner,
					data: {
						...encodeNearbyProfile(this.state.profile),
						revision: this.state.profile.revision,
					},
					fetchedAt: this.state.lastSyncedAt,
				}),
			)
		} catch {
			this.update({
				notice: '계정에는 저장됐지만 기기에 캐시를 보관하지 못했어요.',
			})
		}
	}
	private async request<T>(method = 'GET', body?: unknown) {
		const epoch = this.epoch
		const response = await this.api.request<T>(
			'/nearby-profile',
			method,
			body,
			this.controller.signal,
		)
		if (!this.active || epoch !== this.epoch)
			throw new DOMException('계정이 변경됐어요.', 'AbortError')
		return response
	}
	private async fetch() {
		return readNearbyProfile((await this.request<{ data: unknown }>()).data)
	}
	async refresh() {
		if (!this.active || this.state.busy || this.state.loading) return
		const epoch = this.epoch
		this.update({ loading: true, error: '' })
		try {
			const profile = await this.fetch()
			this.update({ profile, connected: true, lastSyncedAt: Date.now() })
			this.persist()
		} catch (error) {
			if (epoch === this.epoch)
				this.update({ connected: false, error: this.message(error) })
		} finally {
			if (epoch === this.epoch)
				this.update({ loading: false, initialized: true })
		}
	}
	private message(error: unknown) {
		return error instanceof TravelApiError && error.status === 404
			? '즐겨찾기·저장 위치 동기화 서버가 아직 준비되지 않았어요.'
			: error instanceof Error
				? error.message
				: '계정 기록을 저장하지 못했어요.'
	}
	private async mutate(
		change: (profile: NearbyProfile) => NearbyProfile | Promise<NearbyProfile>,
	): Promise<string | null> {
		if (!this.active || !this.state.connected || this.state.loading)
			return '계정 기록을 동기화한 후 다시 시도해주세요.'
		if (this.state.busy) return '저장이 끝난 후 다시 시도해주세요.'
		const epoch = this.epoch
		this.update({ busy: true, error: '', notice: '' })
		try {
			for (let attempt = 0; attempt < 3; attempt++) {
				const latest = await this.fetch(),
					next = await change(latest)
				if (!this.active || epoch !== this.epoch)
					throw new DOMException('계정이 변경됐어요.', 'AbortError')
				if (
					canonical(encodeNearbyProfile(next)) ===
					canonical(encodeNearbyProfile(latest))
				) {
					this.update({ profile: latest, lastSyncedAt: Date.now() })
					this.persist()
					return null
				}
				try {
					const response = await this.request<{ data: unknown }>(
						'PUT',
						encodeNearbyProfile(next),
					)
					this.update({
						profile: readNearbyProfile(response.data),
						lastSyncedAt: Date.now(),
					})
					this.persist()
					return null
				} catch (error) {
					if (!(error instanceof TravelApiError) || error.status !== 409)
						throw error
				}
			}
			throw new Error(
				'다른 기기에서 계속 변경 중이에요. 동기화 후 다시 시도해주세요.',
			)
		} catch (error) {
			if (epoch !== this.epoch || !this.active)
				return '계정이 변경되어 작업을 중단했어요.'
			const message = this.message(error)
			this.update({
				error: message,
				...(!(error instanceof TravelApiError) ||
				error.status === 401 ||
				error.status >= 500
					? { connected: false }
					: {}),
			})
			return message
		} finally {
			if (epoch === this.epoch) this.update({ busy: false })
		}
	}
	setFavorite(item: Favorite, enabled: boolean) {
		return this.mutate(p => {
			if (
				enabled &&
				!p.favorites.some(v => v.id === item.id) &&
				p.favorites.length >= NEARBY_FAVORITES_LIMIT
			)
				throw new Error('즐겨찾기는 최대 1,000개까지 저장할 수 있어요.')
			return {
				...p,
				favorites: enabled
					? p.favorites.some(v => v.id === item.id)
						? p.favorites
						: [...p.favorites, item]
					: p.favorites.filter(v => v.id !== item.id),
			}
		})
	}
	saveNotes(id: string, note: string, tags: string[]) {
		return this.mutate(p => ({
			...p,
			favorites: updatePlaceFavoriteNotes(p.favorites, id, note, tags),
		}))
	}
	moveFavorite(id: string, delta: number) {
		return this.mutate(p => {
			const favorites = [...p.favorites],
				from = favorites.findIndex(v => v.id === id),
				to = from + delta
			if (from < 0 || to < 0 || to >= favorites.length) return p
			;[favorites[from], favorites[to]] = [favorites[to], favorites[from]]
			return { ...p, favorites }
		})
	}
	saveLocation(item: SavedLocation, editing: boolean) {
		return this.mutate(p => {
			if (editing && !p.locations.some(v => v.id === item.id))
				throw new Error(
					'다른 기기에서 삭제한 위치예요. 새 위치로 다시 저장해주세요.',
				)
			return { ...p, locations: upsertSavedLocation(p.locations, item) }
		})
	}
	removeLocation(id: string) {
		return this.mutate(p => ({
			...p,
			locations: p.locations.filter(v => v.id !== id),
		}))
	}
	importGuest(guest: Pick<NearbyProfile, 'favorites' | 'locations'>) {
		return this.mutate(p => mergeNearbyGuest(p, guest))
	}
}
