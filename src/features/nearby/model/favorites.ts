import { BRANDS } from './catalog.ts'
import { readBrand } from './brandCatalog.ts'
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

export type PlaceNotes = { note: string; tags: string[] }
export const PLACE_NOTE_LIMIT = 1000
export const PLACE_TAG_LIMIT = 15
export const PLACE_TAG_COUNT = 5
const normalizeNote = (value: string) =>
	value.normalize('NFC').replace(/\r\n?/g, '\n').trim()
const normalizeTag = (value: string) =>
	value.normalize('NFC').trim().replace(/^#+/, '').trim().replace(/\s+/g, ' ')
const invalidNote = (value: string) =>
	value.length > PLACE_NOTE_LIMIT ||
	/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
const invalidTag = (value: string) =>
	!value ||
	value.length > PLACE_TAG_LIMIT ||
	/[\u0000-\u001f\u007f,]/.test(value)

export function readPlaceNotes(value: unknown): PlaceNotes {
	const v = isRecord(value) ? value : {}
	const note = typeof v.note === 'string' ? normalizeNote(v.note) : ''
	const tags: string[] = []
	if (Array.isArray(v.tags))
		for (const raw of v.tags) {
			if (typeof raw !== 'string') continue
			const tag = normalizeTag(raw)
			if (
				!invalidTag(tag) &&
				!tags.some(saved => saved.toLowerCase() === tag.toLowerCase()) &&
				tags.length < PLACE_TAG_COUNT
			)
				tags.push(tag)
		}
	return { note: invalidNote(note) ? '' : note, tags }
}

export function validatePlaceNotes(note: string, tags: string[]): PlaceNotes {
	const cleaned = normalizeNote(note)
	if (invalidNote(cleaned))
		throw new Error(`메모는 ${PLACE_NOTE_LIMIT}글자 이내로 입력해주세요.`)
	if (tags.some(tag => invalidTag(normalizeTag(tag))))
		throw new Error(`태그는 1~${PLACE_TAG_LIMIT}글자로 입력해주세요.`)
	const result = readPlaceNotes({ note: cleaned, tags })
	const count = new Set(tags.map(tag => normalizeTag(tag).toLowerCase())).size
	if (count > PLACE_TAG_COUNT)
		throw new Error(`태그는 최대 ${PLACE_TAG_COUNT}개까지 붙일 수 있어요.`)
	return result
}

function annotationFields(value: unknown) {
	const { note, tags } = readPlaceNotes(value)
	return { ...(note ? { note } : {}), ...(tags.length ? { tags } : {}) }
}

export function updatePlaceFavoriteNotes(
	favorites: Favorite[],
	id: string,
	note: string,
	tags: string[],
): Favorite[] {
	if (!favorites.some(item => isPlaceFavorite(item) && item.id === id))
		throw new Error('저장한 개별 매장에서만 메모·태그를 수정할 수 있어요.')
	const notes = validatePlaceNotes(note, tags)
	return favorites.map(item => {
		if (!isPlaceFavorite(item) || item.id !== id) return item
		const { note: _, tags: __, ...rest } = item
		return { ...rest, ...annotationFields(notes) }
	})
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
	brands = BRANDS,
): PlaceFavorite | null {
	const savedPlace = readSavedPlace(place)
	const search =
		(brand.custom
			? createSearchFavorite(brand.query, [])
			: brands.find(item => item.id === brand.id)) ||
		(!brand.custom ? readBrand(brand) : null) ||
		createSearchFavorite(brand.query, brands)
	if (!savedPlace || !search) return null
	return {
		kind: 'place',
		id: placeFavoriteId(savedPlace),
		name: savedPlace.name,
		place: savedPlace,
		brand: search,
	}
}

export function createSearchFavorite(
	value: string,
	brands = BRANDS,
): Brand | null {
	const query = value.normalize('NFC').trim().replace(/\s+/g, ' ')
	if (!query || query.length > 60 || /[\u0000-\u001f\u007f]/.test(query))
		return null
	return (
		findBrand(query, brands) || {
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
	brands = BRANDS,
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
					? brands.find(brand => brand.id === item.id)
					: item.type === 'query' && typeof item.query === 'string'
						? createSearchFavorite(item.query, brands)
						: null
			if (favorite && !favorites.has(favorite.id))
				favorites.set(favorite.id, favorite)
		}
		return [...favorites.values()]
	} catch {
		return restoreFavorites(legacy, brands).flatMap(id =>
			brands.filter(brand => brand.id === id),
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
		: { type: 'brand', id: brand.id, snapshot: brand }
}

function decodeSearch(
	value: unknown,
	brands: Brand[],
	preserveQuery = false,
): Brand | null {
	if (!isRecord(value)) return null
	if (value.type === 'brand' && typeof value.id === 'string') {
		const snapshot = readBrand(value.snapshot)
		return (
			brands.find(brand => brand.id === value.id) ||
			(snapshot?.id === value.id ? snapshot : null)
		)
	}
	return value.type === 'query' && typeof value.query === 'string'
		? createSearchFavorite(value.query, preserveQuery ? [] : brands)
		: null
}

export function serializeFavoritesList(favorites: Favorite[]) {
	return JSON.stringify({
		version: 4,
		items: favorites.map(item =>
			isPlaceFavorite(item)
				? {
						type: 'place',
						place: item.place,
						search: encodeSearch(item.brand),
						...annotationFields(item),
					}
				: encodeSearch(item),
		),
	})
}

export function restoreFavoritesList(
	raw: string | null,
	previous: string | null = null,
	legacy: string | null = null,
	brands = BRANDS,
): Favorite[] {
	try {
		const data: unknown = JSON.parse(raw || 'null')
		if (
			!isRecord(data) ||
			(data.version !== 3 && data.version !== 4) ||
			!Array.isArray(data.items)
		)
			throw new Error('Invalid favorites format')
		const favorites = new Map<string, Favorite>()
		for (const item of data.items) {
			let favorite: Favorite | null = decodeSearch(
				item,
				brands,
				data.version === 4,
			)
			if (isRecord(item) && item.type === 'place') {
				const place = readSavedPlace(item.place),
					brand = decodeSearch(item.search, brands, data.version === 4)
				if (place && brand)
					favorite = createPlaceFavorite(
						{ ...place, distance: 0 },
						brand,
						brands,
					)
				if (favorite) favorite = { ...favorite, ...annotationFields(item) }
			}
			if (favorite && !favorites.has(favorite.id))
				favorites.set(favorite.id, favorite)
		}
		return [...favorites.values()]
	} catch {
		return restoreSavedSearches(previous, legacy, brands)
	}
}

// 모르는 브랜드 ID가 있으면 이전을 보류해 원본을 남기고 다시 불러온다.
export function hasUnresolvedLegacyBrands(
	raw: string | null,
	previous: string | null,
	legacy: string | null,
	brands: Brand[],
) {
	let data: unknown
	try {
		data = JSON.parse(raw || 'null')
	} catch {}
	if (!isRecord(data) || data.version !== 3 || !Array.isArray(data.items)) {
		try {
			data = JSON.parse(previous || 'null')
		} catch {
			data = null
		}
	}
	let searches: unknown[]
	if (
		isRecord(data) &&
		Array.isArray(data.items) &&
		(data.version === 2 || data.version === 3)
	) {
		searches = data.items.map(item =>
			isRecord(item) && item.type === 'place' ? item.search : item,
		)
	} else {
		try {
			const ids: unknown = JSON.parse(legacy || 'null')
			searches = Array.isArray(ids)
				? ids.map(id => ({ type: 'brand', id }))
				: []
		} catch {
			searches = []
		}
	}
	return searches.some(
		item =>
			isRecord(item) &&
			item.type === 'brand' &&
			typeof item.id === 'string' &&
			!brands.some(brand => brand.id === item.id),
	)
}

export function refreshFavorites(
	favorites: Favorite[],
	brands: Brand[],
): Favorite[] {
	return favorites.map(item => {
		if (isPlaceFavorite(item))
			return {
				...item,
				brand: brands.find(b => b.id === item.brand.id) || item.brand,
			}
		return brands.find(b => b.id === item.id) || item
	})
}
