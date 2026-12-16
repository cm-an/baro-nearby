import { isTravelDate, todayTravelDate } from './travelPlaces.ts'

export type Bounds = [number, number, number, number]
// Presentation frame only; administrative bounds and offshore geometry stay intact.
export const KOREA_OVERVIEW_BOUNDS: Bounds = [126, 33.05, 129.7, 38.75]
// Movement frame includes offshore islands and keeps the overview's longitude center.
export const KOREA_PAN_BOUNDS: Bounds = [123.25, 31.5, 132.45, 40]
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
export const TRAVEL_PROVINCE_COLORS = [
	{ id: '11', name: '서울 블루', fill: '#b6cff0', soft: '#e9f0fa' },
	{ id: '21', name: '부산 페리윙클', fill: '#c0cbec', soft: '#edf0fa' },
	{ id: '22', name: '대구 모브', fill: '#dfc7db', soft: '#f6eef5' },
	{ id: '23', name: '인천 씨폼', fill: '#b9ded5', soft: '#eaf5f2' },
	{ id: '24', name: '광주 샌드', fill: '#e5d99e', soft: '#f7f3e2' },
	{ id: '25', name: '대전 라일락', fill: '#d9c5e4', soft: '#f3edf7' },
	{ id: '26', name: '울산 피스타치오', fill: '#d7e5bb', soft: '#f2f7eb' },
	{ id: '29', name: '세종 스카이', fill: '#b9e0ec', soft: '#eaf6fa' },
	{ id: '31', name: '경기 라벤더', fill: '#d0c4ed', soft: '#f0edfa' },
	{ id: '32', name: '강원 민트', fill: '#b8ddb7', soft: '#eaf5e9' },
	{ id: '33', name: '충북 버터', fill: '#f0d69d', soft: '#fbf3e2' },
	{ id: '34', name: '충남 피치', fill: '#f2c8ab', soft: '#fbefe6' },
	{ id: '35', name: '전북 세이지', fill: '#cddda8', soft: '#f0f5e5' },
	{ id: '36', name: '전남 아쿠아', fill: '#a9d8cd', soft: '#e5f3ef' },
	{ id: '37', name: '경북 미스트', fill: '#b6d9e7', soft: '#e9f4f8' },
	{ id: '38', name: '경남 애프리콧', fill: '#f1d5ac', soft: '#fbf2e6' },
	{ id: '39', name: '제주 로즈', fill: '#ebcada', soft: '#f9eff4' },
] as const
export const TRAVEL_CUSTOM_COLOR = {
	id: 'red',
	name: '빨강 강조',
	fill: '#d94b60',
	soft: '#f8d7de',
} as const
export type TravelColorId =
	(typeof TRAVEL_PROVINCE_COLORS)[number]['id'] | 'red' | 'default'
export const DEFAULT_TRAVEL_COLOR: TravelColorId = 'default'
// Keep previous preferences readable without rewriting or discarding saved records.
const storedColorIds = [
	'orange',
	'red',
	'amber',
	'lime',
	'green',
	'teal',
	'sky',
	'blue',
	'violet',
	'pink',
] as const
type StoredTravelColorId = (typeof storedColorIds)[number]
function isTravelColor(value: unknown): value is StoredTravelColorId {
	return storedColorIds.includes(value as StoredTravelColorId)
}
export function travelColor(id: TravelColorId) {
	return id === 'red'
		? TRAVEL_CUSTOM_COLOR
		: TRAVEL_PROVINCE_COLORS.find(color => color.id === id) || {
				id: 'default',
				name: '기본 파스텔',
				fill: '#d2dde4',
				soft: '#f1f5f7',
			}
}
export function travelZoomRange(fitZoom: number, overview = false) {
	const fitted = Math.max(4, Math.min(19, fitZoom))
	return {
		minZoom: overview ? fitted : Math.max(4, fitted - 1),
		maxZoom: Math.min(19, fitted + 2),
	}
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
export function travelPinchShouldGoUp(
	zoomDelta: number,
	parentId: string | null,
	selectedId: string | null,
) {
	return (
		Number.isFinite(zoomDelta) &&
		zoomDelta <= -0.6 &&
		!!(parentId || selectedId)
	)
}
export type RegionDrawing = {
	region: Region
	geometry: RegionGeometry
	state: VisitState
	selected: boolean
	context?: boolean
	interactive?: boolean
	color?: TravelColorId
	selectId?: string
	overview?: boolean
	outline?: boolean
}
export function travelMapDrawings(
	index: TravelIndex,
	record: TravelRecord,
	layers: {
		country: RegionFeature[]
		overview: RegionFeature[]
		active: RegionFeature[]
		parentId: string | null
		selectedId: string | null
		transitioning: boolean
		loading: boolean
	},
): RegionDrawing[] {
	const counts = visitCounts(index, record.visitedDistrictIds)
	const districts = new Map<
		string,
		{ feature: RegionFeature; overview: boolean }
	>()
	for (const feature of layers.overview) {
		const region = index.byId.get(feature.properties.id)
		if (region?.level === 'district')
			districts.set(region.id, { feature, overview: true })
	}
	for (const feature of layers.active) {
		const region = index.byId.get(feature.properties.id)
		if (region?.level === 'district')
			districts.set(region.id, {
				feature,
				overview: region.parentId !== layers.parentId,
			})
	}
	const detailed = new Set(
		[...districts.keys()].map(id => index.byId.get(id)!.parentId),
	)
	const draw = (feature: RegionFeature, overview = false): RegionDrawing => {
		const region = index.byId.get(feature.properties.id)!
		return {
			region,
			geometry: feature.geometry,
			state: visitState(
				counts.get(region.id) || 0,
				index.totals.get(region.id)!,
			),
			color: travelRegionColor(record, index, region.id),
			selected: region.id === (layers.selectedId ?? layers.parentId),
			context:
				overview || (region.level === 'province' && layers.parentId !== null),
			selectId: region.id,
			overview,
			outline: region.level === 'province' && detailed.has(region.id),
			interactive: canSelectTravelRegion(region, layers.parentId),
		}
	}
	return [
		...layers.country.map(feature => draw(feature)),
		...[...districts.values()].map(({ feature, overview }) =>
			draw(feature, overview),
		),
	]
}
export function canSelectTravelRegion(
	region: Region | undefined,
	parentId: string | null,
) {
	return (
		!!region &&
		(region.level === 'province'
			? region.id !== parentId
			: region.level === 'district')
	)
}
export type TravelRecord = {
	version: 2
	boundaryVersion: string
	visitedDistrictIds: string[]
	// IDs without a date are existing manual marks. Never infer a date on read.
	// Keep a single date in its original string format. Multiple dates are
	// strictly increasing, so stale clients reject them instead of losing data.
	visitedDistrictDates?: Record<string, string | string[]>
	unmappedTownIds?: string[]
	regionColors?: Record<string, StoredTravelColorId>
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
			const colors =
				isObject(v.regionColors) && Object.keys(v.regionColors).length <= 20000
					? (Object.fromEntries(
							Object.entries(v.regionColors).filter(
								([id, color]) => validId(id) && isTravelColor(color),
							),
						) as Record<string, StoredTravelColorId>)
					: {}
			record = {
				version: 2,
				boundaryVersion: v.boundaryVersion,
				visitedDistrictIds: readIds(v.visitedDistrictIds),
				...(unmapped.length ? { unmappedTownIds: unmapped } : {}),
				...(Object.keys(colors).length ? { regionColors: colors } : {}),
			}
			if (v.visitedDistrictDates !== undefined) {
				const dates = v.visitedDistrictDates
				const active = new Set(record.visitedDistrictIds)
				const saved: [string, string | string[]][] = []
				const valid =
					isObject(dates) &&
					Object.keys(dates).length <= 20000 &&
					Object.entries(dates).every(([id, value]) => {
						if (!validId(id)) return false
						const list = Array.isArray(value) ? value : [value]
						if (!isDistrictVisitDates(list)) return false
						// Stale dates must never revive an unchecked district.
						const packed = packDistrictVisitDates(list)
						if (active.has(id) && packed) saved.push([id, packed])
						return true
					})
				if (!valid)
					return {
						record,
						readOnly: true,
						migrated: false,
						warning:
							'방문 날짜를 읽지 못해 원본을 보존하고 있어요. 지역 기록을 수정할 수 없어요.',
					}
				if (saved.length)
					record.visitedDistrictDates = Object.fromEntries(saved)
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
// Both the previous and next list must fit in one conditional region write.
export const MAX_DISTRICT_VISIT_DATES = 512

export function isDistrictVisitDates(value: unknown): value is string[] {
	return (
		Array.isArray(value) &&
		value.length <= MAX_DISTRICT_VISIT_DATES &&
		value.every(
			(date, i) => isTravelDate(date) && (i === 0 || value[i - 1] < date),
		)
	)
}

export function packDistrictVisitDates(
	dates: string[],
): string | string[] | undefined {
	return dates.length > 1 ? dates : dates[0]
}

// undefined means unmarked. An empty array is an existing undated visit.
export function districtVisitHistory(
	record: TravelRecord,
	id: string,
): string[] | undefined {
	if (!record.visitedDistrictIds.includes(id)) return undefined
	const stored = record.visitedDistrictDates?.[id]
	return typeof stored === 'string' ? [stored] : (stored ?? [])
}

export function districtVisitDate(
	record: TravelRecord,
	id: string,
): string | null | undefined {
	const history = districtVisitHistory(record, id)
	return history === undefined ? undefined : (history.at(-1) ?? null)
}

export function sameDistrictHistory(
	a: string[] | undefined,
	b: string[] | undefined,
) {
	return (
		a === b ||
		(!!a && !!b && a.length === b.length && a.every((date, i) => date === b[i]))
	)
}
function assertTravelDistrict(
	record: TravelRecord,
	index: TravelIndex,
	id: string,
) {
	if (record.boundaryVersion !== index.boundaryVersion)
		throw new Error('경계 기준을 확인해주세요.')
	if (index.byId.get(id)?.level !== 'district')
		throw new Error('시·군·구에서 방문 여부를 체크해주세요.')
}
export type DistrictDateChange =
	| { kind: 'add'; date: string }
	| { kind: 'edit'; original: string; date: string }
	| { kind: 'remove'; original: string }
	| { kind: 'clear' }

export function changeDistrictVisitDate(
	record: TravelRecord,
	index: TravelIndex,
	id: string,
	change: DistrictDateChange,
	today = todayTravelDate(),
): TravelRecord {
	assertTravelDistrict(record, index, id)
	const previous = districtVisitHistory(record, id)
	if (change.kind === 'clear')
		return previous === undefined
			? record
			: toggleTravelVisit(record, index, id)
	const dates = previous?.slice() ?? []
	if (change.kind !== 'add') {
		const pos = dates.indexOf(change.original)
		if (pos < 0)
			throw new Error('방문 기록이 변경됐어요. 최신 기록을 확인해주세요.')
		if (change.kind === 'remove' && dates.length === 1)
			return toggleTravelVisit(record, index, id)
		dates.splice(pos, 1)
	}
	if (change.kind !== 'remove') {
		const { date } = change
		if (!isTravelDate(date) || !isTravelDate(today) || date > today)
			throw new Error('오늘 또는 이전 날짜를 선택해주세요.')
		if (dates.includes(date))
			throw new Error('이미 기록한 날짜예요. 다른 날짜를 선택해주세요.')
		if (dates.length >= MAX_DISTRICT_VISIT_DATES)
			throw new Error(
				`한 지역에 방문 날짜를 최대 ${MAX_DISTRICT_VISIT_DATES}개까지 저장할 수 있어요.`,
			)
		if (change.kind === 'edit' && change.original === date) return record
		dates.push(date)
		dates.sort()
	}
	return {
		...record,
		visitedDistrictIds:
			previous === undefined
				? [...record.visitedDistrictIds, id]
				: record.visitedDistrictIds,
		visitedDistrictDates: {
			...record.visitedDistrictDates,
			[id]: packDistrictVisitDates(dates)!,
		},
	}
}

export function setTravelDistrictVisitDate(
	record: TravelRecord,
	index: TravelIndex,
	id: string,
	date: string,
	today = todayTravelDate(),
): TravelRecord {
	const original = districtVisitDate(record, id)
	return changeDistrictVisitDate(
		record,
		index,
		id,
		original ? { kind: 'edit', original, date } : { kind: 'add', date },
		today,
	)
}
export function toggleTravelVisit(
	record: TravelRecord,
	index: TravelIndex,
	id: string,
	today = todayTravelDate(),
): TravelRecord {
	if (!record.visitedDistrictIds.includes(id))
		return setTravelDistrictVisitDate(record, index, id, today, today)
	assertTravelDistrict(record, index, id)
	const dates = { ...record.visitedDistrictDates }
	delete dates[id]
	const next: TravelRecord = {
		...record,
		visitedDistrictIds: record.visitedDistrictIds.filter(v => v !== id),
	}
	if (Object.keys(dates).length) next.visitedDistrictDates = dates
	else delete next.visitedDistrictDates
	return next
}
export function setTravelRegionColor(
	record: TravelRecord,
	index: TravelIndex,
	id: string,
	color: 'red' | null,
): TravelRecord {
	if (record.boundaryVersion !== index.boundaryVersion)
		throw new Error('경계 기준을 확인해주세요.')
	const region = index.byId.get(id)
	if (!region || region.level === 'town' || (color !== null && color !== 'red'))
		throw new Error('지역과 색상을 확인해주세요.')
	const colors = { ...record.regionColors }
	if (color === null) delete colors[id]
	else colors[id] = color
	const next: TravelRecord = { ...record, regionColors: colors }
	if (!Object.keys(colors).length) delete next.regionColors
	return next
}
export function toggleTravelMapVisit(
	record: TravelRecord,
	index: TravelIndex,
	id: string,
	today = todayTravelDate(),
): TravelRecord {
	const next = toggleTravelVisit(record, index, id, today)
	return next.visitedDistrictIds.includes(id)
		? setTravelRegionColor(next, index, id, null)
		: next
}
export function travelRegionColor(
	record: TravelRecord,
	index: TravelIndex,
	id: string,
): TravelColorId {
	const explicit = record.regionColors?.[id]
	if (isTravelColor(explicit)) return 'red'
	return travelRegionDefaultColor(record, index, id)
}
export function travelRegionDefaultColor(
	record: TravelRecord,
	index: TravelIndex,
	id: string,
): TravelColorId {
	const region = index.byId.get(id)
	if (region?.level === 'district') {
		const inherited = region.parentId && record.regionColors?.[region.parentId]
		if (isTravelColor(inherited)) return 'red'
	}
	const provinceId = region?.level === 'province' ? region.id : region?.parentId
	return (
		TRAVEL_PROVINCE_COLORS.find(color => color.id === provinceId)?.id ||
		DEFAULT_TRAVEL_COLOR
	)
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
export async function loadTravelOverview(
	index: TravelIndex,
	signal: AbortSignal,
	onProvince: (id: string, features: RegionFeature[]) => void,
) {
	const provinces = index.children.get(null) || []
	const failed: string[] = []
	let cursor = 0
	await Promise.all(
		Array.from({ length: Math.min(4, provinces.length) }, async () => {
			while (cursor < provinces.length) {
				signal.throwIfAborted()
				const province = provinces[cursor++]
				try {
					const features = await loadTravelGeometry(index, province.id, signal)
					signal.throwIfAborted()
					onProvince(province.id, features)
				} catch {
					signal.throwIfAborted()
					failed.push(province.id)
				}
			}
		}),
	)
	signal.throwIfAborted()
	return failed
}
