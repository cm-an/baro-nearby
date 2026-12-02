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
} from '../src/features/nearby/model/travel.ts'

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
test('읍면동만 저장하고 이름이 같은 동네도 ID로 구분하며 상위 방문 수를 집계한다', () => {
	const index = parseTravelIndex(fixture)
	let record = restoreTravelRecord(null, index.boundaryVersion).record
	record = toggleTravelVisit(record, index, 't1')
	assert.deepEqual(record.visitedTownIds, ['t1'])
	assert.equal(visitCounts(index, record.visitedTownIds).get('d2'), undefined)
	assert.equal(index.totals.get('p'), 3)
	assert.equal(visitState(1, 3), 'partial')
	record = toggleTravelVisit(record, index, 't2')
	const counts = visitCounts(index, record.visitedTownIds)
	assert.equal(visitState(counts.get('d1')!, index.totals.get('d1')!), 'all')
	assert.equal(visitState(counts.get('p')!, index.totals.get('p')!), 'partial')
	assert.throws(() => toggleTravelVisit(record, index, 'd1'))
	assert.throws(() => toggleTravelVisit(record, index, 'missing'))
})
test('방문 해제·재접속을 보존하고 모르는 ID는 지우지 않되 집계에서 제외한다', () => {
	const index = parseTravelIndex(fixture)
	const initial = {
		version: 1 as const,
		boundaryVersion: index.boundaryVersion,
		visitedTownIds: ['t1', 'unknown'],
	}
	const next = toggleTravelVisit(initial, index, 't1')
	assert.deepEqual(next.visitedTownIds, ['unknown'])
	assert.deepEqual(
		restoreTravelRecord(JSON.stringify(next), index.boundaryVersion).record,
		next,
	)
	assert.equal(visitCounts(index, next.visitedTownIds).size, 0)
	assert.deepEqual(initial.visitedTownIds, ['t1', 'unknown'])
	assert.equal(visitCounts(index, ['t1', 't1', 't2', 't3', 'p']).get('p'), 3)
	assert.equal(visitState(0, 0), 'none')
})
test('손상·미지원 저장값과 경계 기준 불일치가 원본 덮어쓰기로 이어지지 않게 한다', () => {
	for (const raw of [
		'{broken',
		'{"version":2}',
		'{"version":1,"boundaryVersion":"test-2025","visitedTownIds":[null]}',
	])
		assert.equal(restoreTravelRecord(raw, 'test-2025').readOnly, true)
	const old = restoreTravelRecord(
		'{"version":1,"boundaryVersion":"old","visitedTownIds":["t1"]}',
		'test-2025',
	)
	assert.equal(old.readOnly, true)
	assert.deepEqual(old.record.visitedTownIds, ['t1'])
	assert.throws(() =>
		toggleTravelVisit(old.record, parseTravelIndex(fixture), 't1'),
	)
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
	const features = ['t1', 't2'].map(id => ({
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
			loadTravelGeometry(index, 'd1', new AbortController().signal),
		)
		await assert.rejects(
			loadTravelGeometry(index, 'd1', new AbortController().signal),
		)
		assert.equal(
			(await loadTravelGeometry(index, 'd1', new AbortController().signal))
				.length,
			2,
		)
		await loadTravelGeometry(index, 'd1', new AbortController().signal)
		assert.equal(calls, 3)
	} finally {
		globalThis.fetch = original
	}
})
