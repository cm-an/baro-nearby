import { BRANDS, DEFAULT_FAVORITES } from './catalog.ts'
import type { Brand, Coordinate, OsmElement, Place } from './types.ts'

export function brandsInCategory(category: string, brands: Brand[]) {
	return category === 'all'
		? []
		: brands.filter(brand => brand.category === category)
}

export function kakaoCategoryCode(brand: Brand) {
	const codes: Record<string, string> = {
		convenience: 'CS2',
		coffee: 'CE7',
		fuel: 'OL7',
		food: 'FD6',
		cinema: 'CT1',
		hotel: 'AD5',
	}
	return codes[brand.category || '']
}

export function brandSearchKey(brand: Brand) {
	return JSON.stringify([
		brand.id,
		brand.query,
		brand.pattern || '',
		brand.categoryPattern || '',
		kakaoCategoryCode(brand) || '',
		!!brand.fuel,
		!!brand.food,
	])
}

export function mergeBrandPlaces(groups: { brand: Brand; places: Place[] }[]) {
	const unique = new Map<string, Place>()
	for (const { brand, places } of groups)
		for (const place of places) {
			const id = `${place.source}:${place.id}`
			if (!unique.has(id)) unique.set(id, { ...place, brand })
		}
	return [...unique.values()].sort((a, b) => a.distance - b.distance)
}

export async function searchBrandPlaces(
	brands: Brand[],
	search: (brand: Brand) => Promise<Place[]>,
	signal: AbortSignal,
) {
	const groups: { brand: Brand; places: Place[] }[] = new Array(brands.length)
	let cursor = 0,
		failedBrandCount = 0
	let firstError: unknown
	async function worker() {
		while (cursor < brands.length) {
			signal.throwIfAborted()
			const index = cursor++,
				brand = brands[index]
			try {
				const places = await search(brand)
				signal.throwIfAborted()
				groups[index] = { brand, places }
			} catch (error) {
				signal.throwIfAborted()
				firstError ??= error
				failedBrandCount++
			}
		}
	}
	await Promise.all(Array.from({ length: Math.min(3, brands.length) }, worker))
	signal.throwIfAborted()
	if (brands.length && failedBrandCount === brands.length)
		throw firstError instanceof Error
			? firstError
			: new Error('매장 검색에 연결하지 못했어요.')
	return { places: mergeBrandPlaces(groups.filter(Boolean)), failedBrandCount }
}

export function matchesPlaceCategory(brand: Brand, categoryName: string) {
	return (
		!brand.categoryPattern ||
		new RegExp(brand.categoryPattern, 'i').test(categoryName)
	)
}

export function matchesPlaceName(brand: Brand, name: string) {
	if (!brand.pattern) return true
	const pattern = new RegExp(brand.pattern, 'i')
	return pattern.test(name) || pattern.test(name.replace(/\s+/g, ''))
}

export function escapeHtml(value: string = '') {
	return value.replace(
		/[&<>"']/g,
		c =>
			({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
				c
			]!,
	)
}

export function buildOverpassQuery(
	brand: Brand,
	center: Coordinate,
	radius = 3000,
) {
	if (
		!Number.isFinite(center.lat) ||
		!Number.isFinite(center.lng) ||
		Math.abs(center.lat) > 90 ||
		Math.abs(center.lng) > 180
	)
		throw new Error('올바른 위치를 선택해주세요.')
	const literal = brand.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
	const pattern = (brand.pattern || literal)
		.replace(/\\/g, '\\\\')
		.replace(/"/g, '\\"')
		.replace(/[\n\r]/g, ' ')
	const filter =
		brand.category === 'cinema'
			? '["amenity"="cinema"]'
			: brand.fuel
				? '["amenity"="fuel"]'
				: brand.food
					? '["amenity"~"restaurant|fast_food|cafe"]'
					: ''
	return `[out:json][timeout:18];nwr(around:${Math.min(10000, Math.max(300, radius))},${center.lat},${center.lng})${filter}[~"^(name|name:ko|name:en|brand|operator)$"~"${pattern}",i];out center tags 100;`
}

export function distanceMeters(a: Coordinate, b: Coordinate) {
	const rad = Math.PI / 180
	const lat = (b.lat - a.lat) * rad,
		lng = (b.lng - a.lng) * rad
	const h =
		Math.sin(lat / 2) ** 2 +
		Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(lng / 2) ** 2
	return Math.round(
		6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h))),
	)
}

export function formatDistance(meters: number) {
	return meters < 1000
		? `${Math.round(meters)}m`
		: `${(meters / 1000).toFixed(1)}km`
}

export function normalizePlaces(
	elements: OsmElement[],
	center: Coordinate,
): Place[] {
	const points = elements
		.flatMap(el => {
			const t = el.tags || {},
				p = el.center || el
			if (
				typeof p.lat !== 'number' ||
				typeof p.lon !== 'number' ||
				!Number.isFinite(p.lat) ||
				!Number.isFinite(p.lon)
			)
				return []
			return [
				{
					id: `${el.type}/${el.id}`,
					name: t['name:ko'] || t.name || t.brand || '이름 없는 장소',
					lat: p.lat,
					lng: p.lon,
					address: [
						t['addr:city'],
						t['addr:district'],
						t['addr:street'],
						t['addr:housenumber'],
					]
						.filter(Boolean)
						.join(' '),
					phone: t.phone || t['contact:phone'] || '',
					distance: distanceMeters(center, { lat: p.lat, lng: p.lon }),
					source: 'osm' as const,
				},
			]
		})
		.sort((a, b) => a.distance - b.distance)
	return points
		.filter(
			(p, i) =>
				!points
					.slice(0, i)
					.some(
						other => other.name === p.name && distanceMeters(other, p) < 40,
					),
		)
		.slice(0, 30)
}

export function restoreFavorites(
	raw: string | null,
	brands = BRANDS,
): string[] {
	try {
		const ids: unknown = JSON.parse(raw || 'null')
		if (!Array.isArray(ids)) return [...DEFAULT_FAVORITES]
		return [
			...new Set(
				ids.filter(
					(id): id is string =>
						typeof id === 'string' && brands.some(b => b.id === id),
				),
			),
		]
	} catch {
		return [...DEFAULT_FAVORITES]
	}
}

export function findBrand(query: string, brands = BRANDS) {
	const q = query.trim().toLowerCase().replace(/\s+/g, '')
	return brands.find(b =>
		[b.name, b.query, b.id].some(
			v => v.toLowerCase().replace(/\s+/g, '') === q,
		),
	)
}

export function previewPlaces(
	brand: Brand,
	center: Coordinate,
	radius: number,
): Place[] {
	return [
		{ lat: 0.002, lng: -0.0029 },
		{ lat: -0.0024, lng: 0.0043 },
		{ lat: 0.0052, lng: 0.0055 },
		{ lat: -0.008, lng: -0.0071 },
	]
		.map((offset, i) => {
			const p = { lat: center.lat + offset.lat, lng: center.lng + offset.lng }
			return {
				...p,
				id: `preview-${i}`,
				name: `${brand.name} · 예시 매장 ${String.fromCharCode(65 + i)}`,
				address: '화면 확인용 예시 위치',
				distance: distanceMeters(center, p),
				source: 'preview' as const,
				phone: '',
			}
		})
		.filter(p => p.distance <= radius)
		.sort((a, b) => a.distance - b.distance)
}
