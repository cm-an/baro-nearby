export type Bounds = [number, number, number, number]
export type RegionLevel = 'province' | 'district' | 'town'
export type Region = {
	id: string
	name: string
	parentId: string | null
	level: RegionLevel
	bounds: Bounds
}
export type RegionGeometry =
	| { type: 'Polygon'; coordinates: number[][][] }
	| { type: 'MultiPolygon'; coordinates: number[][][][] }
export type RegionFeature = {
	type: 'Feature'
	properties: { id: string }
	geometry: RegionGeometry
}
export type TravelIndex = {
	version: 1
	boundaryVersion: string
	source: { name: string; url: string; date: string; license: string }
	nodes: Region[]
	byId: Map<string, Region>
	children: Map<string | null, Region[]>
	totals: Map<string, number>
}
export type VisitState = 'none' | 'partial' | 'all'
export function travelZoomRange(fitZoom: number) {
	const fitted = Math.max(4, Math.min(19, fitZoom))
	return { minZoom: Math.max(4, fitted - 1), maxZoom: Math.min(19, fitted + 2) }
}
export function travelPinchZoom(
	zoom: number,
	deltaPixels: number,
	range: { minZoom: number; maxZoom: number },
) {
	return Math.max(
		range.minZoom,
		Math.min(range.maxZoom, zoom - deltaPixels / (100 * Math.LN2)),
	)
}
export type RegionDrawing = {
	region: Region
	geometry: RegionGeometry
	state: VisitState
	selected: boolean
	context?: boolean
	interactive?: boolean
}
export function canSelectTravelRegion(
	region: Region | undefined,
	parentId: string | null,
) {
	return (
		!!region &&
		(region.level === 'province'
			? region.id !== parentId
			: region.level === 'district' && region.parentId === parentId)
	)
}
export type TravelRecord = {
	version: 2
	boundaryVersion: string
	visitedDistrictIds: string[]
	unmappedTownIds?: string[]
}
export const TRAVEL_KEY = 'baro.travel.v2'
export const LEGACY_TRAVEL_KEY = 'baro.travel.v1'
const isObject = (v: unknown): v is Record<string, unknown> =>
	!!v && typeof v === 'object' && !Array.isArray(v)
const validId = (v: unknown): v is string =>
	typeof v === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(v)
const levels = ['province', 'district', 'town'] as const
export function validBounds(v: unknown): v is Bounds {
	return (
		Array.isArray(v) &&
		v.length === 4 &&
		v.every(n => typeof n === 'number' && Number.isFinite(n)) &&
		v[0] >= -180 &&
		v[2] <= 180 &&
		v[1] >= -90 &&
		v[3] <= 90 &&
		v[0] < v[2] &&
		v[1] < v[3]
	)
}
export function parseTravelIndex(raw: unknown): TravelIndex {
	if (
		!isObject(raw) ||
		raw.version !== 1 ||
		typeof raw.boundaryVersion !== 'string' ||
		!raw.boundaryVersion ||
		!isObject(raw.source) ||
		!['name', 'url', 'date', 'license'].every(
			k =>
				typeof raw.source === 'object' &&
				raw.source !== null &&
				typeof (raw.source as Record<string, unknown>)[k] === 'string',
		) ||
		!Array.isArray(raw.nodes) ||
		!raw.nodes.length ||
		raw.nodes.length > 20000
	)
		throw new Error('지역 정보의 형식이 올바르지 않아요.')
	const nodes: Region[] = raw.nodes.map(v => {
		if (
			!isObject(v) ||
			!validId(v.id) ||
			typeof v.name !== 'string' ||
			!v.name.trim() ||
			v.name.length > 100 ||
			!levels.includes(v.level as RegionLevel) ||
			!(v.parentId === null || validId(v.parentId)) ||
			!validBounds(v.bounds)
		)
			throw new Error('지역 정보가 누락되었어요.')
		return {
			id: v.id,
			name: v.name,
			parentId: v.parentId,
			level: v.level as RegionLevel,
			bounds: v.bounds,
		}
	})
	const byId = new Map(nodes.map(n => [n.id, n]))
	if (byId.size !== nodes.length) throw new Error('중복된 지역 정보가 있어요.')
	const children = new Map<string | null, Region[]>()
	const totals = new Map<string, number>()
	for (const node of nodes) {
		const parent = node.parentId === null ? undefined : byId.get(node.parentId)
		if (
			node.level === 'province'
				? node.parentId !== null
				: !parent ||
					levels.indexOf(parent.level) !== levels.indexOf(node.level) - 1
		)
			throw new Error('지역의 상하위 관계를 확인할 수 없어요.')
		children.set(node.parentId, [...(children.get(node.parentId) || []), node])
		if (node.level === 'district') {
			let current: Region | undefined = node
			while (current) {
				totals.set(current.id, (totals.get(current.id) || 0) + 1)
				current = current.parentId ? byId.get(current.parentId) : undefined
			}
		}
	}
	if (nodes.some(n => n.level !== 'town' && !children.get(n.id)?.length))
		throw new Error('하위 지역 정보가 누락되었어요.')
	return {
		version: 1,
		boundaryVersion: raw.boundaryVersion,
		source: raw.source as TravelIndex['source'],
		nodes,
		byId,
		children,
		totals,
	}
}
export function regionBounds(regions: Region[]): Bounds {
	return [
		Math.min(...regions.map(n => n.bounds[0])),
		Math.min(...regions.map(n => n.bounds[1])),
		Math.max(...regions.map(n => n.bounds[2])),
		Math.max(...regions.map(n => n.bounds[3])),
	]
}
export function visitCounts(
	index: TravelIndex,
	ids: string[],
): Map<string, number> {
	const counts = new Map<string, number>()
	for (const id of new Set(ids)) {
		let node = index.byId.get(id)
		if (node?.level !== 'district') continue
		while (node) {
			counts.set(node.id, (counts.get(node.id) || 0) + 1)
			node = node.parentId ? index.byId.get(node.parentId) : undefined
		}
	}
	return counts
}
export function visitState(visited: number, total: number): VisitState {
	return total > 0 && visited === total
		? 'all'
		: visited > 0
			? 'partial'
			: 'none'
}
export const visitLabel = {
	none: '미방문',
	partial: '일부 방문',
	all: '전체 방문',
}
export function restoreTravelRecord(
	raw: string | null,
	index: TravelIndex,
	legacyRaw: string | null = null,
): {
	record: TravelRecord
	readOnly: boolean
	warning: string
	migrated: boolean
} {
	const empty: TravelRecord = {
		version: 2,
		boundaryVersion: index.boundaryVersion,
		visitedDistrictIds: [],
	}
	const readIds = (value: unknown): string[] => {
		if (!Array.isArray(value) || value.length > 20000 || !value.every(validId))
			throw new Error('Invalid saved IDs')
		return [...new Set(value)]
	}
	try {
		if (raw === null && legacyRaw === null)
			return { record: empty, readOnly: false, warning: '', migrated: false }
		const legacy = raw === null
		const v: unknown = JSON.parse((legacy ? legacyRaw : raw)!)
		if (
			!isObject(v) ||
			v.version !== (legacy ? 1 : 2) ||
			typeof v.boundaryVersion !== 'string' ||
			!v.boundaryVersion
		)
			throw new Error()
		let record: TravelRecord
		if (legacy) {
			const towns = readIds(v.visitedTownIds)
			const districts = new Set<string>(),
				unmapped: string[] = []
			for (const id of towns) {
				const town = index.byId.get(id)
				if (
					v.boundaryVersion === index.boundaryVersion &&
					town?.level === 'town' &&
					town.parentId
				)
					districts.add(town.parentId)
				else unmapped.push(id)
			}
			record = {
				version: 2,
				boundaryVersion: v.boundaryVersion,
				visitedDistrictIds: [...districts],
				...(unmapped.length ? { unmappedTownIds: unmapped } : {}),
			}
		} else {
			const unmapped =
				v.unmappedTownIds === undefined ? [] : readIds(v.unmappedTownIds)
			record = {
				version: 2,
				boundaryVersion: v.boundaryVersion,
				visitedDistrictIds: readIds(v.visitedDistrictIds),
				...(unmapped.length ? { unmappedTownIds: unmapped } : {}),
			}
		}
		const readOnly = v.boundaryVersion !== index.boundaryVersion
		return {
			record,
			readOnly,
			migrated: legacy && !readOnly,
			warning: readOnly
				? '경계 기준이 달라 이전 기록을 보관 중이에요. 기록 이관이 확인될 때까지 수정할 수 없어요.'
				: legacy && record.visitedDistrictIds.length
					? '이전 읍·면·동 기록을 소속 시·군·구의 방문 기록으로 옮겼어요.'
					: '',
		}
	} catch {
		return {
			record: empty,
			readOnly: true,
			migrated: false,
			warning:
				'이전 방문 기록을 읽지 못했어요. 원본을 보관하기 위해 새 기록 저장을 멈췄어요.',
		}
	}
}
export function toggleTravelVisit(
	record: TravelRecord,
	index: TravelIndex,
	id: string,
): TravelRecord {
	if (record.boundaryVersion !== index.boundaryVersion)
		throw new Error('경계 기준을 확인해주세요.')
	if (index.byId.get(id)?.level !== 'district')
		throw new Error('시·군·구에서 방문 여부를 체크해주세요.')
	return {
		...record,
		visitedDistrictIds: record.visitedDistrictIds.includes(id)
			? record.visitedDistrictIds.filter(v => v !== id)
			: [...record.visitedDistrictIds, id],
	}
}
function validRing(raw: unknown): boolean {
	if (
		!Array.isArray(raw) ||
		raw.length < 4 ||
		!raw.every(
			p =>
				Array.isArray(p) &&
				p.length >= 2 &&
				p.every(n => typeof n === 'number' && Number.isFinite(n)) &&
				Math.abs(p[0]) <= 180 &&
				Math.abs(p[1]) <= 90,
		)
	)
		return false
	const first = raw[0],
		last = raw[raw.length - 1]
	return first[0] === last[0] && first[1] === last[1]
}
export function parseTravelGeometry(
	raw: unknown,
	expected: Region[],
): RegionFeature[] {
	if (
		!isObject(raw) ||
		raw.type !== 'FeatureCollection' ||
		!Array.isArray(raw.features) ||
		raw.features.length !== expected.length
	)
		throw new Error('지역 경계를 불러오지 못했어요.')
	const expectedIds = new Set(expected.map(n => n.id)),
		seen = new Set<string>()
	return raw.features.map(v => {
		if (
			!isObject(v) ||
			v.type !== 'Feature' ||
			!isObject(v.properties) ||
			typeof v.properties.id !== 'string' ||
			!expectedIds.has(v.properties.id) ||
			seen.has(v.properties.id) ||
			!isObject(v.geometry)
		)
			throw new Error('지역 경계와 지역 정보가 일치하지 않아요.')
		const g = v.geometry
		const polygons =
			g.type === 'Polygon'
				? [g.coordinates]
				: g.type === 'MultiPolygon'
					? g.coordinates
					: null
		if (
			!Array.isArray(polygons) ||
			!polygons.length ||
			!polygons.every(p => Array.isArray(p) && p.length && p.every(validRing))
		)
			throw new Error('지역 경계의 좌표가 올바르지 않아요.')
		seen.add(v.properties.id)
		return {
			type: 'Feature',
			properties: { id: v.properties.id },
			geometry: g as RegionGeometry,
		}
	})
}
const assetCache = new Map<string, unknown>()
const geometryCache = new Map<string, RegionFeature[]>()
async function loadAsset(path: string, signal: AbortSignal) {
	if (assetCache.has(path)) return assetCache.get(path)
	const response = await fetch(path, { signal })
	if (!response.ok)
		throw new Error(
			'지역 데이터를 불러오지 못했어요. 연결을 확인하고 다시 시도해주세요.',
		)
	const data: unknown = await response.json()
	signal.throwIfAborted()
	// Only trusted parsed responses are retained by the public loaders below.
	return data
}
export async function loadTravelIndex(signal: AbortSignal) {
	const path = '/travel/index.json'
	const raw = await loadAsset(path, signal),
		index = parseTravelIndex(raw)
	assetCache.set(path, raw)
	return index
}
export async function loadTravelGeometry(
	index: TravelIndex,
	parentId: string | null,
	signal: AbortSignal,
) {
	if (parentId !== null && index.byId.get(parentId)?.level !== 'province')
		throw new Error('시·도에서 시·군·구를 선택해주세요.')
	const path = `/travel/geometry/${parentId || 'korea'}.json?v=${encodeURIComponent(index.boundaryVersion)}`
	signal.throwIfAborted()
	const cached = geometryCache.get(path)
	if (cached) return cached
	const raw = await loadAsset(path, signal),
		features = parseTravelGeometry(raw, index.children.get(parentId) || [])
	assetCache.set(path, raw)
	geometryCache.set(path, features)
	return features
}
