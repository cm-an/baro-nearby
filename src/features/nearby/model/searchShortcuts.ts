import { readBrand, type BrandCatalog } from './brandCatalog.ts'
import { readBrandGroup, type BrandGroup } from './brandGroups.ts'
import { createSearchFavorite } from './favorites.ts'
import { readLocationPoint } from './locations.ts'
import {
	readSearchPreferences,
	resolveSearchPreferences,
	type SearchPreferences,
} from './searchPreferences.ts'
import type { SavedLocation } from './types.ts'

export const SEARCH_SHORTCUTS_KEY = 'baro.shortcuts.v1'
export type SearchShortcut = {
	id: string
	name: string
	preferences: SearchPreferences
	categoryName?: string
}
type Catalog = Pick<BrandCatalog, 'brands' | 'categories'>
const record = (v: unknown): v is Record<string, unknown> =>
	!!v && typeof v === 'object' && !Array.isArray(v)
const validId = (v: unknown): v is string =>
	typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/i.test(v)
const cleanName = (v: unknown, max: number) =>
	typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v)
		? v.normalize('NFC').trim().replace(/\s+/g, ' ')
		: ''

function readShortcut(value: unknown): SearchShortcut | null {
	if (!record(value) || !validId(value.id)) return null
	const name = cleanName(value.name, 20)
	const p = value.preferences
	// Unlike last-search recovery, a shortcut must never silently search defaults.
	if (!name || !record(p) || p.version !== 1 || !record(p.brand)) return null
	const validBrand =
		p.brand.type === 'query'
			? typeof p.brand.query === 'string' &&
				!!createSearchFavorite(p.brand.query, [])
			: p.brand.type === 'brand' && !!readBrand(p.brand.value)
	if (!validBrand || ![1000, 3000, 5000].includes(p.radius as number))
		return null
	if (p.group !== undefined && !readBrandGroup(p.group)) return null
	if (
		p.categoryId !== null &&
		(!validId(p.categoryId) || p.categoryId === 'all')
	)
		return null
	if (
		!record(p.origin) ||
		!record(p.origin.center) ||
		!readLocationPoint({
			...p.origin.center,
			name: p.origin.name,
			address: '',
		})
	)
		return null
	const preferences = readSearchPreferences(JSON.stringify(p))!
	const categoryName = cleanName(value.categoryName, 60)
	return {
		id: value.id,
		name,
		preferences,
		...(categoryName ? { categoryName } : {}),
	}
}

function toStored(item: SearchShortcut) {
	const p = item.preferences
	return {
		id: item.id,
		name: item.name,
		preferences: {
			version: 1,
			...(p.group ? { group: readBrandGroup(p.group) } : {}),
			brand: p.brand.custom
				? { type: 'query', query: p.brand.query }
				: { type: 'brand', value: readBrand(p.brand) },
			categoryId: p.categoryId,
			origin: {
				center: { lat: p.origin.center.lat, lng: p.origin.center.lng },
				name: p.origin.gps ? '마지막 내 위치' : p.origin.name,
				gps: false,
				...(p.origin.savedLocationId
					? { savedLocationId: p.origin.savedLocationId }
					: {}),
				...(p.origin.savedLocationScope
					? { savedLocationScope: p.origin.savedLocationScope }
					: {}),
			},
			radius: p.radius,
		},
		...(item.categoryName ? { categoryName: item.categoryName } : {}),
	}
}

export function restoreSearchShortcuts(raw: string | null): SearchShortcut[] {
	try {
		const data: unknown = JSON.parse(raw || 'null')
		if (!record(data) || data.version !== 1 || !Array.isArray(data.items))
			return []
		const items: SearchShortcut[] = []
		for (const value of data.items.slice(0, 100)) {
			const item = readShortcut(value)
			if (
				item &&
				!items.some(
					saved =>
						saved.id === item.id ||
						saved.name.toLowerCase() === item.name.toLowerCase(),
				)
			)
				items.push(item)
			if (items.length === 20) break
		}
		return items
	} catch {
		return []
	}
}

export function serializeSearchShortcuts(items: SearchShortcut[]) {
	return JSON.stringify({ version: 1, items: items.map(toStored) })
}

export function upsertSearchShortcut(
	items: SearchShortcut[],
	value: SearchShortcut,
) {
	const item = readShortcut(toStored(value))
	if (!item) throw new Error('검색 조건과 1~20글자의 이름을 확인해주세요.')
	if (
		items.some(
			saved =>
				saved.id !== item.id &&
				saved.name.toLowerCase() === item.name.toLowerCase(),
		)
	)
		throw new Error('같은 이름의 검색 조합이 있어요. 다른 이름을 입력해주세요.')
	const exists = items.some(saved => saved.id === item.id)
	if (!exists && items.length >= 20)
		throw new Error('검색 조합은 최대 20개까지 저장할 수 있어요.')
	return exists
		? items.map(saved => (saved.id === item.id ? item : saved))
		: [...items, item]
}

export function resolveSearchShortcut(
	item: SearchShortcut,
	catalog: Catalog,
	locations: SavedLocation[],
	groups: BrandGroup[] = [],
	scope = 'guest',
	locationsAuthoritative = true,
): { preferences: SearchPreferences } | { error: string } {
	const categoryId = item.preferences.categoryId
	if (
		!item.preferences.group &&
		categoryId &&
		(!catalog.categories.some(c => c.id === categoryId) ||
			!catalog.brands.some(b => b.category === categoryId))
	)
		return {
			error: `${item.categoryName || '저장한 카테고리'} 목록을 사용할 수 없어요. 브랜드 목록을 다시 불러오거나 검색 조합의 조건을 바꿔주세요.`,
		}
	const preferences = resolveSearchPreferences(
		item.preferences,
		catalog,
		locations,
		groups,
		scope,
		locationsAuthoritative,
	)
	if (
		locationsAuthoritative &&
		item.preferences.origin.savedLocationId &&
		(item.preferences.origin.savedLocationScope || 'guest') === scope &&
		!locations.some(l => l.id === item.preferences.origin.savedLocationId)
	) {
		const { savedLocationId: _, ...origin } = item.preferences.origin
		preferences.origin = { ...origin, gps: false }
	}
	return { preferences }
}

export function shortcutSummary(
	item: SearchShortcut,
	catalog: Catalog,
	locations: SavedLocation[],
	groups: BrandGroup[] = [],
	scope = 'guest',
	locationsAuthoritative = true,
) {
	const resolved = resolveSearchShortcut(
		item,
		catalog,
		locations,
		groups,
		scope,
		locationsAuthoritative,
	)
	const p = 'preferences' in resolved ? resolved.preferences : item.preferences
	const target = p.group
		? p.group.name
		: p.categoryId
			? catalog.categories.find(c => c.id === p.categoryId)?.name ||
				item.categoryName ||
				p.categoryId
			: p.brand.name
	return `${p.origin.name} · ${target} · ${p.radius / 1000}km`
}

export function matchesSearchShortcut(
	a: SearchPreferences,
	b: SearchPreferences,
) {
	const targetMatches =
		a.group || b.group
			? !!a.group &&
				!!b.group &&
				a.group.id === b.group.id &&
				a.group.brands.map(brand => brand.id).join(',') ===
					b.group.brands.map(brand => brand.id).join(',')
			: a.categoryId === b.categoryId &&
				(a.categoryId !== null ||
					(a.brand.id === b.brand.id && a.brand.query === b.brand.query))
	return (
		targetMatches &&
		a.radius === b.radius &&
		a.origin.center.lat === b.origin.center.lat &&
		a.origin.center.lng === b.origin.center.lng
	)
}
