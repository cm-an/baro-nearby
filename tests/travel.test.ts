import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
	parseTravelIndex,
	parseTravelGeometry,
	restoreTravelRecord,
	toggleTravelVisit,
	visitCounts,
	visitState,
	regionBounds,
	loadTravelGeometry,
	canSelectTravelRegion,
	travelZoomRange,
	travelPinchZoom,
} from '../src/features/nearby/model/travel.ts'

test('자동 맞춤 배율을 기준으로 수동 줌 범위를 제한하고 전체 한계를 넘지 않는다', () => {
	assert.deepEqual(travelZoomRange(7.25), { minZoom: 6.25, maxZoom: 9.25 })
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

test('시도 내부에서도 다른 시도로 이동하고 현재 단계 밖 시군구와 읍면동은 선택하지 않는다', () => {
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
	assert.equal(canSelectTravelRegion(index.byId.get('32060'), '31'), false)
	assert.equal(canSelectTravelRegion(index.byId.get('32060'), null), false)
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
