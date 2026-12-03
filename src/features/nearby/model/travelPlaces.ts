import { readLocationPoint } from './locations.ts'
import type { SavedLocation } from './types.ts'
import type {
	Bounds,
	RegionFeature,
	TravelIndex,
	TravelRecord,
} from './travel.ts'

export type TravelVisit = {
	id: string
	date: string
	note: string
	inTimeline?: boolean
}
export type TravelPlace = SavedLocation & {
	note: string
	visits?: TravelVisit[]
}
export const TRAVEL_PLACES_KEY = 'baro.travel-places.v1'
export const TRAVEL_PLACE_PREFERENCES_KEY = 'baro.travel-place-preferences.v1'
export const MAX_TRAVEL_PLACES = 200
export const MAX_TRAVEL_PLACE_NOTE = 1000
export const MAX_TRAVEL_VISITS = 100
export type TravelPlaceFilters = {
	query: string
	provinceId: string
	districtId: string
}
export const EMPTY_TRAVEL_PLACE_FILTERS: TravelPlaceFilters = {
	query: '',
	provinceId: '',
	districtId: '',
}
export const UNMATCHED_TRAVEL_REGION = 'unmatched'

export function restoreTravelTimelinePreference(raw: string | null): boolean {
	try {
		const value: unknown = JSON.parse(raw || 'null')
		return (
			!!value &&
			typeof value === 'object' &&
			'version' in value &&
			value.version === 1 &&
			'inTimeline' in value &&
			value.inTimeline === true
		)
	} catch {
		return false
	}
}

export function serializeTravelTimelinePreference(inTimeline: boolean): string {
	return JSON.stringify({ version: 1, inTimeline })
}

const validId = (id: unknown): id is string =>
	typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/i.test(id)
const validNote = (note: unknown): note is string =>
	typeof note === 'string' &&
	note.length <= MAX_TRAVEL_PLACE_NOTE &&
	!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(note)

export function isTravelDate(value: unknown): value is string {
	if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
		return false
	const [year, month, day] = value.split('-').map(Number)
	const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
	const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
	return (
		year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1]
	)
}

export function todayTravelDate(now = new Date()): string {
	return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
		.map((part, i) => String(part).padStart(i === 0 ? 4 : 2, '0'))
		.join('-')
}

export function formatTravelVisitDate(date: string): string {
	return new Intl.DateTimeFormat('ko-KR', {
		year: 'numeric',
		month: 'long',
		day: 'numeric',
		weekday: 'short',
	}).format(new Date(`${date}T12:00:00`))
}

function readTravelVisit(value: unknown): TravelVisit | null {
	const v = value as Partial<TravelVisit> | null
	if (
		!v ||
		!validId(v.id) ||
		!isTravelDate(v.date) ||
		!validNote(v.note) ||
		(v.inTimeline !== undefined && typeof v.inTimeline !== 'boolean')
	)
		return null
	return {
		id: v.id,
		date: v.date,
		note: v.note.trim(),
		...(v.inTimeline !== undefined ? { inTimeline: v.inTimeline } : {}),
	}
}

function matchesTravelQuery(fields: string[], query: string): boolean {
	const normalize = (value: string) =>
		value.normalize('NFKC').toLowerCase().trim()
	const words = normalize(query).split(/\s+/).filter(Boolean)
	const normalized = fields.map(normalize)
	return words.every(word => normalized.some(field => field.includes(word)))
}

export function travelTimelineEntries(items: TravelPlace[], query = '') {
	return items
		.flatMap(place =>
			(place.visits || [])
				.filter(
					visit =>
						visit.inTimeline !== false &&
						matchesTravelQuery(
							[place.name, place.address, place.note, visit.note],
							query,
						),
				)
				.map(visit => ({ place, visit })),
		)
		.sort((a, b) => b.visit.date.localeCompare(a.visit.date))
}

export function latestTravelVisit(place: TravelPlace): TravelVisit | undefined {
	return sortedTravelVisits(place)[0]
}

export function sortedTravelVisits(place: TravelPlace): TravelVisit[] {
	return [...(place.visits || [])].sort((a, b) => b.date.localeCompare(a.date))
}

export function filterTravelPlaces(
	items: TravelPlace[],
	index: Pick<TravelIndex, 'byId'>,
	districts: ReadonlyMap<string, string>,
	filters: TravelPlaceFilters,
): TravelPlace[] {
	return items.filter(place => {
		const district = districts.get(place.id)
		if (filters.provinceId === UNMATCHED_TRAVEL_REGION) {
			if (district) return false
		} else if (
			filters.provinceId &&
			index.byId.get(district || '')?.parentId !== filters.provinceId
		)
			return false
		if (filters.districtId && district !== filters.districtId) return false
		return matchesTravelQuery(
			[
				place.name,
				place.address,
				place.note,
				...(place.visits || []).map(v => v.note),
			],
			filters.query,
		)
	})
}

function readTravelPlace(value: unknown): TravelPlace | null {
	const point = readLocationPoint(value)
	const v = value as Partial<TravelPlace> | null
	if (
		!point ||
		!point.address ||
		point.name.length > 80 ||
		!validId(v?.id) ||
		!validNote(v?.note)
	)
		return null
	const item: TravelPlace = { ...point, id: v.id, note: v.note.trim() }
	if (v.visits !== undefined) {
		if (!Array.isArray(v.visits) || v.visits.length > MAX_TRAVEL_VISITS)
			return null
		const visits = v.visits.map(readTravelVisit)
		if (
			visits.some(visit => !visit) ||
			new Set(visits.map(v => v?.id)).size !== visits.length
		)
			return null
		item.visits = visits as TravelVisit[]
	}
	return item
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
			let item = readTravelPlace(value)
			if (!item && value && typeof value === 'object' && 'visits' in value) {
				// A damaged visit must not hide an otherwise valid saved location.
				item = readTravelPlace({ ...value, visits: undefined })
				damaged = true
			}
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
	const previous = items.find(saved => saved.id === value.id)
	const item = readTravelPlace({
		...value,
		visits: value.visits === undefined ? previous?.visits : value.visits,
	})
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

export function upsertTravelVisit(
	items: TravelPlace[],
	placeId: string,
	value: TravelVisit,
	today = todayTravelDate(),
): TravelPlace[] {
	const place = items.find(item => item.id === placeId)
	if (!place) throw new Error('장소 기록을 찾을 수 없어요.')
	const visits = place.visits || []
	const previous = visits.find(v => v.id === value.id)
	const visit = readTravelVisit({
		...value,
		inTimeline:
			value.inTimeline === undefined ? previous?.inTimeline : value.inTimeline,
	})
	if (!visit || visit.date > today)
		throw new Error(
			'오늘 또는 이전 날짜를 선택하고 메모는 1,000글자 이내로 입력해주세요.',
		)
	const exists = visits.some(v => v.id === visit.id)
	if (!exists && visits.length >= MAX_TRAVEL_VISITS)
		throw new Error('한 장소에 방문 기록을 최대 100개까지 저장할 수 있어요.')
	return upsertTravelPlace(items, {
		...place,
		visits: exists
			? visits.map(v => (v.id === visit.id ? visit : v))
			: [...visits, visit],
	})
}

export function removeTravelVisit(
	items: TravelPlace[],
	placeId: string,
	visitId: string,
): TravelPlace[] {
	const place = items.find(item => item.id === placeId)
	if (!place) throw new Error('장소 기록을 찾을 수 없어요.')
	return upsertTravelPlace(items, {
		...place,
		visits: (place.visits || []).filter(v => v.id !== visitId),
	})
}

// Compute both changes before the hook persists anything, including validation failures.
export function upsertTravelPlaceWithVisit(
	items: TravelPlace[],
	value: TravelPlace,
	visit?: TravelVisit,
	today = todayTravelDate(),
): TravelPlace[] {
	const next = upsertTravelPlace(items, value)
	return visit ? upsertTravelVisit(next, value.id, visit, today) : next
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

export function travelPlacesBounds(places: TravelPlace[]): Bounds | null {
	if (!places.length) return null
	const bounds = places.map(travelPlaceBounds)
	return [
		Math.min(...bounds.map(b => b[0])),
		Math.min(...bounds.map(b => b[1])),
		Math.max(...bounds.map(b => b[2])),
		Math.max(...bounds.map(b => b[3])),
	]
}

export function travelPlaceDistrictIds(
	index: Pick<TravelIndex, 'byId'>,
	features: RegionFeature[],
	places: Pick<TravelPlace, 'lat' | 'lng'>[],
): string[] {
	return [
		...new Set(
			findTravelPlaceDistricts(index, features, places).filter(
				(id): id is string => id !== null,
			),
		),
	]
}

export function travelPlaceDistrictMap(
	index: Pick<TravelIndex, 'byId'>,
	features: RegionFeature[],
	places: TravelPlace[],
): Map<string, string> {
	const districts = findTravelPlaceDistricts(index, features, places)
	return new Map(
		places.flatMap((place, i) =>
			districts[i] ? [[place.id, districts[i]!]] : [],
		),
	)
}

function findTravelPlaceDistricts(
	index: Pick<TravelIndex, 'byId'>,
	features: RegionFeature[],
	places: Pick<TravelPlace, 'lat' | 'lng'>[],
): (string | null)[] {
	const districts = [
		...new Map(
			features.map(feature => [feature.properties.id, feature]),
		).values(),
	]
		.filter(
			feature => index.byId.get(feature.properties.id)?.level === 'district',
		)
		.sort((a, b) => a.properties.id.localeCompare(b.properties.id))
	const matches: (string | null)[] = []
	for (const place of places) {
		let matched: string | null = null
		if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) {
			matches.push(null)
			continue
		}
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
				matched = feature.properties.id
				break
			}
		}
		matches.push(matched)
	}
	return matches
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
