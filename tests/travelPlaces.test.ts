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
	travelPlaceDistrictMap,
	filterTravelPlaces,
	travelPlacesBounds,
	EMPTY_TRAVEL_PLACE_FILTERS,
	UNMATCHED_TRAVEL_REGION,
	withTravelPlaceVisits,
	upsertTravelVisit,
	removeTravelVisit,
	travelTimelineEntries,
	latestTravelVisit,
	isTravelDate,
	todayTravelDate,
	formatTravelVisitDate,
	MAX_TRAVEL_VISITS,
	upsertTravelPlaceWithVisit,
	sortedTravelVisits,
	restoreTravelTimelinePreference,
	serializeTravelTimelinePreference,
	type TravelPlace,
} from '../src/features/nearby/model/travelPlaces.ts'
import {
	validBounds,
	parseTravelIndex,
	parseTravelGeometry,
	travelMapDrawings,
	toggleTravelMapVisit,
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

test('장소 추가의 마지막 체크와 해제를 구분해 복원하고 없는 설정·손상·미지원 형식은 해제로 시작한다', () => {
	for (const value of [true, false]) {
		assert.equal(
			restoreTravelTimelinePreference(serializeTravelTimelinePreference(value)),
			value,
		)
	}
	for (const raw of [
		null,
		'{broken',
		'{}',
		'true',
		'[]',
		'{"version":2,"inTimeline":true}',
		'{"version":1,"inTimeline":"true"}',
		'{"version":1,"inTimeline":1}',
	]) {
		assert.equal(restoreTravelTimelinePreference(raw), false)
	}
})

test('장소와 첫 방문을 함께 저장하고 체크 해제한 날짜도 상세·요약에 남기되 타임라인에서 제외한다', () => {
	const visit = { id: 'v1', date: '2026-12-01', note: '' }
	const checked = upsertTravelPlaceWithVisit(
		[],
		place,
		{ ...visit, inTimeline: true },
		'2026-12-03',
	)
	const unchecked = upsertTravelPlaceWithVisit(
		[],
		place,
		{ ...visit, inTimeline: false },
		'2026-12-03',
	)
	assert.equal(travelTimelineEntries(checked).length, 1)
	assert.deepEqual(travelTimelineEntries(unchecked), [])
	assert.equal(latestTravelVisit(unchecked[0])?.date, visit.date)
	assert.equal(sortedTravelVisits(unchecked[0]).length, 1)
	assert.deepEqual(travelPlaceBounds(unchecked[0]), travelPlaceBounds(place))
	assert.equal(unchecked[0].note, place.note)
	assert.deepEqual(
		restoreTravelPlaces(serializeTravelPlaces(unchecked)).items,
		unchecked,
	)
	assert.deepEqual(upsertTravelPlaceWithVisit([], place), [place])
	assert.equal(
		upsertTravelPlaceWithVisit(
			checked,
			place,
			{ ...visit, inTimeline: false },
			'2026-12-03',
		)[0].visits?.length,
		1,
	)
})

test('장소 추가의 방문 검증이 실패하면 원본 장소·방문을 부분 저장하거나 수정하지 않는다', () => {
	const items = [place]
	const before = serializeTravelPlaces(items)
	for (const date of ['', '2026-02-29', '2026-12-04']) {
		assert.throws(() =>
			upsertTravelPlaceWithVisit(
				items,
				{ ...place, id: 'new-place' },
				{ id: 'v1', date, note: '', inTimeline: true },
				'2026-12-03',
			),
		)
		assert.equal(serializeTravelPlaces(items), before)
	}
})

test('타임라인 표시를 바꾸거나 주소를 수정해도 날짜·방문 ID·메모·다른 방문을 보존한다', () => {
	const legacy = { id: 'legacy', date: '2026-01-01', note: '이전 기록' }
	const hidden = {
		id: 'hidden',
		date: '2026-12-01',
		note: '숨긴 메모',
		inTimeline: false,
	}
	const items = [{ ...place, visits: [legacy, hidden] }]
	assert.deepEqual(
		travelTimelineEntries(items).map(e => e.visit.id),
		['legacy'],
	)
	assert.equal(latestTravelVisit(items[0])?.id, 'hidden')
	assert.deepEqual(travelTimelineEntries(items, '숨긴 메모'), [])
	const noteEdited = upsertTravelVisit(
		items,
		place.id,
		{ id: hidden.id, date: hidden.date, note: '수정한 메모' },
		'2026-12-03',
	)
	assert.equal(noteEdited[0].visits?.[1].inTimeline, false)
	const included = upsertTravelVisit(
		items,
		place.id,
		{ ...hidden, inTimeline: true },
		'2026-12-03',
	)
	assert.deepEqual(
		travelTimelineEntries(included).map(e => e.visit.id),
		['hidden', 'legacy'],
	)
	assert.deepEqual(included[0].visits?.[0], legacy)
	assert.equal(included[0].visits?.[1].date, hidden.date)
	assert.equal(included[0].visits?.[1].note, hidden.note)
	const moved = upsertTravelPlace(items, {
		...place,
		address: '서울 중구 세종대로 119',
		lat: 37.568,
	})
	assert.deepEqual(moved[0].visits, items[0].visits)
	assert.equal(
		restoreTravelPlaces(serializeTravelPlaces(moved)).readOnly,
		false,
	)
	assert.equal(
		'inTimeline' in
			restoreTravelPlaces(serializeTravelPlaces(moved)).items[0].visits![0],
		false,
	)
})

test('잘못된 타임라인 표시 형식은 장소 원본을 읽기 전용으로 보존한다', () => {
	for (const inTimeline of ['false', 0, null, {}]) {
		const value = {
			...place,
			visits: [{ id: 'v1', date: '2026-12-01', note: '', inTimeline }],
		}
		const result = restoreTravelPlaces(
			JSON.stringify({ version: 1, items: [value] }),
		)
		assert.equal(result.readOnly, true)
		assert.deepEqual(result.items, [place])
		assert.throws(() =>
			serializeTravelPlaces([value as unknown as TravelPlace]),
		)
	}
})

test('방문 날짜는 실제 달력 날짜만 허용하고 브라우저의 오늘 날짜를 사용한다', () => {
	for (const date of ['2024-02-29', '2000-02-29', '2026-12-03', '0001-01-01'])
		assert.equal(isTravelDate(date), true)
	for (const date of [
		'',
		'2026-02-29',
		'1900-02-29',
		'2026-04-31',
		'2026-13-01',
		'2026-00-01',
		'2026-12-00',
		'2026-1-01',
		'0000-01-01',
		'2026-12-03T00:00:00Z',
	])
		assert.equal(isTravelDate(date), false)
	assert.equal(todayTravelDate(new Date(2026, 0, 2, 0, 5)), '2026-01-02')
	assert.equal(todayTravelDate(new Date(2026, 11, 31, 23, 59)), '2026-12-31')
	assert.match(formatTravelVisitDate('2026-12-03'), /2026년 12월 3일/)
})

test('날짜 없는 기존 장소는 그대로 복원하고 여러 방문 날짜·메모는 장소와 함께 왕복 보존한다', () => {
	const old = restoreTravelPlaces(serializeTravelPlaces([place])).items
	assert.equal('visits' in old[0], false)
	assert.deepEqual(travelTimelineEntries(old), [])
	let items = upsertTravelVisit(
		old,
		place.id,
		{ id: 'v1', date: '2026-01-03', note: ' 첫 방문\n산책 ' },
		'2026-12-03',
	)
	items = upsertTravelVisit(
		items,
		place.id,
		{ id: 'v2', date: '2026-12-03', note: '' },
		'2026-12-03',
	)
	assert.equal(items[0].note, place.note)
	assert.deepEqual(
		items[0].visits?.map(v => v.note),
		['첫 방문\n산책', ''],
	)
	assert.equal(old[0].visits, undefined)
	assert.deepEqual(restoreTravelPlaces(serializeTravelPlaces(items)), {
		items,
		readOnly: false,
		warning: '',
	})
	assert.equal(latestTravelVisit(items[0])?.id, 'v2')
	assert.equal(latestTravelVisit(place), undefined)
})

test('방문 날짜·메모 수정과 주소 변경은 다른 방문과 ID·장소 순서를 보존한다', () => {
	const other = { ...place, id: 'other' }
	let items = upsertTravelVisit(
		[place, other],
		place.id,
		{ id: 'v1', date: '2026-01-01', note: '기존' },
		'2026-12-03',
	)
	items = upsertTravelVisit(
		items,
		place.id,
		{ id: 'v2', date: '2026-02-01', note: '유지' },
		'2026-12-03',
	)
	const before = items
	items = upsertTravelVisit(
		items,
		place.id,
		{ id: 'v1', date: '2026-03-01', note: '' },
		'2026-12-03',
	)
	assert.equal(items[0].visits?.length, 2)
	assert.equal(items[0].visits?.[0].note, '')
	assert.deepEqual(items[0].visits?.[1], before[0].visits?.[1])
	assert.strictEqual(items[1], other)
	const edited = upsertTravelPlace(items, {
		...place,
		name: '변경',
		address: '서울 중구 세종대로 119',
		lat: 37.568,
	})
	assert.deepEqual(edited[0].visits, items[0].visits)
	assert.deepEqual(
		edited.map(p => p.id),
		[place.id, 'other'],
	)
	assert.equal(edited[0].lat, 37.568)
})

test('방문 기록만 지우면 장소·메모·마커 좌표를 유지하고 마지막 날짜 영역은 사라진다', () => {
	const items = upsertTravelVisit(
		[place],
		place.id,
		{ id: 'v1', date: '2026-01-01', note: '메모' },
		'2026-12-03',
	)
	const next = removeTravelVisit(items, place.id, 'v1')
	assert.equal(next.length, 1)
	assert.equal(next[0].note, place.note)
	assert.deepEqual(travelPlaceBounds(next[0]), travelPlaceBounds(place))
	assert.deepEqual(travelTimelineEntries(next), [])
	assert.equal(latestTravelVisit(next[0]), undefined)
	assert.equal(items[0].visits?.length, 1)
})

test('미래·잘못된 날짜와 방문 메모·ID·중복·개수 제한을 검증하고 없는 장소에 저장하지 않는다', () => {
	const valid = { id: 'v1', date: '2026-12-03', note: '' }
	for (const change of [
		{ date: '' },
		{ date: '2026-02-29' },
		{ date: '2026-12-04' },
		{ note: 'x'.repeat(1001) },
		{ note: '\u0000' },
		{ id: '../bad' },
	]) {
		assert.throws(() =>
			upsertTravelVisit(
				[place],
				place.id,
				{ ...valid, ...change },
				'2026-12-03',
			),
		)
	}
	assert.throws(() => upsertTravelVisit([], place.id, valid, '2026-12-03'))
	assert.throws(() => removeTravelVisit([], place.id, 'v1'))
	assert.throws(() =>
		serializeTravelPlaces([{ ...place, visits: [valid, valid] }]),
	)
	const visits = Array.from({ length: MAX_TRAVEL_VISITS }, (_, i) => ({
		...valid,
		id: `v-${i}`,
	}))
	assert.throws(() =>
		upsertTravelVisit([{ ...place, visits }], place.id, valid, '2026-12-03'),
	)
	assert.equal(
		upsertTravelVisit(
			[{ ...place, visits }],
			place.id,
			{ ...valid, id: 'v-0', note: '수정' },
			'2026-12-03',
		)[0].visits?.length,
		MAX_TRAVEL_VISITS,
	)
})

test('손상된 방문은 원본을 덮어쓰지 않는 읽기 전용으로 보호하고 장소 주소는 표시한다', () => {
	for (const visits of [
		null,
		{},
		[{ id: 'v1', date: 'bad', note: '' }],
		Array(101).fill({ id: 'v1', date: '2026-12-03', note: '' }),
	]) {
		const raw = JSON.stringify({ version: 1, items: [{ ...place, visits }] })
		const result = restoreTravelPlaces(raw)
		assert.equal(result.readOnly, true)
		assert.deepEqual(result.items, [place])
		assert.ok(result.warning)
	}
	// A clock/timezone change must not invalidate already saved calendar dates.
	const future = {
		...place,
		visits: [{ id: 'v1', date: '2099-01-01', note: '' }],
	}
	assert.equal(
		restoreTravelPlaces(serializeTravelPlaces([future])).readOnly,
		false,
	)
})

test('타임라인은 날짜 최신순으로 정렬하고 검색은 각 방문의 메모에만 적용한다', () => {
	const dated: TravelPlace = {
		...place,
		visits: [
			{ id: 'v1', date: '2026-01-01', note: '첫 방문 야경' },
			{ id: 'v2', date: '2026-12-03', note: '재방문 커피' },
			{ id: 'v3', date: '2026-12-03', note: '' },
		],
	}
	const second: TravelPlace = {
		...place,
		id: 'p2',
		name: '속초',
		note: '',
		visits: [{ id: 'v4', date: '2026-03-01', note: '바다' }],
	}
	const entries = travelTimelineEntries([
		dated,
		{ ...place, id: 'undated' },
		second,
	])
	assert.deepEqual(
		entries.map(e => e.visit.id),
		['v2', 'v3', 'v4', 'v1'],
	)
	assert.deepEqual(
		travelTimelineEntries([dated], '시청 야경').map(e => e.visit.id),
		['v1'],
	)
	assert.deepEqual(travelTimelineEntries([dated], '첫 커피'), [])
	assert.equal(travelTimelineEntries([dated], '서울').length, 3)
	assert.equal(travelTimelineEntries([dated], '.*').length, 0)
	assert.equal(
		filterTravelPlaces([dated], { byId: new Map() }, new Map(), {
			...EMPTY_TRAVEL_PLACE_FILTERS,
			query: '커피',
		}).length,
		1,
	)
	assert.equal(dated.visits?.[0].id, 'v1')
})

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

test('저장 장소의 이름·주소·메모를 정규화해 검색하고 지역 조건과 함께 순서를 유지한다', () => {
	const items = [
		place,
		{
			...place,
			id: 'trip-2',
			name: 'ＣＡＦＥ 숲',
			address: '강원 속초시 중앙로 1',
			note: '커피\n바다 산책',
		},
		{
			...place,
			id: 'trip-3',
			name: '미확인 장소',
			address: '해안',
			note: '[바다]',
		},
	]
	const index = {
		byId: new Map<string, Region>([
			[
				'11020',
				{
					id: '11020',
					parentId: '11',
					level: 'district',
					name: '중구',
					bounds: [126, 37, 128, 39],
				},
			],
			[
				'32060',
				{
					id: '32060',
					parentId: '32',
					level: 'district',
					name: '속초시',
					bounds: [128, 38, 130, 39],
				},
			],
		]),
	}
	const districts = new Map([
		['trip-1', '11020'],
		['trip-2', '32060'],
	])
	const search = (query: string, provinceId = '', districtId = '') =>
		filterTravelPlaces(items, index, districts, {
			query,
			provinceId,
			districtId,
		}).map(item => item.id)
	assert.deepEqual(search('시청'), ['trip-1'])
	assert.deepEqual(search('세종대로'), ['trip-1'])
	assert.deepEqual(search('다음에'), ['trip-1'])
	assert.deepEqual(search(' cafe  산책 '), ['trip-2'])
	assert.deepEqual(search('서울'), ['trip-1'])
	assert.deepEqual(search('바다', '32', '32060'), ['trip-2'])
	assert.deepEqual(search('바다', '11'), [])
	assert.deepEqual(search('[바다]'), ['trip-3'])
	assert.deepEqual(search('.*'), [])
	assert.deepEqual(search('', 'invalid'), [])
	assert.deepEqual(search('', '32', '11020'), [])
	assert.deepEqual(search('', UNMATCHED_TRAVEL_REGION), ['trip-3'])
	assert.deepEqual(search(''), ['trip-1', 'trip-2', 'trip-3'])
	assert.deepEqual(
		filterTravelPlaces(items, index, districts, EMPTY_TRAVEL_PLACE_FILTERS),
		items,
	)
	assert.strictEqual(
		filterTravelPlaces(items, index, districts, {
			...EMPTY_TRAVEL_PLACE_FILTERS,
			query: '시청',
		})[0],
		place,
	)
	assert.equal(items.length, 3)
	assert.equal(travelPlacesBounds([]), null)
	assert.deepEqual(travelPlacesBounds([place]), travelPlaceBounds(place))
	const bounds = travelPlacesBounds(items)!
	assert.ok(
		items.every(
			item =>
				bounds[0] <= item.lng &&
				item.lng <= bounds[2] &&
				bounds[1] <= item.lat &&
				item.lat <= bounds[3],
		),
	)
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
	const districts = travelPlaceDistrictMap(index, features, markers)
	assert.deepEqual(
		[...districts],
		[
			['trip-1', '11020'],
			['sokcho', '32060'],
		],
	)
	assert.deepEqual([...travelPlaceDistrictMap(index, [], markers)], [])
	assert.deepEqual(
		filterTravelPlaces(markers, index, districts, {
			...EMPTY_TRAVEL_PLACE_FILTERS,
			provinceId: '32',
		}).map(item => item.id),
		['sokcho'],
	)
	assert.equal(
		travelPlaceDistrictMap(index, features, [
			...markers,
			{ ...place, id: 'same-location' },
		]).get('same-location'),
		'11020',
	)
	const record: TravelRecord = {
		version: 2,
		boundaryVersion: index.boundaryVersion,
		visitedDistrictIds: ['11110'],
		regionColors: { '32060': 'red' },
	}
	const effective = withTravelPlaceVisits(record, ids)
	const visited = toggleTravelMapVisit(record, index, '32060')
	const unvisited = toggleTravelMapVisit(visited, index, '32060')
	assert.deepEqual(unvisited.visitedDistrictIds, ['11110'])
	assert.ok(
		withTravelPlaceVisits(unvisited, ids).visitedDistrictIds.includes('32060'),
	)
	assert.deepEqual(withTravelPlaceVisits(unvisited, []).visitedDistrictIds, [
		'11110',
	])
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
