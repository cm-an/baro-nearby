import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
	buildTravelStats,
	travelStatsMapVisits,
	travelStatsYears,
} from '../src/features/nearby/model/travelStats.ts'
import {
	parseTravelIndex,
	type Region,
} from '../src/features/nearby/model/travel.ts'
import type {
	TravelPlace,
	TravelVisit,
} from '../src/features/nearby/model/travelPlaces.ts'

const nodes: Region[] = [
	{
		id: 'p1',
		name: '첫 시도',
		parentId: null,
		level: 'province',
		bounds: [126, 35, 128, 37],
	},
	{
		id: 'd1',
		name: '첫 시군구',
		parentId: 'p1',
		level: 'district',
		bounds: [126, 35, 127, 36],
	},
	{
		id: 't1',
		name: '첫 동',
		parentId: 'd1',
		level: 'town',
		bounds: [126, 35, 126.5, 35.5],
	},
	{
		id: 'd2',
		name: '둘째 시군구',
		parentId: 'p1',
		level: 'district',
		bounds: [127, 36, 128, 37],
	},
	{
		id: 'p2',
		name: '둘째 시도',
		parentId: null,
		level: 'province',
		bounds: [128, 37, 129, 38],
	},
	{
		id: 'd3',
		name: '셋째 시군구',
		parentId: 'p2',
		level: 'district',
		bounds: [128, 37, 129, 38],
	},
	{
		id: 'p0',
		name: '빈 시도',
		parentId: null,
		level: 'province',
		bounds: [125, 34, 126, 35],
	},
]
const index = { nodes, byId: new Map(nodes.map(region => [region.id, region])) }
const visit = (date: string, inTimeline = true): TravelVisit => ({
	id: `visit-${date}`,
	date,
	note: '',
	inTimeline,
})
const place = (id: string, visits?: TravelVisit[]): TravelPlace => ({
	id,
	name: id,
	address: '가상 주소',
	lat: 37,
	lng: 127,
	note: '',
	...(visits ? { visits } : {}),
})
const today = '2026-12-14'

test('장소 없이 직접 방문한 지역도 해당 연도 및 전체 기간의 비율과 목록에 포함한다', () => {
	const record = {
		visitedDistrictIds: ['d1', 'd2', 'd3', 'd3', 'unknown', 'p1', 't1'],
		visitedDistrictDates: {
			d1: today,
			d2: '2024-02-29',
			unknown: '2021-03-01',
			p1: '2020-01-02',
			t1: '2019-02-03',
			stale: '2018-01-01',
		},
	}
	const before = JSON.stringify(record)
	const marks = travelStatsMapVisits(index, record)
	assert.deepEqual(travelStatsYears([], today, marks), [2026, 2024])
	const current = buildTravelStats(
		index,
		[],
		new Map(),
		today,
		'current',
		marks,
	)
	assert.equal(current.visitedDistrictCount, 1)
	assert.equal(current.visitedPlaceCount, 0)
	assert.equal(current.provinceRows[0].percentage, 50)
	assert.equal(current.provinceRows[0].visitedDistricts[0].id, 'd1')
	const past = buildTravelStats(index, [], new Map(), today, 2024, marks)
	assert.equal(past.visitedDistrictCount, 1)
	assert.equal(past.provinceRows[0].visitedDistricts[0].id, 'd2')
	const all = buildTravelStats(index, [], new Map(), today, 'all', marks)
	assert.equal(all.startDate, '2024-02-29')
	assert.equal(all.visitedDistrictCount, 3)
	assert.equal(all.visitedPlaceCount, 0)
	assert.equal(all.provinceRows[0].percentage, 100)
	assert.equal(all.provinceRows[1].visitedDistricts[0].id, 'd3')
	assert.equal(JSON.stringify(record), before)
})

test('날짜 없는 직접 방문만 전체 기간에 포함하고 색상·잘못된 날짜·미래 날짜는 제외한다', () => {
	const marks = travelStatsMapVisits(index, {
		visitedDistrictIds: ['d1', 'd2', 'd3'],
		visitedDistrictDates: { d2: '2026-12-15', d3: '2025-02-29' },
	})
	assert.deepEqual(travelStatsYears([], today, marks), [2026])
	const current = buildTravelStats(
		index,
		[],
		new Map(),
		today,
		'current',
		marks,
	)
	assert.equal(current.visitedDistrictCount, 0)
	const all = buildTravelStats(index, [], new Map(), today, 'all', marks)
	assert.equal(all.startDate, null)
	assert.equal(all.visitedDistrictCount, 1)
	assert.equal(all.provinceRows[0].visitedDistricts[0].id, 'd1')
	assert.equal(all.visitedPlaceCount, 0)
})

test('직접 방문과 장소의 시군구를 합치고 직접 표시를 해제해도 장소 방문은 남긴다', () => {
	const places = [
		place('a', [visit(today, false)]),
		place('b', [visit(today)]),
		place('c'),
	]
	const mapping = new Map([
		['a', 'd1'],
		['b', 'd1'],
		['c', 'd3'],
	])
	const marks = travelStatsMapVisits(index, {
		visitedDistrictIds: ['d1', 'd2'],
		visitedDistrictDates: { d1: today, d2: today },
	})
	for (const period of ['current', 'all'] as const) {
		const stats = buildTravelStats(index, places, mapping, today, period, marks)
		assert.equal(stats.visitedDistrictCount, 2)
		assert.equal(stats.visitedPlaceCount, 2)
		assert.equal(stats.provinceRows[0].visitedPlaceCount, 2)
		assert.equal(stats.provinceRows[0].percentage, 100)
		assert.equal(stats.provinceRows[1].percentage, 0)
		const removed = buildTravelStats(index, places, mapping, today, period)
		assert.equal(removed.visitedDistrictCount, 1)
		assert.equal(removed.visitedPlaceCount, 2)
	}
})

test('연도 목록은 올해와 오늘까지 유효한 방문이 있는 과거 연도만 최신순으로 보여준다', () => {
	const places = [
		place('a', [visit('2019-01-01'), visit('2023-02-29')]),
		place('b', [visit('2024-02-29', false), visit('2019-06-03')]),
		place('c', [visit('2027-01-01')]),
		place('d'),
	]
	assert.deepEqual(travelStatsYears([], today), [2026])
	assert.deepEqual(travelStatsYears(places, today), [2026, 2024, 2019])
	assert.deepEqual(travelStatsYears(places, '2019-01-01'), [2019])
	assert.throws(() => travelStatsYears(places, '2025-02-29'), RangeError)
})

test('과거 연도는 새해 첫날부터 마지막 날까지 숨긴 방문과 윤일을 포함하고 앞뒤 연도는 제외한다', () => {
	const places = [
		place('a', [visit('2023-12-31')]),
		place('b', [visit('2024-01-01'), visit('2024-12-31')]),
		place('c', [visit('2024-02-29', false)]),
		place('d', [visit('2024-12-31')]),
		place('e', [visit('2025-01-01')]),
	]
	const districts = new Map([
		['a', 'd3'],
		['b', 'd1'],
		['c', 'd2'],
	])
	const stats = buildTravelStats(index, places, districts, today, 2024)
	assert.equal(stats.year, 2024)
	assert.equal(stats.startDate, '2024-01-01')
	assert.equal(stats.endDate, '2024-12-31')
	assert.equal(stats.visitedPlaceCount, 3)
	assert.equal(stats.visitedDistrictCount, 2)
	assert.equal(stats.unknownRegionPlaceCount, 1)
	assert.equal(stats.undatedPlaceCount, 0)
	assert.equal(stats.provinceRows[0].percentage, 100)
	assert.equal(stats.provinceRows[1].percentage, 0)
})

test('전체 기간은 최초 방문부터 오늘까지이고 여러 해에 걸친 장소와 지역은 각각 한 번만 센다', () => {
	const places = [
		place('a', [visit(today), visit('2022-06-15')]),
		place('a', [visit('2020-05-20', false)]),
		place('b', [visit('2023-10-15'), visit('2025-06-30')]),
		place('c', [visit(today)]),
		place('d', [visit('2026-12-15')]),
		place('e', [visit('2019-02-29')]),
		place('unknown', [visit('2021-07-03'), visit(today)]),
	]
	const districts = new Map([
		['a', 'd1'],
		['b', 'd1'],
		['c', 'd3'],
		['d', 'd2'],
	])
	const before = JSON.stringify(places)
	const stats = buildTravelStats(index, places, districts, today, 'all')
	assert.equal(stats.year, 'all')
	assert.equal(stats.startDate, '2020-05-20')
	assert.equal(stats.endDate, today)
	assert.equal(stats.visitedPlaceCount, 4)
	assert.equal(stats.visitedDistrictCount, 2)
	assert.equal(stats.unknownRegionPlaceCount, 1)
	assert.equal(stats.undatedPlaceCount, 1)
	assert.equal(stats.provinceRows[0].visitedPlaceCount, 2)
	assert.equal(stats.provinceRows[0].percentage, 50)
	assert.equal(stats.provinceRows[1].percentage, 100)
	assert.equal(JSON.stringify(places), before)
})

test('전체 기간에 유효한 방문이 없으면 시작일은 없고 미지정과 미래 방문을 구분한다', () => {
	const places = [place('a'), place('b', [visit('2027-01-01')])]
	const stats = buildTravelStats(index, places, new Map(), today, 'all')
	assert.equal(stats.startDate, null)
	assert.equal(stats.endDate, today)
	assert.equal(stats.visitedPlaceCount, 0)
	assert.equal(stats.undatedPlaceCount, 1)
})

test('올해는 숫자로 선택해도 오늘까지만 세고 미래 연도나 잘못된 연도는 거부한다', () => {
	const places = [place('a', [visit('2026-12-31')])]
	const stats = buildTravelStats(index, places, new Map(), today, 2026)
	assert.deepEqual(stats, buildTravelStats(index, places, new Map(), today))
	assert.equal(stats.startDate, '2026-01-01')
	assert.equal(stats.endDate, today)
	assert.equal(stats.visitedPlaceCount, 0)
	for (const year of [2027, 0, -1, 2025.5, NaN])
		assert.throws(
			() => buildTravelStats(index, places, new Map(), today, year),
			RangeError,
		)
})

test('빈 기록은 실제 시도 순서와 시군구 분모를 유지하며 모든 방문 수와 비율이 0이다', () => {
	const result = buildTravelStats(index, [], new Map(), today)
	assert.equal(result.year, 2026)
	assert.equal(result.today, today)
	assert.equal(result.visitedPlaceCount, 0)
	assert.equal(result.visitedDistrictCount, 0)
	assert.equal(result.unknownRegionPlaceCount, 0)
	assert.equal(result.undatedPlaceCount, 0)
	assert.deepEqual(
		result.provinceRows.map(row => [
			row.provinceId,
			row.totalDistrictCount,
			row.percentage,
		]),
		[
			['p1', 2, 0],
			['p2', 1, 0],
			['p0', 0, 0],
		],
	)
})

test('올해 방문 장소는 ID별 한 번, 같은 시군구의 여러 장소와 여러 방문은 지역별 한 번 집계한다', () => {
	const items = [
		place('a', [visit('2026-01-01'), visit('2026-05-05')]),
		place('b', [visit('2026-12-14')]),
		place('c', [visit('2026-03-03')]),
		place('a', [visit('2026-10-10')]),
	]
	const result = buildTravelStats(
		index,
		items,
		new Map([
			['a', 'd1'],
			['b', 'd1'],
			['c', 'd3'],
		]),
		today,
	)
	assert.equal(result.visitedPlaceCount, 3)
	assert.equal(result.visitedDistrictCount, 2)
	assert.deepEqual(
		result.provinceRows.map(row => [
			row.visitedPlaceCount,
			row.visitedDistrictCount,
			row.percentage,
		]),
		[
			[2, 1, 50],
			[1, 1, 100],
			[0, 0, 0],
		],
	)
})

test('타임라인에서 숨긴 방문도 실제 올해 방문이며 주소만 저장한 장소는 올해로 추정하지 않는다', () => {
	const result = buildTravelStats(
		index,
		[
			place('hidden', [visit('2026-04-03', false)]),
			place('undated'),
			place('empty', []),
		],
		new Map([
			['hidden', 'd2'],
			['undated', 'd1'],
			['empty', 'd3'],
		]),
		today,
	)
	assert.equal(result.visitedPlaceCount, 1)
	assert.equal(result.visitedDistrictCount, 1)
	assert.equal(result.undatedPlaceCount, 2)
	assert.equal(result.provinceRows[0].visitedDistrictCount, 1)
})

test('올해 첫날과 오늘은 포함하고 이전 연도·내일·다음 연도·잘못된 달력 날짜는 제외한다', () => {
	const dates = [
		'2025-12-31',
		'2026-01-01',
		'2026-12-14',
		'2026-12-15',
		'2027-01-01',
		'2026-02-29',
		'2026-02-30',
		'2026-13-01',
		'2026-1-01',
	]
	const items = dates.map((date, i) => place(`p-${i}`, [visit(date)]))
	const result = buildTravelStats(
		index,
		items,
		new Map(items.map(p => [p.id, 'd1'])),
		today,
	)
	assert.equal(result.visitedPlaceCount, 2)
	assert.equal(result.visitedDistrictCount, 1)
	assert.equal(result.undatedPlaceCount, 4)
})

test('유효한 과거 방문과 미래 방문은 날짜 미지정으로 세지 않고 중복 장소의 날짜도 합쳐 판정한다', () => {
	const result = buildTravelStats(
		index,
		[
			place('past', [visit('2025-10-10')]),
			place('future', [visit('2027-01-01')]),
			place('duplicate'),
			place('duplicate', [visit('2026-03-01')]),
			place('undated'),
			place('undated'),
		],
		new Map([
			['past', 'd1'],
			['future', 'd1'],
			['duplicate', 'd2'],
		]),
		today,
	)
	assert.equal(result.visitedPlaceCount, 1)
	assert.equal(result.undatedPlaceCount, 1)
	assert.equal(result.visitedDistrictCount, 1)
})

test('미확인·시도·동 ID는 장소 수에만 포함하고 지역 수와 시도 비율에서는 제외한다', () => {
	const items = ['missing', 'province', 'town', 'unknown', 'matched'].map(id =>
		place(id, [visit('2026-01-10')]),
	)
	const result = buildTravelStats(
		index,
		items,
		new Map([
			['province', 'p1'],
			['town', 't1'],
			['unknown', 'no-such-region'],
			['matched', 'd3'],
		]),
		today,
	)
	assert.equal(result.visitedPlaceCount, 5)
	assert.equal(result.unknownRegionPlaceCount, 4)
	assert.equal(result.visitedDistrictCount, 1)
	assert.equal(result.provinceRows[0].percentage, 0)
	assert.equal(result.provinceRows[1].percentage, 100)
	assert.equal(result.provinceRows[1].visitedPlaceCount, 1)
})

test('시도 분모는 인덱스의 전체 시군구이며 방문 분포 구성비가 아니고 중복 노드도 중복 분모로 만들지 않는다', () => {
	const duplicateNodes = [...nodes, nodes[1]]
	const result = buildTravelStats(
		{ nodes: duplicateNodes, byId: index.byId },
		[place('a', [visit('2026-01-01')]), place('b', [visit('2026-02-02')])],
		new Map([
			['a', 'd1'],
			['b', 'd2'],
		]),
		today,
	)
	assert.equal(result.provinceRows[0].visitedDistrictCount, 2)
	assert.equal(result.provinceRows[0].totalDistrictCount, 2)
	assert.equal(result.provinceRows[0].percentage, 100)
	assert.equal(result.provinceRows[1].percentage, 0)
	assert.equal(result.provinceRows[2].percentage, 0)
	assert.deepEqual(result.provinceRows[0].visitedDistricts, [
		{ id: 'd2', name: '둘째 시군구' },
		{ id: 'd1', name: '첫 시군구' },
	])
	assert.deepEqual(result.provinceRows[0].unvisitedDistricts, [])
	assert.deepEqual(result.provinceRows[1].visitedDistricts, [])
	assert.deepEqual(result.provinceRows[1].unvisitedDistricts, [
		{ id: 'd3', name: '셋째 시군구' },
	])
	assert.deepEqual(result.provinceRows[2].visitedDistricts, [])
	assert.deepEqual(result.provinceRows[2].unvisitedDistricts, [])
})

test('시군구 목록은 선택 기간의 방문만 반영하고 숨긴 방문과 같은 지역의 여러 장소를 합친다', () => {
	const places = [
		place('hidden', [visit('2025-12-31', false)]),
		place('a', [visit(today), visit('2026-01-01')]),
		place('b', [visit(today)]),
		place('c'),
		place('missing', [visit(today)]),
		place('town', [visit(today)]),
	]
	const districts = new Map([
		['hidden', 'd2'],
		['a', 'd1'],
		['b', 'd1'],
		['c', 'd2'],
		['town', 't1'],
	])
	const current = buildTravelStats(index, places, districts, today)
	const previous = buildTravelStats(index, places, districts, today, 2025)
	const all = buildTravelStats(index, places, districts, today, 'all')
	const first = { id: 'd1', name: '첫 시군구' }
	const second = { id: 'd2', name: '둘째 시군구' }
	assert.equal(current.unknownRegionPlaceCount, 2)
	assert.deepEqual(current.provinceRows[0].visitedDistricts, [first])
	assert.deepEqual(current.provinceRows[0].unvisitedDistricts, [second])
	assert.deepEqual(previous.provinceRows[0].visitedDistricts, [second])
	assert.deepEqual(previous.provinceRows[0].unvisitedDistricts, [first])
	assert.deepEqual(all.provinceRows[0].visitedDistricts, [second, first])
	assert.deepEqual(all.provinceRows[0].unvisitedDistricts, [])
})

test('미방문 목록은 중복 노드와 상위 시도가 없는 시군구를 빼고 이름순으로 표시한다', () => {
	const extra = [
		...nodes,
		nodes[1],
		{ ...nodes[1], id: 'unknown', parentId: 'missing' },
	]
	const result = buildTravelStats(
		{ ...index, nodes: extra },
		[],
		new Map(),
		today,
	)
	assert.deepEqual(result.provinceRows[0].visitedDistricts, [])
	assert.deepEqual(result.provinceRows[0].unvisitedDistricts, [
		{ id: 'd2', name: '둘째 시군구' },
		{ id: 'd1', name: '첫 시군구' },
	])
})

test('주입한 기준일에 따라 새해·윤년·오늘 경계가 바뀌며 원본 장소·방문·지역 매핑을 수정하지 않는다', () => {
	const items = [
		place('a', [visit('2024-02-29'), visit('2025-12-31'), visit('2026-01-01')]),
	]
	const mapping = new Map([['a', 'd1']])
	const before = JSON.stringify({ items, nodes, mapping: [...mapping] })
	assert.equal(
		buildTravelStats(index, items, mapping, '2024-02-28').visitedPlaceCount,
		0,
	)
	assert.equal(
		buildTravelStats(index, items, mapping, '2024-02-29').visitedPlaceCount,
		1,
	)
	assert.equal(buildTravelStats(index, items, mapping, '2025-12-31').year, 2025)
	assert.equal(
		buildTravelStats(index, items, mapping, '2025-12-31').visitedPlaceCount,
		1,
	)
	assert.equal(buildTravelStats(index, items, mapping, '2026-01-01').year, 2026)
	assert.equal(
		buildTravelStats(index, items, mapping, '2026-01-01').visitedPlaceCount,
		1,
	)
	assert.equal(JSON.stringify({ items, nodes, mapping: [...mapping] }), before)
	assert.throws(
		() => buildTravelStats(index, items, mapping, '2026-02-29'),
		RangeError,
	)
})

test('실제 17개 시도·252개 시군구 카탈로그로 장소·지역·시도별 방문 범위를 집계한다', () => {
	const real = parseTravelIndex(
		JSON.parse(
			readFileSync(
				new URL('../public/travel/index.json', import.meta.url),
				'utf8',
			),
		),
	)
	const result = buildTravelStats(
		real,
		[
			place('seoul', [visit('2026-03-01')]),
			place('sokcho', [visit('2026-03-02')]),
			place('gangneung', [visit('2026-03-03')]),
		],
		new Map([
			['seoul', '11010'],
			['sokcho', '32060'],
			['gangneung', '32030'],
		]),
		today,
	)
	assert.equal(result.provinceRows.length, 17)
	assert.equal(
		result.provinceRows.reduce((n, row) => n + row.totalDistrictCount, 0),
		252,
	)
	assert.equal(result.visitedPlaceCount, 3)
	assert.equal(result.visitedDistrictCount, 3)
	assert.equal(result.unknownRegionPlaceCount, 0)
	assert.equal(
		result.provinceRows.find(row => row.provinceId === '11')?.percentage,
		4,
	)
	assert.equal(
		result.provinceRows.find(row => row.provinceId === '32')
			?.totalDistrictCount,
		18,
	)
	assert.equal(
		result.provinceRows.find(row => row.provinceId === '32')
			?.visitedDistrictCount,
		2,
	)
	assert.equal(
		result.provinceRows.find(row => row.provinceId === '32')?.percentage,
		(2 / 18) * 100,
	)
	assert.deepEqual(
		result.provinceRows.find(row => row.provinceId === '32')?.visitedDistricts,
		[
			{ id: '32030', name: '강릉시' },
			{ id: '32060', name: '속초시' },
		],
	)
	const listedIds = new Set<string>()
	for (const row of result.provinceRows) {
		assert.equal(row.visitedDistricts.length, row.visitedDistrictCount)
		const combined = [...row.visitedDistricts, ...row.unvisitedDistricts]
		assert.equal(combined.length, row.totalDistrictCount)
		for (const { id, name } of combined) {
			const region = real.byId.get(id)
			assert.equal(region?.level, 'district')
			assert.equal(region?.parentId, row.provinceId)
			assert.equal(region?.name, name)
			assert.equal(listedIds.has(id), false)
			listedIds.add(id)
		}
	}
	assert.equal(listedIds.size, 252)
})

test('같은 시군구의 여러 방문일은 각 연도에 한 번씩, 전체에도 한 번만 집계한다', () => {
	const marks = travelStatsMapVisits(index, {
		visitedDistrictIds: ['d1', 'd2'],
		visitedDistrictDates: {
			d1: [
				'2022-05-01',
				'2024-02-29',
				'2024-06-01',
				'2026-01-01',
				'2027-03-01',
			],
			d2: '2024-06-01',
		},
	})
	const places = [place('one', [visit('2024-03-04')])]
	assert.deepEqual(travelStatsYears(places, today, marks), [2026, 2024, 2022])
	for (const [year, count] of [
		[2022, 1],
		[2023, 0],
		[2024, 2],
		[2026, 1],
		['all', 2],
	] as const) {
		const stats = buildTravelStats(
			index,
			places,
			new Map([['one', 'd1']]),
			today,
			year,
			marks,
		)
		assert.equal(stats.visitedDistrictCount, count)
		assert.equal(
			stats.visitedPlaceCount,
			year === 2024 || year === 'all' ? 1 : 0,
		)
		assert.equal(stats.provinceRows[0].percentage, count * 50)
		assert.equal(stats.provinceRows[0].visitedDistricts.length, count)
		if (year === 'all') assert.equal(stats.startDate, '2022-05-01')
	}
})
