import { mergeBrands } from './brandCatalog.ts'
import {
	hasUnresolvedLegacyBrands,
	isPlaceFavorite,
	refreshFavorites,
	restoreFavoritesList,
	serializeFavoritesList,
	updatePlaceFavoriteNotes,
	validatePlaceNotes,
} from './favorites.ts'
import {
	createGuestStorage,
	type GuestStorageLock,
} from './guestTravelStorage.ts'
import { LOCATIONS_STORAGE_KEY, upsertSavedLocation } from './locations.ts'
import {
	NEARBY_FAVORITES_LIMIT,
	readStoredFavorites,
	readStoredLocations,
} from './nearbyProfile.ts'
import { serializeSavedLocations } from './locations.ts'
import type { Brand, Favorite, PlaceFavorite, SavedLocation } from './types.ts'

export const FAVORITES_STORAGE_KEY = 'baro.favorites.v4'
export const FAVORITES_LEGACY_KEYS = [
	'baro.favorites.v3',
	'baro.favorites.v2',
	'baro.favorites.v1',
] as const
type StorageOptions = {
	readRaw: (key: string) => string | null
	writeRaw: (key: string, raw: string) => void
	withLock?: GuestStorageLock
}
const favoriteWarning =
	'기기 즐겨찾기 형식을 확인할 수 없어 원본을 유지하고 편집을 잠갔어요.'
const locationWarning =
	'기기 위치 형식을 확인할 수 없어 원본을 유지하고 편집을 잠갔어요.'
const same = (left: unknown, right: unknown) =>
	JSON.stringify(left) === JSON.stringify(right)

export function createGuestFavoritesStore(
	options: StorageOptions & {
		brands: () => Brand[]
		legacyBrands: () => Brand[]
		allowMigration?: () => boolean
	},
) {
	let last: Favorite[] = restoreFavoritesList(
		null,
		null,
		null,
		mergeBrands(options.legacyBrands(), options.brands()),
	)
	return createGuestStorage<Favorite[]>({
		key: FAVORITES_STORAGE_KEY,
		initial: last,
		withLock: options.withLock,
		retryMemoryOnUpdate: true,
		read() {
			// Storage access failures are distinct from a readable but unsupported
			// format. Neither may overwrite the existing raw value.
			const raw = options.readRaw(FAVORITES_STORAGE_KEY)
			const legacy =
				raw === null
					? FAVORITES_LEGACY_KEYS.map(key => options.readRaw(key))
					: []
			try {
				if (raw !== null) {
					last = refreshFavorites(readStoredFavorites(raw), options.brands())
					return { value: last, readOnly: false, warning: '' }
				}
				const brands = mergeBrands(options.legacyBrands(), options.brands())
				if (hasUnresolvedLegacyBrands(legacy[0], legacy[1], legacy[2], brands))
					throw new Error(favoriteWarning)
				for (let i = 0; i < legacy.length; i++) {
					const value = legacy[i]
					if (value === null) continue
					const data = JSON.parse(value)
					if (i === 2) {
						if (!Array.isArray(data) || data.some(v => typeof v !== 'string'))
							throw new Error(favoriteWarning)
					} else {
						if (data?.version !== 3 - i || !Array.isArray(data.items))
							throw new Error(favoriteWarning)
						for (const item of data.items) {
							const single = JSON.stringify({ version: 3 - i, items: [item] })
							if (
								!restoreFavoritesList(
									i === 0 ? single : null,
									i === 1 ? single : null,
									null,
									brands,
								).length
							)
								throw new Error(favoriteWarning)
						}
					}
					// Only the highest present legacy version determines restoration.
					break
				}
				last = restoreFavoritesList(legacy[0], legacy[1], legacy[2], brands)
				if (last.length > NEARBY_FAVORITES_LIMIT)
					throw new Error(favoriteWarning)
				return {
					value: last,
					readOnly: false,
					warning: '',
					needsWrite: options.allowMigration?.() ?? true,
				}
			} catch {
				return { value: last, readOnly: true, warning: favoriteWarning }
			}
		},
		write: items =>
			options.writeRaw(FAVORITES_STORAGE_KEY, serializeFavoritesList(items)),
	})
}

export function createGuestLocationsStore(options: StorageOptions) {
	let last: SavedLocation[] = []
	return createGuestStorage<SavedLocation[]>({
		key: LOCATIONS_STORAGE_KEY,
		initial: [],
		withLock: options.withLock,
		retryMemoryOnUpdate: true,
		read() {
			const raw = options.readRaw(LOCATIONS_STORAGE_KEY)
			try {
				last = raw === null ? [] : readStoredLocations(raw)
				return { value: last, readOnly: false, warning: '' }
			} catch {
				return { value: last, readOnly: true, warning: locationWarning }
			}
		},
		write: items =>
			options.writeRaw(LOCATIONS_STORAGE_KEY, serializeSavedLocations(items)),
	})
}

export function setGuestFavorite(item: Favorite, enabled: boolean) {
	const favorite = readStoredFavorites(serializeFavoritesList([item]))[0]
	return (latest: Favorite[]) => {
		if (!enabled) return latest.filter(value => value.id !== favorite.id)
		if (latest.some(value => value.id === favorite.id)) return latest
		if (latest.length >= NEARBY_FAVORITES_LIMIT)
			throw new Error('즐겨찾기는 최대 1,000개까지 저장할 수 있어요.')
		return [...latest, favorite]
	}
}

export function saveGuestFavoriteNotes(
	original: PlaceFavorite,
	note: string,
	tags: string[],
) {
	const desired = validatePlaceNotes(note, tags)
	const id = original.id
	const noteChanged = (original.note || '') !== desired.note
	const tagsChanged = !same(original.tags || [], desired.tags)
	return (latest: Favorite[]) => {
		const stored = latest.find(item => isPlaceFavorite(item) && item.id === id)
		if (!stored || !isPlaceFavorite(stored))
			throw new Error('다른 탭에서 삭제한 매장이에요. 목록을 확인해주세요.')
		return updatePlaceFavoriteNotes(
			latest,
			id,
			noteChanged ? desired.note : stored.note || '',
			tagsChanged ? desired.tags : stored.tags || [],
		)
	}
}

export function moveGuestFavorite(
	id: string,
	neighborId: string,
	placement: 'before' | 'after' = 'before',
) {
	return (latest: Favorite[]) => {
		const from = latest.findIndex(item => item.id === id)
		const to = latest.findIndex(item => item.id === neighborId)
		if (from < 0 || to < 0)
			throw new Error(
				'다른 탭에서 목록이 변경됐어요. 순서를 다시 확인해주세요.',
			)
		// A fixed relative placement is idempotent, unlike swapping two IDs.
		// Retrying a failed move must not undo the same move made by another tab.
		if (from === to || (placement === 'before' ? from < to : from > to))
			return latest
		const item = latest[from]
		const next = latest.filter(value => value.id !== id)
		const neighbor = next.findIndex(value => value.id === neighborId)
		next.splice(neighbor + (placement === 'after' ? 1 : 0), 0, item)
		return next
	}
}

export function saveGuestLocation(
	value: SavedLocation,
	original: SavedLocation | null = null,
) {
	const desired = upsertSavedLocation([], value)[0]
	const previous = original && { ...original }
	return (latest: SavedLocation[]) => {
		const stored = latest.find(item => item.id === desired.id)
		if (!previous) return stored ? latest : upsertSavedLocation(latest, desired)
		if (!stored)
			throw new Error('다른 탭에서 삭제한 위치예요. 목록을 확인해주세요.')
		const patched = { ...stored }
		for (const key of ['name', 'address', 'lat', 'lng'] as const)
			if (!same(previous[key], desired[key]))
				Object.assign(patched, { [key]: desired[key] })
		return upsertSavedLocation(latest, patched)
	}
}

export const removeGuestLocation = (id: string) => (latest: SavedLocation[]) =>
	latest.filter(item => item.id !== id)
