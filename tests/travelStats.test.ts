import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildTravelStats } from '../src/features/nearby/model/travelStats.ts'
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
})
