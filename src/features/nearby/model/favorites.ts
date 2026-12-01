import { BRANDS } from './catalog.ts'
import { findBrand, restoreFavorites } from './search.ts'
import type {
	Brand,
	Favorite,
	Place,
	PlaceFavorite,
	SavedPlace,
} from './types.ts'

export function isPlaceFavorite(item: Favorite): item is PlaceFavorite {
	return 'kind' in item && item.kind === 'place'
}

export function placeFavoriteId(place: Pick<Place, 'source' | 'id'>) {
	return `place:${place.source}:${place.id}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value)
}

function readSavedPlace(value: unknown): SavedPlace | null {
	if (!isRecord(value)) return null
	const { id, name, lat, lng, source } = value
	if (
		(source !== 'kakao' && source !== 'osm') ||
		typeof id !== 'string' ||
		!(source === 'kakao'
			? /^\d+$/.test(id)
			: /^(node|way|relation)\/\d+$/.test(id)) ||
		typeof name !== 'string' ||
		!name.trim() ||
		name.length > 200 ||
		typeof lat !== 'number' ||
		!Number.isFinite(lat) ||
		Math.abs(lat) > 90 ||
		typeof lng !== 'number' ||
		!Number.isFinite(lng) ||
		Math.abs(lng) > 180
	)
		return null
	const field = (key: string, limit = 500) =>
		typeof value[key] === 'string' ? (value[key] as string).slice(0, limit) : ''
	return {
		id,
		name: name.trim(),
		lat,
		lng,
		source,
		address: field('address'),
		roadAddress: field('roadAddress'),
		lotAddress: field('lotAddress'),
		categoryName: field('categoryName', 200),
		phone: field('phone', 80),
	}
}

export function createPlaceFavorite(
	place: Place,
	brand: Brand,
): PlaceFavorite | null {
	const savedPlace = readSavedPlace(place)
	const search =
		BRANDS.find(item => item.id === brand.id) ||
		createSearchFavorite(brand.query)
	if (!savedPlace || !search) return null
	return {
		kind: 'place',
		id: placeFavoriteId(savedPlace),
		name: savedPlace.name,
		place: savedPlace,
		brand: search,
	}
}

export function createSearchFavorite(value: string): Brand | null {
	const query = value.normalize('NFC').trim().replace(/\s+/g, ' ')
	if (!query || query.length > 60 || /[\u0000-\u001f\u007f]/.test(query))
		return null
	return (
		findBrand(query) || {
			id: `query:${query.toLowerCase()}`,
			name: query,
			query,
			mark: Array.from(query)[0],
			color: '#EF512E',
			bg: '#FFF1EB',
			description: '직접 저장한 검색어',
			custom: true,
		}
	)
}

export function restoreSavedSearches(
	raw: string | null,
	legacy: string | null = null,
): Brand[] {
	try {
		const data: unknown = JSON.parse(raw || 'null')
		if (
			!data ||
			typeof data !== 'object' ||
			!('version' in data) ||
			data.version !== 2 ||
			!('items' in data) ||
			!Array.isArray(data.items)
		)
			throw new Error('Invalid favorites format')
		const favorites = new Map<string, Brand>()
		for (const item of data.items) {
			if (!item || typeof item !== 'object') continue
			const favorite =
				item.type === 'brand' && typeof item.id === 'string'
					? BRANDS.find(brand => brand.id === item.id)
					: item.type === 'query' && typeof item.query === 'string'
						? createSearchFavorite(item.query)
						: null
			if (favorite && !favorites.has(favorite.id))
				favorites.set(favorite.id, favorite)
		}
		return [...favorites.values()]
	} catch {
		return restoreFavorites(legacy).flatMap(id =>
			BRANDS.filter(brand => brand.id === id),
		)
	}
}

export function serializeSavedSearches(favorites: Brand[]) {
	return JSON.stringify({
		version: 2,
		items: favorites.map(favorite =>
			favorite.custom
				? { type: 'query', query: favorite.query }
				: { type: 'brand', id: favorite.id },
		),
	})
}

function encodeSearch(brand: Brand) {
	return brand.custom
		? { type: 'query', query: brand.query }
		: { type: 'brand', id: brand.id }
}

function decodeSearch(value: unknown): Brand | null {
	if (!isRecord(value)) return null
	if (value.type === 'brand' && typeof value.id === 'string')
		return BRANDS.find(brand => brand.id === value.id) || null
	return value.type === 'query' && typeof value.query === 'string'
		? createSearchFavorite(value.query)
		: null
}

export function serializeFavoritesList(favorites: Favorite[]) {
	return JSON.stringify({
		version: 3,
		items: favorites.map(item =>
			isPlaceFavorite(item)
				? { type: 'place', place: item.place, search: encodeSearch(item.brand) }
				: encodeSearch(item),
		),
	})
}

export function restoreFavoritesList(
	raw: string | null,
	previous: string | null = null,
	legacy: string | null = null,
): Favorite[] {
	try {
		const data: unknown = JSON.parse(raw || 'null')
		if (!isRecord(data) || data.version !== 3 || !Array.isArray(data.items))
			throw new Error('Invalid favorites format')
		const favorites = new Map<string, Favorite>()
		for (const item of data.items) {
			let favorite: Favorite | null = decodeSearch(item)
			if (isRecord(item) && item.type === 'place') {
				const place = readSavedPlace(item.place),
					brand = decodeSearch(item.search)
				if (place && brand)
					favorite = createPlaceFavorite({ ...place, distance: 0 }, brand)
			}
			if (favorite && !favorites.has(favorite.id))
				favorites.set(favorite.id, favorite)
		}
		return [...favorites.values()]
	} catch {
		return restoreSavedSearches(previous, legacy)
	}
}
