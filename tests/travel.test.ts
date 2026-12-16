import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
	parseTravelIndex,
	parseTravelGeometry,
	restoreTravelRecord,
	districtVisitDate,
	districtVisitHistory,
	changeDistrictVisitDate,
	MAX_DISTRICT_VISIT_DATES,
	setTravelDistrictVisitDate,
	toggleTravelVisit,
	toggleTravelMapVisit,
	visitCounts,
	visitState,
	regionBounds,
	loadTravelGeometry,
	loadTravelOverview,
	travelMapDrawings,
	canSelectTravelRegion,
	travelZoomRange,
	travelPinchZoom,
	travelPinchShouldGoUp,
	KOREA_PAN_BOUNDS,
	KOREA_OVERVIEW_BOUNDS,
	TRAVEL_PROVINCE_COLORS,
	travelColor,
	travelRegionDefaultColor,
	travelRegionColor,
	setTravelRegionColor,
} from '../src/features/nearby/model/travel.ts'

test('자동 맞춤 배율을 기준으로 수동 줌 범위를 제한하고 전체 한계를 넘지 않는다', () => {
	assert.deepEqual(travelZoomRange(7.25), { minZoom: 6.25, maxZoom: 9.25 })
	const overview = travelZoomRange(7.25, true)
	assert.deepEqual(overview, { minZoom: 7.25, maxZoom: 9.25 })
	assert.equal(travelPinchZoom(8.25, 10000, overview), 7.25)
	assert.ok(travelPinchZoom(overview.minZoom, -1, overview) > overview.minZoom)
	assert.deepEqual(travelZoomRange(4, true), { minZoom: 4, maxZoom: 6 })
	assert.deepEqual(travelZoomRange(19, true), { minZoom: 19, maxZoom: 19 })
	assert.deepEqual(travelZoomRange(4), { minZoom: 4, maxZoom: 6 })
	assert.deepEqual(travelZoomRange(18.5), { minZoom: 17.5, maxZoom: 19 })
	assert.deepEqual(travelZoomRange(19), { minZoom: 18, maxZoom: 19 })
})

test('트랙패드 미세 핀치를 연속 배율로 반영하고 한계에서 반대 방향으로 즉시 움직인다', () => {
	const range = travelZoomRange(8)
	const small = travelPinchZoom(8, -1, range)
	assert.ok(small > 8 && small < 8.25)
	assert.ok(Math.abs(travelPinchZoom(small, 1, range) - 8) < 0.000001)
	assert.equal(travelPinchZoom(8, -100 * Math.LN2, range), 9)
	assert.equal(travelPinchZoom(8, -10000, range), range.maxZoom)
	assert.equal(travelPinchZoom(8, 10000, range), range.minZoom)
	assert.ok(travelPinchZoom(range.maxZoom, 1, range) < range.maxZoom)
	assert.ok(travelPinchZoom(range.minZoom, -1, range) > range.minZoom)
})

test('핀치 확대와 작은 축소는 선택한 지역이나 탐색 단계를 바꾸지 않는다', () => {
	for (const delta of [0.01, 0.6, 3, -0.01, -0.59, NaN]) {
		assert.equal(travelPinchShouldGoUp(delta, null, null), false)
		assert.equal(travelPinchShouldGoUp(delta, '32', null), false)
		assert.equal(travelPinchShouldGoUp(delta, '32', '32060'), false)
	}
})

test('핀치 축소는 최소 줌에 막혀도 한 단계만 상위로 이동하고 전국에서는 멈춘다', () => {
	assert.equal(travelPinchShouldGoUp(-0.6, '32', '32060'), true)
	assert.equal(travelPinchShouldGoUp(-0.7, '32', null), true)
	assert.equal(travelPinchShouldGoUp(-0.7, null, null), false)
	assert.equal(travelPinchShouldGoUp(-3, '32', '32060'), true)
	assert.equal(travelPinchShouldGoUp(-Infinity, '32', null), false)
	assert.equal(travelPinchZoom(7, 100, { minZoom: 7, maxZoom: 10 }), 7)
})

test('전국·다른 시도에서도 시군구를 직접 선택하고 읍면동은 선택하지 않는다', () => {
	const index = parseTravelIndex(
		JSON.parse(
			readFileSync(
				new URL('../public/travel/index.json', import.meta.url),
				'utf8',
			),
		),
	)
	assert.equal(canSelectTravelRegion(index.byId.get('31'), '32'), true)
	assert.equal(canSelectTravelRegion(index.byId.get('32'), '31'), true)
	assert.equal(canSelectTravelRegion(index.byId.get('32'), '32'), false)
	assert.equal(canSelectTravelRegion(index.byId.get('31'), null), true)
	assert.equal(canSelectTravelRegion(index.byId.get('32060'), '32'), true)
	assert.equal(canSelectTravelRegion(index.byId.get('32060'), '31'), true)
	assert.equal(canSelectTravelRegion(index.byId.get('32060'), null), true)
	assert.equal(
		canSelectTravelRegion(index.children.get('32060')?.[0], '32060'),
		false,
	)
	assert.equal(canSelectTravelRegion(undefined, '32'), false)
})

test('공식 2025년 2분기 실제 자산의 계층·모든 경계 파일과 런타임 형식이 일치한다', () => {
	const index = parseTravelIndex(
		JSON.parse(
			readFileSync(
				new URL('../public/travel/index.json', import.meta.url),
				'utf8',
			),
		),
	)
	assert.equal(index.boundaryVersion, 'sgis-2025q2-v1')
	assert.equal(index.source.date, '2025-06-30')
	assert.equal(index.nodes.filter(n => n.level === 'province').length, 17)
	assert.equal(index.nodes.filter(n => n.level === 'district').length, 252)
	assert.equal(index.nodes.filter(n => n.level === 'town').length, 3559)
	for (const bounds of [
		KOREA_OVERVIEW_BOUNDS,
		...index.nodes.map(n => n.bounds),
	]) {
		assert.ok(bounds[0] >= KOREA_PAN_BOUNDS[0])
		assert.ok(bounds[1] >= KOREA_PAN_BOUNDS[1])
		assert.ok(bounds[2] <= KOREA_PAN_BOUNDS[2])
		assert.ok(bounds[3] <= KOREA_PAN_BOUNDS[3])
	}
	for (const [parent, children] of index.children) {
		const raw = JSON.parse(
			readFileSync(
				new URL(
					`../public/travel/geometry/${parent || 'korea'}.json`,
					import.meta.url,
				),
				'utf8',
			),
		)
		assert.equal(parseTravelGeometry(raw, children).length, children.length)
	}
	assert.equal(index.children.get('29')?.length, 1)
	assert.equal(index.children.get('39')?.length, 2)
	assert.equal(index.totals.get('11'), 25)
	assert.equal(index.totals.get('32'), 18)
})
const fixture = {
	version: 1,
	boundaryVersion: 'test-2025',
	source: { name: 'test', url: '', date: '2025', license: 'test' },
	nodes: [
		{
			id: 'p',
			name: '도',
			parentId: null,
			level: 'province',
			bounds: [126, 35, 129, 38],
		},
		{
			id: 'd1',
			name: '시1',
			parentId: 'p',
			level: 'district',
			bounds: [126, 35, 127, 36],
		},
		{
			id: 'd2',
			name: '시2',
			parentId: 'p',
			level: 'district',
			bounds: [128, 37, 129, 38],
		},
		{
			id: 't1',
			name: '같은동',
			parentId: 'd1',
			level: 'town',
			bounds: [126, 35, 126.5, 35.5],
		},
		{
			id: 't2',
			name: '다른면',
			parentId: 'd1',
			level: 'town',
			bounds: [126.5, 35.5, 127, 36],
		},
		{
			id: 't3',
			name: '같은동',
			parentId: 'd2',
			level: 'town',
			bounds: [128, 37, 129, 38],
		},
	],
}
test('17개 시도는 서로 다른 파스텔 기본색이고 모든 시군구가 소속 시도 색상을 따른다', () => {
	const index = officialIndex()
	const record = restoreTravelRecord(null, index).record
	assert.equal(TRAVEL_PROVINCE_COLORS.length, 17)
	assert.equal(
		new Set(TRAVEL_PROVINCE_COLORS.map(color => color.fill)).size,
		17,
	)
	for (const province of index.children.get(null)!) {
		assert.equal(travelRegionColor(record, index, province.id), province.id)
		assert.ok(TRAVEL_PROVINCE_COLORS.some(color => color.id === province.id))
		const rgb = travelColor(travelRegionColor(record, index, province.id))
			.fill.match(/[a-f0-9]{2}/gi)!
			.map(v => parseInt(v, 16))
		assert.ok(Math.min(...rgb) >= 150)
		for (const district of index.children.get(province.id)!)
			assert.equal(travelRegionColor(record, index, district.id), province.id)
	}
	let next = toggleTravelVisit(record, index, '32060')
	next = toggleTravelVisit(next, index, '11110')
	assert.equal(travelRegionColor(next, index, '32'), '32')
	assert.equal(travelRegionColor(next, index, '11'), '11')
	assert.equal(travelRegionColor(next, index, '32060'), '32')
})

test('사용자 지정은 빨강만 허용하고 기본색 복귀·방문 기록·저장을 독립적으로 유지한다', () => {
	const index = officialIndex()
	const original = toggleTravelVisit(
		restoreTravelRecord(null, index).record,
		index,
		'32060',
	)
	let next = setTravelRegionColor(original, index, '32', 'red')
	assert.equal(travelRegionColor(next, index, '32060'), 'red')
	assert.equal(travelRegionColor(next, index, '32010'), 'red')
	assert.equal(travelRegionDefaultColor(next, index, '32'), '32')
	next = setTravelRegionColor(next, index, '32060', 'red')
	next = setTravelRegionColor(next, index, '32', null)
	assert.equal(travelRegionColor(next, index, '32060'), 'red')
	assert.equal(travelRegionDefaultColor(next, index, '32060'), '32')
	assert.equal(travelRegionColor(next, index, '32010'), '32')
	assert.deepEqual(
		restoreTravelRecord(JSON.stringify(next), index).record,
		next,
	)
	next = toggleTravelVisit(next, index, '32060')
	assert.equal(travelRegionColor(next, index, '32060'), 'red')
	next = setTravelRegionColor(next, index, '32060', null)
	assert.equal(travelRegionColor(next, index, '32060'), '32')
	assert.equal(next.regionColors, undefined)
	assert.equal(original.regionColors, undefined)
	assert.deepEqual(original.visitedDistrictIds, ['32060'])
	assert.deepEqual(next.visitedDistrictIds, [])
	for (const color of ['blue', 'green', '32', 'invalid'])
		assert.throws(() =>
			setTravelRegionColor(original, index, '32060', color as 'red'),
		)
})

test('지도 방문 버튼은 기본색으로 저장하고 다시 누르면 선택한 시군구만 방문 해제한다', () => {
	const index = officialIndex()
	const original = {
		...restoreTravelRecord(null, index).record,
		visitedDistrictIds: ['11110', 'unknown'],
		regionColors: { '32060': 'red' as const, '11110': 'red' as const },
	}
	const next = toggleTravelMapVisit(original, index, '32060')
	assert.deepEqual(next.visitedDistrictIds, ['11110', 'unknown', '32060'])
	assert.deepEqual(next.regionColors, { '11110': 'red' })
	assert.equal(travelRegionColor(next, index, '32060'), '32')
	assert.equal(visitCounts(index, next.visitedDistrictIds).get('32'), 1)
	const removed = toggleTravelMapVisit(next, index, '32060')
	assert.deepEqual(removed.visitedDistrictIds, original.visitedDistrictIds)
	assert.deepEqual(removed.regionColors, { '11110': 'red' })
	assert.equal(
		visitCounts(index, removed.visitedDistrictIds).get('32'),
		undefined,
	)
	assert.deepEqual(
		restoreTravelRecord(JSON.stringify(removed), index).record,
		removed,
	)
	assert.deepEqual(
		restoreTravelRecord(JSON.stringify(next), index).record,
		next,
	)
	assert.deepEqual(original.visitedDistrictIds, ['11110', 'unknown'])
	assert.equal(original.regionColors['32060'], 'red')
})

test('지도 방문은 시도 색상 설정과 다른 기록을 유지하며 시도 전체·알 수 없는 지역·다른 경계 기준은 거절한다', () => {
	const index = officialIndex()
	const original = setTravelRegionColor(
		restoreTravelRecord(null, index).record,
		index,
		'32',
		'red',
	)
	const next = toggleTravelMapVisit(original, index, '32060')
	assert.deepEqual(next.visitedDistrictIds, ['32060'])
	assert.deepEqual(next.regionColors, { '32': 'red' })
	assert.equal(travelRegionColor(next, index, '32060'), 'red')
	const highlighted = setTravelRegionColor(next, index, '32060', 'red')
	const removed = toggleTravelMapVisit(highlighted, index, '32060')
	assert.deepEqual(removed.visitedDistrictIds, [])
	assert.deepEqual(removed.regionColors, highlighted.regionColors)
	for (const id of ['32', 'missing'])
		assert.throws(() => toggleTravelMapVisit(next, index, id))
	assert.throws(() =>
		toggleTravelMapVisit({ ...next, boundaryVersion: 'old' }, index, '32060'),
	)
})

test('지도와 체크박스는 새 방문 날짜만 기록하고 해제·재방문 시 해당 날짜만 바꾼다', () => {
	const index = officialIndex()
	const legacy = {
		...restoreTravelRecord(null, index).record,
		visitedDistrictIds: ['11110'],
	}
	const restored = restoreTravelRecord(JSON.stringify(legacy), index).record
	assert.deepEqual(restored, legacy)
	const first = toggleTravelMapVisit(restored, index, '32060', '2024-02-29')
	const both = toggleTravelVisit(first, index, '32030', '2025-12-31')
	const highlighted = setTravelRegionColor(both, index, '32060', 'red')
	const saved = restoreTravelRecord(JSON.stringify(highlighted), index)
	assert.deepEqual(saved.record.visitedDistrictDates, {
		'32060': '2024-02-29',
		'32030': '2025-12-31',
	})
	const unmarked = toggleTravelVisit(saved.record, index, '32060')
	assert.deepEqual(unmarked.visitedDistrictDates, { '32030': '2025-12-31' })
	const again = toggleTravelMapVisit(unmarked, index, '32060', '2026-01-01')
	assert.equal(again.visitedDistrictDates?.['32060'], '2026-01-01')
	assert.equal(first.visitedDistrictDates?.['32060'], '2024-02-29')
	assert.deepEqual(toggleTravelMapVisit(first, index, '32060'), legacy)
	assert.throws(() => toggleTravelVisit(legacy, index, '32060', '2025-02-29'))
})

test('선택한 날짜로 새 방문을 기록하고 기존 방문 날짜를 바꿔도 색상과 다른 지역은 유지한다', () => {
	const index = parseTravelIndex(fixture)
	const today = '2026-01-01'
	const initial = {
		...restoreTravelRecord(null, index).record,
		visitedDistrictIds: ['d2', 'unknown'],
		visitedDistrictDates: { d2: '2025-03-04' },
		unmappedTownIds: ['old-town'],
		regionColors: { d1: 'red' as const },
	}
	const original = structuredClone(initial)
	assert.equal(districtVisitDate(initial, 'd1'), undefined)
	const added = setTravelDistrictVisitDate(
		initial,
		index,
		'd1',
		'2024-02-29',
		today,
	)
	const edited = setTravelDistrictVisitDate(added, index, 'd1', today, today)
	assert.equal(districtVisitDate(added, 'd1'), '2024-02-29')
	assert.deepEqual(edited, {
		...original,
		visitedDistrictIds: ['d2', 'unknown', 'd1'],
		visitedDistrictDates: { d2: '2025-03-04', d1: today },
	})
	assert.equal(
		setTravelDistrictVisitDate(edited, index, 'd1', today, today),
		edited,
	)
	assert.deepEqual(
		restoreTravelRecord(JSON.stringify(edited), index).record,
		edited,
	)
	assert.deepEqual(initial, original)
})

test('날짜가 없는 기존 방문에 날짜를 추가해도 방문 수와 미확인 읍면동은 유지한다', () => {
	const index = parseTravelIndex(fixture)
	const legacy = JSON.stringify({
		version: 1,
		boundaryVersion: index.boundaryVersion,
		visitedTownIds: ['t1', 't3', 'old-town'],
	})
	const { record } = restoreTravelRecord(null, index, legacy)
	const dated = setTravelDistrictVisitDate(
		record,
		index,
		'd1',
		'2024-06-01',
		'2026-01-01',
	)
	assert.equal(districtVisitDate(record, 'd1'), null)
	assert.equal(districtVisitDate(dated, 'd2'), null)
	assert.deepEqual(dated.visitedDistrictIds, ['d1', 'd2'])
	assert.deepEqual(dated.unmappedTownIds, ['old-town'])
	assert.deepEqual(dated.visitedDistrictDates, { d1: '2024-06-01' })
	assert.equal(
		districtVisitDate(toggleTravelVisit(dated, index, 'd1'), 'd1'),
		undefined,
	)
})

test('직접 선택한 방문 날짜는 시군구의 실제 달력 날짜만 오늘까지 허용한다', () => {
	const index = parseTravelIndex(fixture)
	const record = restoreTravelRecord(null, index).record
	const today = '2026-01-01'
	for (const date of ['', '2025-02-29', '2025-2-1', '2026-01-02', '0000-01-01'])
		assert.throws(
			() => setTravelDistrictVisitDate(record, index, 'd1', date, today),
			/날짜/,
		)
	for (const id of ['p', 't1', 'missing'])
		assert.throws(
			() => setTravelDistrictVisitDate(record, index, id, today, today),
			/시·군·구/,
		)
	assert.throws(
		() =>
			setTravelDistrictVisitDate(
				{ ...record, boundaryVersion: 'old' },
				index,
				'd1',
				today,
				today,
			),
		/경계 기준/,
	)
	assert.deepEqual(record.visitedDistrictIds, [])
	assert.equal(record.visitedDistrictDates, undefined)
})

test('직접 방문 날짜가 손상되면 원본 저장을 막고 확인 가능한 방문 지역은 남긴다', () => {
	const index = officialIndex()
	const base = {
		...restoreTravelRecord(null, index).record,
		visitedDistrictIds: ['32060'],
	}
	for (const visitedDistrictDates of [[], null, { '32060': '2025-02-29' }]) {
		const restored = restoreTravelRecord(
			JSON.stringify({ ...base, visitedDistrictDates }),
			index,
		)
		assert.equal(restored.readOnly, true)
		assert.deepEqual(restored.record.visitedDistrictIds, ['32060'])
	}
})

test('손상된 색상만 제외하고 기존 방문·미확인 기록·유효한 색상을 보존한다', () => {
	const index = parseTravelIndex(fixture)
	const base = {
		version: 2,
		boundaryVersion: index.boundaryVersion,
		visitedDistrictIds: ['d1', 'future'],
		unmappedTownIds: ['old-town'],
	}
	const result = restoreTravelRecord(
		JSON.stringify({
			...base,
			regionColors: {
				p: 'blue',
				d1: 'invalid',
				'bad id': 'red',
				future: 'pink',
			},
		}),
		index,
	)
	assert.equal(result.readOnly, false)
	assert.deepEqual(result.record, {
		...base,
		regionColors: { p: 'blue', future: 'pink' },
	})
	for (const value of [null, [], 'bad']) {
		assert.deepEqual(
			restoreTravelRecord(
				JSON.stringify({ ...base, regionColors: value }),
				index,
			).record,
			base,
		)
	}
	assert.throws(() => setTravelRegionColor(result.record, index, 't1', 'red'))
	assert.throws(() =>
		setTravelRegionColor(result.record, index, 'missing', 'red'),
	)
	assert.throws(() =>
		setTravelRegionColor(result.record, index, 'd1', 'invalid' as 'red'),
	)
	assert.throws(() =>
		setTravelRegionColor(
			{ ...result.record, boundaryVersion: 'old' },
			index,
			'd1',
			'red',
		),
	)
})

test('예전 10색 지정은 원본 값과 방문을 보존하며 화면에서 빨강 강조로 표시한다', () => {
	const index = officialIndex()
	for (const oldColor of [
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
	]) {
		const raw = JSON.stringify({
			version: 2,
			boundaryVersion: index.boundaryVersion,
			visitedDistrictIds: ['11110'],
			regionColors: { '11': oldColor, '32060': oldColor, future: oldColor },
		})
		const restored = restoreTravelRecord(raw, index)
		assert.equal(restored.readOnly, false)
		assert.equal(restored.migrated, false)
		assert.equal(restored.record.regionColors?.['11'], oldColor)
		assert.equal(restored.record.regionColors?.future, oldColor)
		assert.deepEqual(restored.record.visitedDistrictIds, ['11110'])
		assert.equal(travelRegionColor(restored.record, index, '11'), 'red')
		assert.equal(travelRegionColor(restored.record, index, '11110'), 'red')
		assert.equal(travelRegionColor(restored.record, index, '32060'), 'red')
		assert.equal(travelRegionColor(restored.record, index, '32'), '32')
		assert.equal(
			travelRegionColor(
				setTravelRegionColor(restored.record, index, '32060', null),
				index,
				'32060',
			),
			'32',
		)
	}
})

test('시군구만 방문 체크하고 상위 시도의 방문 시군구 수를 집계한다', () => {
	const index = parseTravelIndex(fixture)
	let record = restoreTravelRecord(null, index).record
	record = toggleTravelVisit(record, index, 'd1')
	assert.deepEqual(record.visitedDistrictIds, ['d1'])
	assert.equal(
		visitCounts(index, record.visitedDistrictIds).get('d2'),
		undefined,
	)
	assert.equal(index.totals.get('p'), 2)
	assert.equal(visitState(1, 2), 'partial')
	record = toggleTravelVisit(record, index, 'd2')
	const counts = visitCounts(index, record.visitedDistrictIds)
	assert.equal(visitState(counts.get('d1')!, index.totals.get('d1')!), 'all')
	assert.equal(visitState(counts.get('p')!, index.totals.get('p')!), 'all')
	assert.throws(() => toggleTravelVisit(record, index, 'p'))
	assert.throws(() => toggleTravelVisit(record, index, 't1'))
	assert.throws(() => toggleTravelVisit(record, index, 'missing'))
})
test('해제·빈 v2 목록은 재접속 후에도 유지하고 이전 읍면동 기록을 다시 가져오지 않는다', () => {
	const index = parseTravelIndex(fixture)
	const initial = {
		version: 2 as const,
		boundaryVersion: index.boundaryVersion,
		visitedDistrictIds: ['d1', 'unknown'],
		unmappedTownIds: ['old-town'],
	}
	const next = toggleTravelVisit(initial, index, 'd1')
	assert.deepEqual(next.visitedDistrictIds, ['unknown'])
	assert.deepEqual(next.unmappedTownIds, ['old-town'])
	assert.deepEqual(
		restoreTravelRecord(JSON.stringify(next), index).record,
		next,
	)
	assert.equal(visitCounts(index, next.visitedDistrictIds).size, 0)
	assert.deepEqual(initial.visitedDistrictIds, ['d1', 'unknown'])
	assert.equal(visitCounts(index, ['d1', 'd1', 'd2', 't1', 'p']).get('p'), 2)
	assert.equal(visitState(0, 0), 'none')
	const legacy = JSON.stringify({
		version: 1,
		boundaryVersion: index.boundaryVersion,
		visitedTownIds: ['t1'],
	})
	const empty = {
		version: 2,
		boundaryVersion: index.boundaryVersion,
		visitedDistrictIds: [],
	}
	const restored = restoreTravelRecord(JSON.stringify(empty), index, legacy)
	assert.deepEqual(restored.record, empty)
	assert.equal(restored.migrated, false)
})
test('기존 읍면동 기록은 소속 시군구로 중복 없이 이전하고 알 수 없는 원본 ID를 보관한다', () => {
	const index = parseTravelIndex(fixture)
	const legacy = JSON.stringify({
		version: 1,
		boundaryVersion: index.boundaryVersion,
		visitedTownIds: ['t1', 't2', 't1', 't3', 'unknown'],
	})
	const restored = restoreTravelRecord(null, index, legacy)
	assert.equal(restored.readOnly, false)
	assert.equal(restored.migrated, true)
	assert.deepEqual(restored.record, {
		version: 2,
		boundaryVersion: index.boundaryVersion,
		visitedDistrictIds: ['d1', 'd2'],
		unmappedTownIds: ['unknown'],
	})
	assert.equal(
		visitCounts(index, restored.record.visitedDistrictIds).get('p'),
		2,
	)
	assert.deepEqual(JSON.parse(legacy).visitedTownIds, [
		't1',
		't2',
		't1',
		't3',
		'unknown',
	])
})
test('실제 속초·노원구 읍면동 기록을 정확한 SGIS 시군구 ID로 변환한다', () => {
	const index = parseTravelIndex(
		JSON.parse(
			readFileSync(
				new URL('../public/travel/index.json', import.meta.url),
				'utf8',
			),
		),
	)
	const districts = ['속초시', '노원구'].map(name =>
		index.nodes.find(n => n.level === 'district' && n.name === name)!,
	)
	assert.ok(districts.every(Boolean))
	const towns = districts.flatMap(d =>
		index.children
			.get(d.id)!
			.slice(0, 2)
			.map(t => t.id),
	)
	const legacy = JSON.stringify({
		version: 1,
		boundaryVersion: index.boundaryVersion,
		visitedTownIds: towns,
	})
	assert.deepEqual(
		restoreTravelRecord(null, index, legacy).record.visitedDistrictIds,
		districts.map(d => d.id),
	)
})
test('손상·미지원 형식·경계 기준 불일치 시 원본을 덮어쓰거나 다른 형식으로 우회하지 않는다', () => {
	const index = parseTravelIndex(fixture)
	const legacy = JSON.stringify({
		version: 1,
		boundaryVersion: index.boundaryVersion,
		visitedTownIds: ['t1'],
	})
	for (const raw of [
		'{broken',
		'{"version":3}',
		'{"version":2,"boundaryVersion":"test-2025","visitedDistrictIds":[null]}',
	])
		assert.equal(restoreTravelRecord(raw, index, legacy).readOnly, true)
	const old = restoreTravelRecord(
		'{"version":2,"boundaryVersion":"old","visitedDistrictIds":["d1"]}',
		index,
	)
	assert.equal(old.readOnly, true)
	assert.deepEqual(old.record.visitedDistrictIds, ['d1'])
	assert.throws(() => toggleTravelVisit(old.record, index, 'd1'))
	for (const raw of [
		'{broken',
		'{"version":2}',
		legacy.replace('test-2025', 'old'),
	]) {
		assert.equal(restoreTravelRecord(null, index, raw).readOnly, true)
		assert.equal(restoreTravelRecord(null, index, raw).migrated, false)
	}
})
test('하위 누락·중복 ID·틀린 계층·좌표를 거절하고 전체 경계 범위를 계산한다', () => {
	for (const nodes of [
		fixture.nodes.slice(0, 3),
		[...fixture.nodes, fixture.nodes[0]],
		fixture.nodes.map(n => (n.id === 't1' ? { ...n, parentId: 'p' } : n)),
		fixture.nodes.map(n =>
			n.id === 't1' ? { ...n, bounds: [0, 0, 181, 1] } : n,
		),
	])
		assert.throws(() => parseTravelIndex({ ...fixture, nodes }))
	assert.deepEqual(
		regionBounds(parseTravelIndex(fixture).children.get(null)!),
		[126, 35, 129, 38],
	)
})
test('구멍·다중 도형을 보존하고 불완전하거나 잘못된 지역 경계를 거절한다', () => {
	const region = parseTravelIndex(fixture).byId.get('t1')!
	const ring = [
		[126, 35],
		[127, 35],
		[127, 36],
		[126, 35],
	]
	const raw = {
		type: 'FeatureCollection',
		features: [
			{
				type: 'Feature',
				properties: { id: 't1' },
				geometry: { type: 'MultiPolygon', coordinates: [[ring, ring], [ring]] },
			},
		],
	}
	assert.deepEqual(parseTravelGeometry(raw, [region]), raw.features)
	assert.throws(() => parseTravelGeometry(raw, []))
	assert.throws(() =>
		parseTravelGeometry(
			{ ...raw, features: [raw.features[0], raw.features[0]] },
			[region],
		),
	)
	assert.throws(() =>
		parseTravelGeometry(
			{
				...raw,
				features: [
					{
						...raw.features[0],
						geometry: {
							type: 'Polygon',
							coordinates: [
								[
									[126, 35],
									[127, 35],
									[127, 36],
									[128, 35],
								],
							],
						},
					},
				],
			},
			[region],
		),
	)
})

test('경계 요청 실패·불완전 응답은 캐시하지 않아 재시도로 복구할 수 있다', async () => {
	const original = globalThis.fetch
	const index = parseTravelIndex(fixture)
	const ring = [
		[126, 35],
		[127, 35],
		[127, 36],
		[126, 35],
	]
	const features = ['d1', 'd2'].map(id => ({
		type: 'Feature',
		properties: { id },
		geometry: { type: 'Polygon', coordinates: [ring] },
	}))
	let calls = 0
	globalThis.fetch = async () => {
		calls++
		if (calls === 1) return new Response('', { status: 503 })
		return Response.json({
			type: 'FeatureCollection',
			features: calls === 2 ? [] : features,
		})
	}
	try {
		await assert.rejects(
			loadTravelGeometry(index, 'p', new AbortController().signal),
		)
		await assert.rejects(
			loadTravelGeometry(index, 'p', new AbortController().signal),
		)
		const loaded = await loadTravelGeometry(
			index,
			'p',
			new AbortController().signal,
		)
		assert.equal(loaded.length, 2)
		assert.strictEqual(
			await loadTravelGeometry(index, 'p', new AbortController().signal),
			loaded,
		)
		const aborted = new AbortController()
		aborted.abort()
		await assert.rejects(loadTravelGeometry(index, 'p', aborted.signal))
		await assert.rejects(
			loadTravelGeometry(index, 'd1', new AbortController().signal),
		)
		assert.equal(calls, 3)
	} finally {
		globalThis.fetch = original
	}
})

function officialIndex() {
	return parseTravelIndex(
		JSON.parse(
			readFileSync(
				new URL('../public/travel/index.json', import.meta.url),
				'utf8',
			),
		),
	)
}
function officialGeometry(
	index: ReturnType<typeof officialIndex>,
	parentId: string | null,
) {
	return parseTravelGeometry(
		JSON.parse(
			readFileSync(
				new URL(
					`../public/travel/geometry/${parentId || 'korea'}.json`,
					import.meta.url,
				),
				'utf8',
			),
		),
		index.children.get(parentId) || [],
	)
}

test('252개 시군구를 직접 선택하고 현재 탐색 단계의 외곽선만 강조한다', () => {
	const index = officialIndex()
	const country = officialGeometry(index, null)
	const overview = (index.children.get(null) || []).flatMap(region =>
		officialGeometry(index, region.id),
	)
	let record = restoreTravelRecord(null, index).record
	record = setTravelRegionColor(record, index, '32060', 'red')
	record = setTravelRegionColor(record, index, '11', 'red')
	for (const id of ['32060', '32010', '11010', '11110'])
		record = toggleTravelVisit(record, index, id)
	const layers = {
		country,
		overview,
		active: country,
		parentId: null as string | null,
		selectedId: null as string | null,
		transitioning: false,
		loading: false,
	}
	const national = travelMapDrawings(index, record, layers)
	assert.equal(national.length, 17 + 252)
	assert.equal(
		new Set(national.map(item => item.region.id)).size,
		national.length,
	)
	assert.equal(national.filter(item => item.region.level === 'town').length, 0)
	assert.equal(
		national.filter(item => item.region.parentId === '11').length,
		25,
	)
	assert.equal(national.filter(item => item.outline).length, 17)
	assert.equal(
		national.some(item => item.selected),
		false,
	)
	assert.equal(national.find(item => item.region.id === '11')?.outline, true)
	for (const id of ['11010', '11110']) {
		const drawing = national.find(item => item.region.id === id)!
		assert.equal(drawing.state, 'all')
		assert.equal(drawing.color, 'red')
		assert.equal(drawing.selectId, id)
		assert.equal(drawing.interactive, true)
	}
	assert.equal(national.find(item => item.region.id === '11020')?.state, 'none')
	for (const id of ['32060', '32010']) {
		const drawing = national.find(item => item.region.id === id)!
		assert.equal(drawing.state, 'all')
		assert.equal(drawing.color, id === '32060' ? 'red' : '32')
		assert.equal(drawing.selectId, id)
		assert.equal(drawing.interactive, true)
	}
	assert.equal(national.find(item => item.region.id === '32020')?.state, 'none')
	const arriving = travelMapDrawings(index, record, {
		...layers,
		parentId: '32',
		transitioning: true,
		loading: true,
	})
	assert.equal(arriving.find(item => item.region.id === '32')?.selected, true)
	assert.equal(
		arriving.find(item => item.region.id === '32060')?.interactive,
		true,
	)
	assert.equal(
		arriving.find(item => item.region.id === '31150')?.selectId,
		'31150',
	)
	assert.equal(
		arriving.find(item => item.region.parentId === '31')?.interactive,
		true,
	)
	const arrived = travelMapDrawings(index, record, {
		...layers,
		parentId: '32',
		active: officialGeometry(index, '32'),
	})
	assert.equal(arrived.find(item => item.region.id === '32')?.selected, true)
	assert.equal(arrived.find(item => item.region.id === '31')?.selected, false)
	assert.deepEqual(
		arrived.filter(item => item.selected).map(item => item.region.id),
		['32'],
	)
	const active = travelMapDrawings(index, record, {
		...layers,
		parentId: '32',
		active: officialGeometry(index, '32'),
		selectedId: '32060',
	})
	assert.equal(active.length, national.length)
	assert.equal(active.find(item => item.region.id === '32060')?.overview, false)
	assert.equal(
		active.find(item => item.region.id === '32060')?.selectId,
		'32060',
	)
	assert.equal(active.find(item => item.region.id === '32060')?.selected, true)
	assert.equal(active.find(item => item.region.id === '32')?.selected, false)
	assert.deepEqual(
		active.filter(item => item.selected).map(item => item.region.id),
		['32060'],
	)
	assert.equal(
		active.find(item => item.region.id === '32060')?.interactive,
		true,
	)
	const departing = travelMapDrawings(index, record, {
		...layers,
		parentId: '31',
		active: officialGeometry(index, '32'),
		transitioning: true,
		loading: true,
	})
	assert.equal(departing.find(item => item.region.id === '32')?.selected, false)
	assert.equal(departing.find(item => item.region.id === '31')?.selected, true)
	assert.equal(
		departing.find(item => item.region.id === '32060')?.interactive,
		true,
	)
	assert.equal(
		departing.find(item => item.region.id === '32060')?.selectId,
		'32060',
	)
	const direct = travelMapDrawings(index, record, {
		...layers,
		parentId: '32',
		selectedId: '32020',
		active: officialGeometry(index, '31'),
		transitioning: true,
		loading: true,
	})
	assert.deepEqual(
		direct.filter(item => item.selected).map(item => item.region.id),
		['32020'],
	)
	for (const id of ['31150', '32020', '32060', '11010']) {
		const drawing = direct.find(item => item.region.id === id)!
		assert.equal(drawing.selectId, id)
		assert.equal(drawing.interactive, true)
	}
	const seoul = travelMapDrawings(index, record, {
		...layers,
		parentId: '11',
		active: officialGeometry(index, '11'),
	})
	assert.equal(seoul.filter(item => item.region.parentId === '11').length, 25)
	assert.equal(seoul.find(item => item.region.id === '11')?.outline, true)
	assert.equal(seoul.find(item => item.region.id === '11')?.selected, true)
	assert.equal(seoul.length, national.length)
	assert.equal(
		seoul.find(item => item.region.id === '11010')?.selectId,
		'11010',
	)
	assert.equal(
		seoul.find(item => item.region.id === '11010')?.interactive,
		true,
	)
	const seoulDistrict = travelMapDrawings(index, record, {
		...layers,
		parentId: '11',
		selectedId: '11010',
		active: officialGeometry(index, '11'),
	})
	assert.deepEqual(
		seoulDistrict.filter(item => item.selected).map(item => item.region.id),
		['11010'],
	)
	assert.equal(travelMapDrawings(index, record, layers).length, national.length)
})

test('전국 경계는 서울 포함 17개 파일을 최대 4개씩 불러오고 실패한 파일만 재요청한다', async () => {
	const original = globalThis.fetch
	const index = { ...officialIndex(), boundaryVersion: 'overview-retry-test' }
	const calls: string[] = []
	let active = 0,
		maxActive = 0
	globalThis.fetch = async input => {
		const id = String(input).match(/geometry\/([^.?]+)/)![1]
		calls.push(id)
		active++
		maxActive = Math.max(maxActive, active)
		await new Promise(resolve => setTimeout(resolve, 1))
		active--
		if (id === '32' && calls.filter(value => value === id).length === 1)
			return new Response('', { status: 503 })
		return Response.json({
			type: 'FeatureCollection',
			features: officialGeometry(index, id),
		})
	}
	try {
		const loaded = new Map<string, number>()
		const failed = await loadTravelOverview(
			index,
			new AbortController().signal,
			(id, features) => loaded.set(id, features.length),
		)
		assert.deepEqual(failed, ['32'])
		assert.equal(loaded.size, 16)
		assert.equal(calls.length, 17)
		assert.equal(maxActive, 4)
		assert.equal(calls.includes('11'), true)
		assert.ok(calls.every(id => index.byId.get(id)?.level === 'province'))
		assert.deepEqual(
			await loadTravelOverview(
				index,
				new AbortController().signal,
				(id, features) => loaded.set(id, features.length),
			),
			[],
		)
		assert.equal(calls.length, 18)
		assert.equal(loaded.size, 17)
		assert.equal(
			[...loaded.values()].reduce((sum, count) => sum + count, 0),
			252,
		)
	} finally {
		globalThis.fetch = original
	}
})

test('전국 경계 로딩 취소 후 후속 시도나 완료 콜백을 실행하지 않는다', async () => {
	const original = globalThis.fetch
	const index = { ...officialIndex(), boundaryVersion: 'overview-abort-test' }
	const controller = new AbortController()
	let calls = 0,
		completed = 0
	globalThis.fetch = async input => {
		calls++
		const id = String(input).match(/geometry\/([^.?]+)/)![1]
		return Response.json({
			type: 'FeatureCollection',
			features: officialGeometry(index, id),
		})
	}
	try {
		await assert.rejects(
			loadTravelOverview(index, controller.signal, () => {
				completed++
				controller.abort()
			}),
		)
		assert.equal(completed, 1)
		assert.equal(calls, 4)
		await assert.rejects(
			loadTravelOverview(index, controller.signal, () => completed++),
		)
		assert.equal(completed, 1)
		assert.equal(calls, 4)
	} finally {
		globalThis.fetch = original
	}
})

test('한 지역의 방문일을 순서에 관계없이 추가·수정·삭제하고 기존 단일 형식도 보존한다', () => {
	const index = parseTravelIndex(fixture)
	const today = '2026-12-16'
	const initial = setTravelDistrictVisitDate(
		setTravelRegionColor(
			restoreTravelRecord(null, index).record,
			index,
			'd1',
			'red',
		),
		index,
		'd1',
		today,
		today,
	)
	const add = changeDistrictVisitDate(
		initial,
		index,
		'd1',
		{ kind: 'add', date: '2024-02-29' },
		today,
	)
	const three = changeDistrictVisitDate(
		add,
		index,
		'd1',
		{ kind: 'add', date: '2025-12-31' },
		today,
	)
	assert.deepEqual(districtVisitHistory(three, 'd1'), [
		'2024-02-29',
		'2025-12-31',
		today,
	])
	assert.equal(districtVisitDate(three, 'd1'), today)
	assert.deepEqual(three.visitedDistrictIds, ['d1'])
	assert.deepEqual(three.regionColors, { d1: 'red' })
	assert.deepEqual(
		restoreTravelRecord(JSON.stringify(three), index).record,
		three,
	)
	const edited = changeDistrictVisitDate(
		three,
		index,
		'd1',
		{ kind: 'edit', original: today, date: '2023-09-12' },
		today,
	)
	assert.deepEqual(districtVisitHistory(edited, 'd1'), [
		'2023-09-12',
		'2024-02-29',
		'2025-12-31',
	])
	assert.equal(districtVisitDate(edited, 'd1'), '2025-12-31')
	const removed = changeDistrictVisitDate(
		edited,
		index,
		'd1',
		{ kind: 'remove', original: '2024-02-29' },
		today,
	)
	const one = changeDistrictVisitDate(
		removed,
		index,
		'd1',
		{ kind: 'remove', original: '2023-09-12' },
		today,
	)
	assert.deepEqual(one.visitedDistrictDates, { d1: '2025-12-31' })
	assert.equal(initial.visitedDistrictDates?.d1, today)
	assert.deepEqual(toggleTravelVisit(three, index, 'd1'), {
		...restoreTravelRecord(null, index).record,
		regionColors: { d1: 'red' },
	})
	for (const date of ['2025-12-31', '2026-02-29', '2026-12-17']) {
		assert.throws(() =>
			changeDistrictVisitDate(three, index, 'd1', { kind: 'add', date }, today),
		)
		assert.throws(() =>
			changeDistrictVisitDate(
				three,
				index,
				'd1',
				{ kind: 'edit', original: today, date },
				today,
			),
		)
	}
	assert.throws(() =>
		changeDistrictVisitDate(
			three,
			index,
			'd1',
			{ kind: 'remove', original: '2021-03-14' },
			today,
		),
	)
})

test('방문일 배열의 잘못된 날짜·중복·순서·최대 개수를 검사하고 손상된 원본을 보호한다', () => {
	const index = parseTravelIndex(fixture)
	const dates = Array.from({ length: MAX_DISTRICT_VISIT_DATES }, (_, i) =>
		new Date(Date.UTC(2020, 0, i + 1)).toISOString().slice(0, 10),
	)
	const record = {
		...restoreTravelRecord(null, index).record,
		visitedDistrictIds: ['d1'],
		visitedDistrictDates: { d1: dates },
	}
	assert.equal(
		restoreTravelRecord(JSON.stringify(record), index).readOnly,
		false,
	)
	assert.throws(
		() =>
			changeDistrictVisitDate(
				record,
				index,
				'd1',
				{ kind: 'add', date: '2024-01-01' },
				'2026-12-16',
			),
		/512/,
	)
	for (const bad of [
		['2025-02-29'],
		['2025-01-01', '2025-01-01'],
		['2025-01-01', '2024-12-31'],
		[...dates, '2024-01-01'],
		[null],
	]) {
		assert.equal(
			restoreTravelRecord(
				JSON.stringify({ ...record, visitedDistrictDates: { d1: bad } }),
				index,
			).readOnly,
			true,
		)
	}
})
