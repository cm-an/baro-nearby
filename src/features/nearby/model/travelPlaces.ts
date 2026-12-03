import { readLocationPoint } from './locations.ts'
import type { SavedLocation } from './types.ts'
import type {
	Bounds,
	RegionFeature,
	TravelIndex,
	TravelRecord,
} from './travel.ts'

export type TravelPlace = SavedLocation & { note: string }
export const TRAVEL_PLACES_KEY = 'baro.travel-places.v1'
export const MAX_TRAVEL_PLACES = 200
export const MAX_TRAVEL_PLACE_NOTE = 1000

function readTravelPlace(value: unknown): TravelPlace | null {
	const point = readLocationPoint(value)
	const v = value as Partial<TravelPlace> | null
	if (
		!point ||
		!point.address ||
		point.name.length > 80 ||
		typeof v?.id !== 'string' ||
		!/^[a-z0-9][a-z0-9-]{0,79}$/i.test(v.id) ||
		typeof v.note !== 'string' ||
		v.note.length > MAX_TRAVEL_PLACE_NOTE ||
		/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v.note)
	)
		return null
	return { ...point, id: v.id, note: v.note.trim() }
}

export function restoreTravelPlaces(raw: string | null): {
	items: TravelPlace[]
	readOnly: boolean
	warning: string
} {
	if (raw === null) return { items: [], readOnly: false, warning: '' }
	try {
		const data: unknown = JSON.parse(raw)
		if (
			!data ||
			typeof data !== 'object' ||
			!('version' in data) ||
			data.version !== 1 ||
			!('items' in data) ||
			!Array.isArray(data.items) ||
			data.items.length > MAX_TRAVEL_PLACES
		)
			throw new Error()
		const items: TravelPlace[] = []
		let damaged = false
		for (const value of data.items) {
			const item = readTravelPlace(value)
			if (!item || items.some(saved => saved.id === item.id)) damaged = true
			else items.push(item)
		}
		return {
			items,
			readOnly: damaged,
			warning: damaged
				? '일부 장소 기록을 읽지 못했어요. 원본을 보존하기 위해 읽기 전용으로 표시해요.'
				: '',
		}
	} catch {
		return {
			items: [],
			readOnly: true,
			warning:
				'저장한 장소 기록의 형식을 확인할 수 없어요. 원본을 보존하기 위해 새 기록을 저장하지 않아요.',
		}
	}
}

export function upsertTravelPlace(
	items: TravelPlace[],
	value: TravelPlace,
): TravelPlace[] {
	const item = readTravelPlace(value)
	if (!item)
		throw new Error(
			'검색 결과에서 주소를 선택하고 이름 80글자·메모 1,000글자 이내로 입력해주세요.',
		)
	const exists = items.some(saved => saved.id === item.id)
	if (!exists && items.length >= MAX_TRAVEL_PLACES)
		throw new Error('여행 장소는 최대 200개까지 저장할 수 있어요.')
	return exists
		? items.map(saved => (saved.id === item.id ? item : saved))
		: [...items, item]
}

export function serializeTravelPlaces(items: TravelPlace[]) {
	if (items.length > MAX_TRAVEL_PLACES)
		throw new Error('저장 가능한 장소 수를 초과했어요.')
	const parsed = items.map(readTravelPlace)
	if (
		parsed.some(item => !item) ||
		new Set(items.map(item => item.id)).size !== items.length
	)
		throw new Error('장소 기록을 확인해주세요.')
	return JSON.stringify({ version: 1, items: parsed })
}

export function travelPlaceBounds(place: TravelPlace): Bounds {
	return [
		Math.max(-180, place.lng - 0.01),
		Math.max(-90, place.lat - 0.01),
		Math.min(180, place.lng + 0.01),
		Math.min(90, place.lat + 0.01),
	]
}

export function travelPlaceDistrictIds(
	index: Pick<TravelIndex, 'byId'>,
	features: RegionFeature[],
	places: Pick<TravelPlace, 'lat' | 'lng'>[],
): string[] {
	const districts = [
		...new Map(
			features.map(feature => [feature.properties.id, feature]),
		).values(),
	]
		.filter(
			feature => index.byId.get(feature.properties.id)?.level === 'district',
		)
		.sort((a, b) => a.properties.id.localeCompare(b.properties.id))
	const ids = new Set<string>()
	for (const place of places) {
		if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) continue
		for (const feature of districts) {
			const [west, south, east, north] = index.byId.get(
				feature.properties.id,
			)!.bounds
			if (
				place.lng < west ||
				place.lng > east ||
				place.lat < south ||
				place.lat > north
			)
				continue
			const polygons =
				feature.geometry.type === 'Polygon'
					? [feature.geometry.coordinates]
					: feature.geometry.coordinates
			if (
				polygons.some(
					rings =>
						ringPosition(rings[0], place.lng, place.lat) >= 0 &&
						!rings
							.slice(1)
							.some(hole => ringPosition(hole, place.lng, place.lat) > 0),
				)
			) {
				ids.add(feature.properties.id)
				break
			}
		}
	}
	return [...ids]
}

// Derive the displayed visits without persisting automatic marks into manual records.
export function withTravelPlaceVisits(
	record: TravelRecord,
	districtIds: string[],
): TravelRecord {
	if (!districtIds.length) return record
	return {
		...record,
		visitedDistrictIds: [
			...new Set([...record.visitedDistrictIds, ...districtIds]),
		],
	}
}

// -1 outside, 0 on the boundary, 1 inside. Shared boundaries use stable region ID order.
function ringPosition(ring: number[][], x: number, y: number): -1 | 0 | 1 {
	let inside = false
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [ax, ay] = ring[j],
			[bx, by] = ring[i]
		const dx = bx - ax,
			dy = by - ay
		const length = Math.hypot(dx, dy)
		if (
			length > 0 &&
			Math.abs((x - ax) * dy - (y - ay) * dx) <= 1e-10 * length &&
			x >= Math.min(ax, bx) - 1e-10 &&
			x <= Math.max(ax, bx) + 1e-10 &&
			y >= Math.min(ay, by) - 1e-10 &&
			y <= Math.max(ay, by) + 1e-10
		)
			return 0
		if (ay > y !== by > y && x < ax + ((y - ay) * dx) / dy) inside = !inside
	}
	return inside ? 1 : -1
}
