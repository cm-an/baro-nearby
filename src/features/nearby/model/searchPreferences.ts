import { BRANDS, REGIONS } from './catalog.ts'
import { readBrand, type BrandCatalog } from './brandCatalog.ts'
import {
	readBrandGroup,
	resolveBrandGroup,
	type BrandGroup,
} from './brandGroups.ts'
import { createSearchFavorite } from './favorites.ts'
import { readLocationPoint } from './locations.ts'
import type { Brand, Coordinate, SavedLocation } from './types.ts'

export const SEARCH_PREFERENCES_KEY = 'baro.search.v1'
export type SearchOrigin = {
	center: Coordinate
	name: string
	gps: boolean
	savedLocationId?: string
	savedLocationScope?: string
}
export type SearchPreferences = {
	brand: Brand
	group?: BrandGroup
	categoryId: string | null
	origin: SearchOrigin
	radius: number
}
type Catalog = Pick<BrandCatalog, 'brands' | 'categories'>
const record = (v: unknown): v is Record<string, unknown> =>
	!!v && typeof v === 'object' && !Array.isArray(v)
const validId = (v: unknown): v is string =>
	typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/i.test(v)

export function defaultSearchPreferences(): SearchPreferences {
	return {
		brand: BRANDS[0],
		categoryId: null,
		radius: 3000,
		origin: {
			center: { lat: REGIONS[0].lat, lng: REGIONS[0].lng },
			name: REGIONS[0].name,
			gps: false,
		},
	}
}

function readOrigin(value: unknown): SearchOrigin {
	if (!record(value) || !record(value.center))
		return defaultSearchPreferences().origin
	const point = readLocationPoint({
		...value.center,
		name: value.name,
		address: '',
	})
	if (!point) return defaultSearchPreferences().origin
	return {
		center: { lat: point.lat, lng: point.lng },
		name: point.name,
		gps: false,
		...(validId(value.savedLocationId)
			? { savedLocationId: value.savedLocationId }
			: {}),
		...(validId(value.savedLocationScope)
			? { savedLocationScope: value.savedLocationScope }
			: {}),
	}
}

export function readSearchPreferences(
	raw: string | null,
): SearchPreferences | null {
	try {
		const value: unknown = JSON.parse(raw || 'null')
		if (!record(value) || value.version !== 1) return null
		const saved = record(value.brand) ? value.brand : {}
		const brand =
			saved.type === 'query' && typeof saved.query === 'string'
				? createSearchFavorite(saved.query, [])
				: saved.type === 'brand'
					? readBrand(saved.value)
					: null
		const group = readBrandGroup(value.group)
		return {
			brand: brand || BRANDS[0],
			...(group ? { group } : {}),
			categoryId:
				!group && validId(value.categoryId) && value.categoryId !== 'all'
					? value.categoryId
					: null,
			origin: readOrigin(value.origin),
			radius: [1000, 3000, 5000].includes(value.radius as number)
				? (value.radius as number)
				: 3000,
		}
	} catch {
		return null
	}
}

export function canResolveSearchPreferences(
	snapshot: SearchPreferences | null,
	catalog: Catalog,
) {
	return (
		!!snapshot?.group ||
		!snapshot?.categoryId ||
		(catalog.categories.some(category => category.id === snapshot.categoryId) &&
			catalog.brands.some(brand => brand.category === snapshot.categoryId))
	)
}

export function resolveSearchPreferences(
	snapshot: SearchPreferences | null,
	catalog: Catalog,
	locations: SavedLocation[],
	groups: BrandGroup[] = [],
	scope = 'guest',
	locationsAuthoritative = true,
): SearchPreferences {
	const state = snapshot || defaultSearchPreferences()
	const brand = !state.brand.custom
		? catalog.brands.find(brand => brand.id === state.brand.id) || state.brand
		: state.brand
	let origin = state.origin
	if (
		origin.savedLocationId &&
		(origin.savedLocationScope || 'guest') === scope &&
		locationsAuthoritative
	) {
		const location = locations.find(
			location => location.id === origin.savedLocationId,
		)
		origin = location
			? {
					center: { lat: location.lat, lng: location.lng },
					name: location.name,
					gps: false,
					savedLocationId: location.id,
					...(origin.savedLocationScope
						? { savedLocationScope: origin.savedLocationScope }
						: {}),
				}
			: { center: origin.center, name: '마지막 검색 위치', gps: false }
	}
	return {
		...state,
		...(state.group
			? {
					group: resolveBrandGroup(
						groups.find(group => group.id === state.group!.id) || state.group,
						catalog.brands,
					),
				}
			: {}),
		brand,
		categoryId:
			!state.group && canResolveSearchPreferences(state, catalog)
				? state.categoryId
				: null,
		origin,
	}
}

export function serializeSearchPreferences(state: SearchPreferences) {
	return JSON.stringify({
		version: 1,
		brand: state.brand.custom
			? { type: 'query', query: state.brand.query }
			: { type: 'brand', value: readBrand(state.brand) },
		...(state.group ? { group: readBrandGroup(state.group) } : {}),
		categoryId:
			!state.group && validId(state.categoryId) && state.categoryId !== 'all'
				? state.categoryId
				: null,
		origin: readOrigin({
			...state.origin,
			name: state.origin.gps ? '마지막 내 위치' : state.origin.name,
		}),
		radius: [1000, 3000, 5000].includes(state.radius) ? state.radius : 3000,
	})
}
