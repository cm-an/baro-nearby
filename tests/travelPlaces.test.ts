import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
	restoreTravelPlaces,
	serializeTravelPlaces,
	upsertTravelPlace,
	travelPlaceBounds,
	MAX_TRAVEL_PLACES,
	travelPlaceDistrictIds,
	withTravelPlaceVisits,
	type TravelPlace,
} from '../src/features/nearby/model/travelPlaces.ts'
import {
	validBounds,
	parseTravelIndex,
	parseTravelGeometry,
	travelMapDrawings,
	visitCounts,
	type Region,
	type RegionFeature,
	type TravelRecord,
} from '../src/features/nearby/model/travel.ts'

const place: TravelPlace = {
	id: 'trip-1',
	name: '서울 시청',
	address: '서울 중구 세종대로 110',
	lat: 37.5663,
	lng: 126.9779,
	note: '광장 산책\n다음에 다시 방문',
}

test('주소·좌표·줄바꿈 메모와 순서를 왕복 보존하며 빈 기록도 복원한다', () => {
	const items = upsertTravelPlace([], place)
	assert.deepEqual(restoreTravelPlaces(serializeTravelPlaces(items)), {
		items,
		readOnly: false,
		warning: '',
	})
	assert.deepEqual(restoreTravelPlaces(serializeTravelPlaces([])).items, [])
	assert.deepEqual(restoreTravelPlaces(null), {
		items: [],
		readOnly: false,
		warning: '',
	})
	const stripped = upsertTravelPlace([], {
		...place,
		name: ' 서울  시청 ',
		note: ' <script>alert(1)</script>\n두 번째 줄 ',
		secret: 'ignored',
	} as TravelPlace)
	assert.equal(stripped[0].name, '서울 시청')
	assert.equal(stripped[0].note, '<script>alert(1)</script>\n두 번째 줄')
	assert.equal('secret' in stripped[0], false)
})

test('선택한 장소의 주소·메모만 수정하고 ID·기존 순서와 다른 기록을 보존한다', () => {
	const other = { ...place, id: 'trip-2', name: '다른 기록' }
	const items = [place, other]
	const next = upsertTravelPlace(items, {
		...place,
		address: '서울 중구 세종대로 119',
		lat: 37.568,
		note: '',
	})
	assert.deepEqual(
		next.map(item => item.id),
		['trip-1', 'trip-2'],
	)
	assert.equal(next[0].note, '')
	assert.equal(next[0].lat, 37.568)
	assert.equal(next[0].address, '서울 중구 세종대로 119')
	assert.strictEqual(next[1], other)
	assert.equal(items[0].note, place.note)
	assert.notStrictEqual(next, items)
})

test('최대 200개 제한과 주소·좌표·이름·메모 형식을 검증한다', () => {
	const items = Array.from({ length: MAX_TRAVEL_PLACES }, (_, i) => ({
		...place,
		id: `trip-${i}`,
	}))
	assert.throws(() => upsertTravelPlace(items, { ...place, id: 'new' }))
	assert.equal(upsertTravelPlace(items, { ...place, note: '수정' }).length, 200)
	for (const change of [
		{ address: '' },
		{ lat: NaN },
		{ lng: 181 },
		{ name: 'a'.repeat(81) },
		{ note: 'a'.repeat(1001) },
		{ note: '\u0000' },
		{ id: '../bad' },
	])
		assert.throws(() => upsertTravelPlace([], { ...place, ...change }))
	assert.throws(() => serializeTravelPlaces([place, place]))
	assert.throws(() =>
		serializeTravelPlaces([...items, { ...place, id: 'extra' }]),
	)
})

test('손상·미지원 저장 형식은 읽기 전용으로 보호하고 유효한 기존 기록을 표시한다', () => {
	for (const raw of [
		'{broken',
		'{"version":2,"items":[]}',
		'{"version":1,"items":null}',
		JSON.stringify({ version: 1, items: Array(201).fill(place) }),
	]) {
		const result = restoreTravelPlaces(raw)
		assert.equal(result.readOnly, true)
		assert.ok(result.warning)
	}
	const result = restoreTravelPlaces(
		JSON.stringify({
			version: 1,
			items: [place, { ...place, id: 'bad', note: null }, place],
		}),
	)
	assert.deepEqual(result.items, [place])
	assert.equal(result.readOnly, true)
	assert.ok(result.warning)
})

test('마커 위치 맞춤은 해당 좌표를 포함하며 지리적 좌표 한계를 넘지 않는다', () => {
	for (const item of [
		place,
		{ ...place, lat: 90, lng: 180 },
		{ ...place, lat: -90, lng: -180 },
	]) {
		const bounds = travelPlaceBounds(item)
		assert.equal(validBounds(bounds), true)
		assert.ok(bounds[0] <= item.lng && bounds[2] >= item.lng)
		assert.ok(bounds[1] <= item.lat && bounds[3] >= item.lat)
	}
})

test('마커는 경계 내부·섬을 판별하고 구멍·경계 밖·잘못된 좌표는 색칠하지 않는다', () => {
	const regions: Region[] = ['d1', 'd2', 'd3'].map(id => ({
		id,
		name: id,
		parentId: 'p',
		level: 'district',
		bounds: [0, 0, 10, 10],
	}))
	const index = { byId: new Map(regions.map(region => [region.id, region])) }
	const box = (left: number, bottom: number, right: number, top: number) => [
		[left, bottom],
		[right, bottom],
		[right, top],
		[left, top],
		[left, bottom],
	]
	const features: RegionFeature[] = [
		{
			type: 'Feature',
			properties: { id: 'd1' },
			geometry: {
				type: 'Polygon',
				coordinates: [box(0, 0, 4, 4), box(1, 1, 2, 2)],
			},
		},
		{
			type: 'Feature',
			properties: { id: 'd2' },
			geometry: {
				type: 'MultiPolygon',
				coordinates: [[box(4, 0, 6, 4)], [box(8, 8, 9, 9)]],
			},
		},
		{
			type: 'Feature',
			properties: { id: 'd3' },
			geometry: {
				type: 'Polygon',
				coordinates: [
					[
						[0, 6],
						[4, 6],
						[0, 10],
						[0, 6],
					],
				],
			},
		},
	]
	const match = (lng: number, lat: number) =>
		travelPlaceDistrictIds(index, features, [{ lng, lat }])
	assert.deepEqual(match(0.5, 0.5), ['d1'])
	assert.deepEqual(match(1.5, 1.5), [])
	assert.deepEqual(match(8.5, 8.5), ['d2'])
	assert.deepEqual(match(3, 9), []) // Inside the bounding box, outside the triangle.
	assert.deepEqual(match(12, 12), [])
	assert.deepEqual(match(NaN, 1), [])
	assert.deepEqual(match(1, Infinity), [])
	assert.deepEqual(match(4, 2), ['d1'])
	assert.deepEqual(
		travelPlaceDistrictIds(index, [...features].reverse(), [
			{ lng: 4, lat: 2 },
		]),
		['d1'],
	)
	assert.deepEqual(
		travelPlaceDistrictIds(index, features, [
			{ lng: 0.5, lat: 0.5 },
			{ lng: 0.6, lat: 0.6 },
		]),
		['d1'],
	)
})

test('실제 시청·속초 마커가 있는 시군구만 지정색으로 표시하고 직접 방문 기록은 보존한다', () => {
	const index = parseTravelIndex(
		JSON.parse(
			readFileSync(
				new URL('../public/travel/index.json', import.meta.url),
				'utf8',
			),
		),
	)
	const readGeometry = (id: string | null) =>
		parseTravelGeometry(
			JSON.parse(
				readFileSync(
					new URL(
						`../public/travel/geometry/${id || 'korea'}.json`,
						import.meta.url,
					),
					'utf8',
				),
			),
			index.children.get(id)!,
		)
	const country = readGeometry(null)
	const features = [...readGeometry('11'), ...readGeometry('32')]
	const markers = [
		place,
		{ ...place, id: 'sokcho', lng: 128.5918, lat: 38.207 },
	]
	const ids = travelPlaceDistrictIds(index, features, markers)
	assert.deepEqual(new Set(ids), new Set(['11020', '32060']))
	const record: TravelRecord = {
		version: 2,
		boundaryVersion: index.boundaryVersion,
		visitedDistrictIds: ['11110'],
		regionColors: { '32060': 'red' },
	}
	const effective = withTravelPlaceVisits(record, ids)
	assert.deepEqual(record.visitedDistrictIds, ['11110'])
	assert.strictEqual(effective.regionColors, record.regionColors)
	assert.equal(visitCounts(index, effective.visitedDistrictIds).get('11'), 2)
	const drawings = travelMapDrawings(index, effective, {
		country,
		overview: features,
		active: [],
		parentId: null,
		selectedId: null,
		transitioning: false,
		loading: false,
	})
	assert.equal(drawings.find(d => d.region.id === '11020')?.state, 'all')
	assert.equal(drawings.find(d => d.region.id === '11020')?.color, '11')
	assert.equal(drawings.find(d => d.region.id === '32060')?.color, 'red')
	assert.equal(drawings.find(d => d.region.id === '11010')?.state, 'none')
	assert.deepEqual(withTravelPlaceVisits(record, []), record)
	assert.deepEqual(
		withTravelPlaceVisits(
			record,
			travelPlaceDistrictIds(index, features, [markers[1]]),
		).visitedDistrictIds,
		['11110', '32060'],
	)
	assert.deepEqual(travelPlaceDistrictIds(index, [], markers), [])
	assert.deepEqual(travelPlaceDistrictIds(index, features, markers), ids)
})
