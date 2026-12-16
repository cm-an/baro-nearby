import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
	AccountTravelStore,
	TravelApiError,
	createTravelApiClient,
	readAccountCache,
	fetchCloudSnapshot,
	type TravelApi,
} from '../src/features/nearby/model/travelCloud.ts'
import {
	parseTravelIndex,
	toggleTravelMapVisit,
	type TravelRecord,
} from '../src/features/nearby/model/travel.ts'
import {
	type TravelPlace,
	type TravelVisit,
	serializeTravelPlaces,
} from '../src/features/nearby/model/travelPlaces.ts'

const index = parseTravelIndex(
	JSON.parse(
		readFileSync(
			new URL('../public/travel/index.json', import.meta.url),
			'utf8',
		),
	),
)
const emptyRecord = (): TravelRecord => ({
	version: 2,
	boundaryVersion: index.boundaryVersion,
	visitedDistrictIds: [],
})
const place: TravelPlace = {
	id: 'trip-a',
	name: '속초 여행',
	address: '강원특별자치도 속초시',
	lat: 38.2,
	lng: 128.6,
	note: '바다 산책',
}
const visit: TravelVisit = {
	id: 'visit-a',
	date: '2026-12-01',
	note: '첫 방문',
	inTimeline: false,
}
function memory() {
	const rows = new Map<string, string>()
	return {
		rows,
		getItem: (key: string) => rows.get(key) ?? null,
		setItem: (key: string, value: string) => {
			rows.set(key, value)
		},
	}
}
function fixture({ legacy = false, conditionalWrites = true } = {}) {
	const users = new Map<
		string,
		{
			places: Map<string, TravelPlace>
			regions: Map<
				string,
				{
					regionId: string
					visited: boolean
					visitedOn?: string | null
					visitedDates?: string[]
					color: string | null
				}
			>
		}
	>()
	const user = (id: string) => {
		if (!users.has(id)) users.set(id, { places: new Map(), regions: new Map() })
		return users.get(id)!
	}
	const calls: { owner: string; route: string; method: string }[] = []
	let fail: ((route: string, method: string) => boolean) | null = null
	let concurrentVisits = 0,
		peakVisits = 0
	const fetcher: typeof fetch = async (input, init) => {
		const url = new URL(String(input)),
			headers = new Headers(init?.headers)
		const owner = headers.get('authorization')?.replace('Bearer ', '') || ''
		assert.equal(headers.get('apikey'), 'test-public-key')
		const state = user(owner),
			method = init?.method || 'GET'
		const route = url.pathname.replace('/functions/v1/travel-api', '')
		calls.push({ owner, route, method })
		if (fail?.(route, method))
			return Response.json({ error: { message: '연결 실패' } }, { status: 503 })
		let body = init?.body ? JSON.parse(String(init.body)) : null
		if (body) assert.equal('user_id' in body, false)
		function guard(current: Record<string, unknown>) {
			if (!conditionalWrites)
				return Response.json(
					{
						error: {
							code: 'INVALID_INPUT',
							message: '지원하지 않는 expected 필드',
						},
					},
					{ status: 400 },
				)
			const { expected, ...patch } = body || {}
			if (!expected)
				return Response.json(
					{
						error: {
							code: 'PRECONDITION_REQUIRED',
							message: '원본 비교가 필요해요.',
						},
					},
					{ status: 428 },
				)
			assert.deepEqual(Object.keys(expected).sort(), Object.keys(patch).sort())
			const location = ['address', 'lat', 'lng']
			const hasLocation = location.some(key => key in patch)
			const locationMatches =
				!hasLocation ||
				location.every(key => current[key] === expected[key]) ||
				location.every(key => current[key] === patch[key])
			const dates =
				current.visitedDates || (current.visitedOn ? [current.visitedOn] : [])
			const visitMatches =
				!('visited' in patch) ||
				[expected, patch].some(
					row =>
						current.visited === row.visited &&
						('visitedDates' in row
							? JSON.stringify(dates) === JSON.stringify(row.visitedDates)
							: Array.isArray(dates) &&
								dates.length <= 1 &&
								current.visitedOn === row.visitedOn),
				)
			const mismatch =
				!locationMatches ||
				!visitMatches ||
				Object.keys(patch).some(
					key =>
						key !== 'visitedDates' &&
						current[key] !== expected[key] &&
						current[key] !== patch[key],
				)
			if (mismatch)
				return Response.json(
					{
						error: {
							code: 'WRITE_CONFLICT',
							message: '다른 기기에서 같은 내용을 수정했어요.',
						},
					},
					{ status: 409 },
				)
			body = patch
			return null
		}
		const parts = route.split('/').filter(Boolean),
			id = parts[1],
			visitId = parts[3]
		const notFound = () =>
			Response.json({ error: { message: '없음' } }, { status: 404 })
		const conflict = () =>
			Response.json({ error: { message: '중복' } }, { status: 409 })
		if (route === '/travel-snapshot') {
			if (legacy)
				return Response.json(
					{ error: { code: 'NOT_FOUND', message: '경로 없음' } },
					{ status: 404 },
				)
			const all = [...state.places.values()].sort((a, b) =>
				a.id.localeCompare(b.id),
			)
			const offset = Number(url.searchParams.get('offset') || 0),
				limit = Number(url.searchParams.get('limit') || 50)
			return Response.json({
				data: {
					places: all.slice(offset, offset + limit).map(p => ({
						...p,
						visits: p.visits || [],
					})),
					regions: [...state.regions.values()],
				},
				pagination: { total: all.length, offset, limit },
			})
		}
		if (parts[0] === 'regions') {
			if (method === 'GET')
				return Response.json({ data: [...state.regions.values()] })
			const current = {
				regionId: id,
				visited: false,
				visitedOn: null,
				color: null,
				...state.regions.get(id),
			}
			if (method === 'DELETE') {
				body = { visited: false, color: null, expected: body?.expected }
				const rejected = guard(current)
				if (rejected) return rejected
				state.regions.delete(id)
				return new Response(null, { status: 204 })
			}
			const rejected = guard(current)
			if (rejected) return rejected
			const next = { ...current, ...body }
			if ('visitedDates' in body)
				next.visitedOn = body.visitedDates.at(-1) ?? null
			else if ('visitedOn' in body && current.visitedDates)
				next.visitedDates = body.visitedOn ? [body.visitedOn] : []
			if (!next.visited && !next.color) state.regions.delete(id)
			else state.regions.set(id, next)
			return Response.json({ data: next })
		}
		if (!id && method === 'GET') {
			const all = [...state.places.values()]
				.sort((a, b) => a.id.localeCompare(b.id))
				.map(p => ({ ...p, visits: undefined }))
			const offset = Number(url.searchParams.get('offset') || 0),
				limit = Number(url.searchParams.get('limit') || 20)
			return Response.json({
				data: all.slice(offset, offset + limit),
				pagination: { total: all.length, offset, limit },
			})
		}
		const item = state.places.get(id || body?.id)
		if (parts[2] === 'visits') {
			if (!item) return notFound()
			const visits = item.visits || []
			const current = visits.find(v => v.id === (visitId || body?.id))
			if (method === 'GET') {
				concurrentVisits++
				peakVisits = Math.max(peakVisits, concurrentVisits)
				await new Promise<void>(resolve => queueMicrotask(resolve))
				concurrentVisits--
				return visitId && !current
					? notFound()
					: Response.json({ data: visitId ? current : visits })
			}
			if (method === 'DELETE') {
				if (!current) return notFound()
				item.visits = visits.filter(v => v.id !== visitId)
				return new Response(null, { status: 204 })
			}
			if (method === 'POST' && current) return conflict()
			if (method === 'PATCH' && !current) return notFound()
			if (method === 'PATCH') {
				const rejected = guard({
					...current,
					inTimeline: current?.inTimeline !== false,
				})
				if (rejected) return rejected
			}
			const next = { ...current, ...body, id: visitId || body.id }
			item.visits = [next, ...visits.filter(v => v.id !== next.id)]
			return Response.json({ data: next })
		}
		if (method === 'GET')
			return item
				? Response.json({ data: { ...item, visits: undefined } })
				: notFound()
		if (method === 'DELETE') {
			if (!item) return notFound()
			state.places.delete(id)
			return new Response(null, { status: 204 })
		}
		if (method === 'POST' && item) return conflict()
		if (method === 'PATCH' && !item) return notFound()
		if (method === 'PATCH') {
			const rejected = guard(item!)
			if (rejected) return rejected
		}
		const next = { ...item, ...body, id: id || body.id }
		state.places.set(next.id, next)
		return Response.json({ data: { ...next, visits: undefined } })
	}
	const api = (owner: string) =>
		createTravelApiClient(
			'https://example.supabase.co/functions/v1/travel-api',
			'test-public-key',
			async () => owner,
			fetcher,
		)
	return {
		user,
		calls,
		api,
		fetcher,
		fail(value: typeof fail) {
			fail = value
		},
		peak: () => peakVisits,
	}
}

type SnapshotResponse = {
	data: {
		places: TravelPlace[]
		regions: {
			regionId: string
			visited: boolean
			visitedOn?: string | null
			visitedDates?: string[]
			color: 'red' | null
		}[]
	}
	pagination: { total: number; offset: number; limit: number }
}
function seedPlaces(f: ReturnType<typeof fixture>, count: number) {
	for (let i = 0; i < count; i++) {
		const id = `saved-${String(i).padStart(3, '0')}`
		f.user('a').places.set(id, {
			...place,
			id,
			visits: [{ ...visit }, { ...visit, id: 'visit-b', inTimeline: true }],
		})
	}
}
function snapshotApi(
	f: ReturnType<typeof fixture>,
	transform: (page: SnapshotResponse) => unknown,
) {
	return createTravelApiClient(
		'https://example.supabase.co/functions/v1/travel-api',
		'test-public-key',
		async () => 'a',
		async (input, init) => {
			const response = await f.fetcher(input, init)
			return new URL(String(input)).pathname.endsWith('/travel-snapshot') &&
				response.ok
				? Response.json(transform(await response.json()))
				: response
		},
	)
}

test('0·1·50·51·200곳을 1·1·1·2·4번 조회하고 개별 방문 조회 없이 모든 방문과 지역을 유지한다', async t => {
	for (const [count, expected] of [
		[0, 1],
		[1, 1],
		[50, 1],
		[51, 2],
		[200, 4],
	]) {
		await t.test(`${count}곳`, async () => {
			const f = fixture()
			seedPlaces(f, count)
			f.user('a').regions.set('32060', {
				regionId: '32060',
				visited: true,
				visitedOn: '2024-02-29',
				color: 'red',
			})
			if (count) {
				const last = [...f.user('a').places.values()].at(-1)!
				last.visits = Array.from({ length: 100 }, (_, i) => ({
					...visit,
					id: `visit-${i}`,
					inTimeline: i % 2 === 0,
				}))
			}
			const snapshot = await fetchCloudSnapshot(
				f.api('a'),
				index,
				new AbortController().signal,
			)
			assert.equal(f.calls.length, expected)
			assert.ok(f.calls.every(c => c.route === '/travel-snapshot'))
			assert.deepEqual(snapshot.items, [...f.user('a').places.values()])
			assert.deepEqual(snapshot.record.visitedDistrictIds, ['32060'])
			assert.deepEqual(snapshot.record.visitedDistrictDates, {
				'32060': '2024-02-29',
			})
			assert.deepEqual(snapshot.record.regionColors, { '32060': 'red' })
		})
	}
})

test('손상·누락·중복·페이지 불일치 응답은 기존 계정 캐시를 보존하며 읽기 전용으로 실패한다', async t => {
	const corruptions: [string, (page: SnapshotResponse) => unknown][] = [
		['응답 누락', () => null],
		['장소 배열 누락', page => ({ ...page, data: { regions: [] } })],
		[
			'지역 배열 누락',
			page => ({ ...page, data: { places: page.data.places } }),
		],
		[
			'total 문자열',
			page => ({ ...page, pagination: { ...page.pagination, total: '51' } }),
		],
		[
			'total 음수',
			page => ({ ...page, pagination: { ...page.pagination, total: -1 } }),
		],
		[
			'total 200 초과',
			page => ({ ...page, pagination: { ...page.pagination, total: 201 } }),
		],
		[
			'잘못된 offset',
			page => ({ ...page, pagination: { ...page.pagination, offset: 1 } }),
		],
		[
			'잘못된 limit',
			page => ({ ...page, pagination: { ...page.pagination, limit: 100 } }),
		],
		[
			'잘린 페이지',
			page => ({
				...page,
				data: { ...page.data, places: page.data.places.slice(1) },
			}),
		],
		[
			'페이지 개수 초과',
			page => ({
				...page,
				data: { ...page.data, places: [...page.data.places, place] },
			}),
		],
		[
			'방문 배열 누락',
			page => {
				delete page.data.places[0].visits
				return page
			},
		],
		[
			'방문 배열 손상',
			page => ({
				...page,
				data: {
					...page.data,
					places: [{ ...place, visits: null }, ...page.data.places.slice(1)],
				},
			}),
		],
		[
			'장소당 방문 100 초과',
			page => {
				page.data.places[0].visits = Array.from({ length: 101 }, (_, i) => ({
					...visit,
					id: `visit-${i}`,
				}))
				return page
			},
		],
		[
			'방문 중복',
			page => {
				page.data.places[0].visits = [visit, visit]
				return page
			},
		],
		[
			'방문 날짜 손상',
			page => {
				page.data.places[0].visits = [{ ...visit, date: '2026-02-30' }]
				return page
			},
		],
		[
			'장소 좌표 손상',
			page => {
				page.data.places[0].lat = 999
				return page
			},
		],
		[
			'한 페이지 장소 중복',
			page => {
				page.data.places[1] = page.data.places[0]
				return page
			},
		],
		[
			'페이지 간 장소 중복',
			page => {
				if (page.pagination.offset) page.data.places[0].id = 'saved-000'
				return page
			},
		],
		[
			'페이지 간 total 변경',
			page => {
				if (page.pagination.offset) page.pagination.total = 52
				return page
			},
		],
		[
			'페이지 간 지역 변경',
			page => {
				if (page.pagination.offset)
					page.data.regions = [
						{ regionId: '32060', visited: true, color: null },
					]
				return page
			},
		],
		[
			'페이지 간 방문 날짜 변경',
			page => {
				page.data.regions = [
					{
						regionId: '32060',
						visited: true,
						visitedOn: page.pagination.offset ? '2026-01-01' : '2025-12-31',
						color: null,
					},
				]
				return page
			},
		],
		[
			'페이지 사이에 마지막 방문 날짜만 같은 경우',
			page => {
				page.data.regions = [
					{
						regionId: '32060',
						visited: true,
						visitedOn: '2025-12-31',
						visitedDates: [
							page.pagination.offset ? '2024-02-29' : '2024-02-28',
							'2025-12-31',
						],
						color: null,
					},
				]
				return page
			},
		],
		[
			'존재하지 않는 지역 방문일',
			page => {
				page.data.regions = [
					{
						regionId: '32060',
						visited: true,
						visitedOn: '2025-02-29',
						color: null,
					},
				]
				return page
			},
		],
		[
			'미방문 지역에 연결된 날짜',
			page => {
				page.data.regions = [
					{
						regionId: '32060',
						visited: false,
						visitedOn: '2026-01-01',
						color: 'red',
					},
				]
				return page
			},
		],
		[
			'지역 행 누락',
			page => ({ ...page, data: { ...page.data, regions: [null] } }),
		],
		[
			'지역 중복',
			page => ({
				...page,
				data: {
					...page.data,
					regions: Array(2).fill({
						regionId: '32060',
						visited: true,
						color: null,
					}),
				},
			}),
		],
		[
			'지역 한도 초과',
			page => ({
				...page,
				data: {
					...page.data,
					regions: Array(1001).fill({
						regionId: '32060',
						visited: true,
						color: null,
					}),
				},
			}),
		],
	]
	for (const [name, corrupt] of corruptions) {
		await t.test(name, async () => {
			const f = fixture(),
				storage = memory()
			f.user('a').places.set(place.id, { ...place, visits: [visit] })
			const initial = new AccountTravelStore('a', index, f.api('a'), storage)
			await initial.refresh()
			const cache = storage.getItem('baro.travel-account.v1.a')
			f.user('a').places.clear()
			seedPlaces(f, 51)
			const store = new AccountTravelStore(
				'a',
				index,
				snapshotApi(f, corrupt),
				storage,
			)
			await store.refresh()
			assert.equal(store.getSnapshot().connected, false)
			assert.ok(store.getSnapshot().error)
			assert.deepEqual(store.getSnapshot().items, initial.getSnapshot().items)
			assert.equal(storage.getItem('baro.travel-account.v1.a'), cache)
			assert.ok(await store.savePlace({ ...place, note: '보내지 않는 변경' }))
			assert.ok(
				f.calls.every(
					c => c.route === '/travel-snapshot' && c.method === 'GET',
				),
			)
		})
	}
})

test('지역 객체 필드·배열 순서가 달라도 의미가 같은 페이지는 보존한다', async () => {
	const f = fixture()
	seedPlaces(f, 51)
	f.user('a').regions.set('32060', {
		regionId: '32060',
		visited: true,
		color: null,
	})
	f.user('a').regions.set('11', {
		regionId: '11',
		visited: false,
		color: 'red',
	})
	const snapshot = await fetchCloudSnapshot(
		snapshotApi(f, page => {
			if (page.pagination.offset)
				page.data.regions = page.data.regions
					.reverse()
					.map(({ color, visited, regionId }) => ({ color, visited, regionId }))
			return page
		}),
		index,
		new AbortController().signal,
	)
	assert.equal(snapshot.items.length, 51)
	assert.deepEqual(snapshot.record.visitedDistrictIds, ['32060'])
	assert.deepEqual(snapshot.record.regionColors, { '11': 'red' })
})

test('401·403·429·5xx·일반 404·네트워크·JSON 오류는 구 API로 재시도하지 않는다', async t => {
	const failures: [string, () => Response | Promise<Response>][] = [
		...[401, 403, 429, 500, 503].map(
			status =>
				[
					String(status),
					() =>
						Response.json(
							{ error: { code: 'NOT_FOUND', message: '실패' } },
							{ status },
						),
				] as [string, () => Response],
		),
		[
			'404 without code',
			() => Response.json({ error: { message: '없음' } }, { status: 404 }),
		],
		[
			'404 other code',
			() =>
				Response.json({ error: { code: 'PLACE_NOT_FOUND' } }, { status: 404 }),
		],
		['network', () => Promise.reject(new TypeError('network failure'))],
		[
			'JSON',
			() =>
				new Response('{broken', {
					headers: { 'content-type': 'application/json' },
				}),
		],
	]
	for (const [name, response] of failures) {
		await t.test(name, async () => {
			const paths: string[] = []
			const api = createTravelApiClient(
				'https://example.test',
				'public',
				async () => 'a',
				async input => {
					paths.push(new URL(String(input)).pathname)
					return response()
				},
			)
			await assert.rejects(
				fetchCloudSnapshot(api, index, new AbortController().signal),
			)
			assert.deepEqual(paths, ['/travel-snapshot'])
		})
	}
})

test('첫 페이지 이후 404 NOT_FOUND 또는 실패·중단이 나도 구 API 재시도와 부분 캐시 저장을 하지 않는다', async t => {
	for (const kind of ['not-found', 'server', 'network', 'abort']) {
		await t.test(kind, async () => {
			const f = fixture(),
				storage = memory(),
				controller = new AbortController()
			f.user('a').places.set(place.id, { ...place, visits: [visit] })
			const initial = new AccountTravelStore('a', index, f.api('a'), storage)
			await initial.refresh()
			const cache = storage.getItem('baro.travel-account.v1.a')
			f.user('a').places.clear()
			seedPlaces(f, 51)
			let secondStarted = false
			const api = createTravelApiClient(
				'https://example.supabase.co/functions/v1/travel-api',
				'test-public-key',
				async () => 'a',
				async (input, init) => {
					if (new URL(String(input)).searchParams.get('offset') === '50') {
						secondStarted = true
						if (kind === 'network') throw new TypeError('network failure')
						if (kind === 'abort') {
							controller.abort()
							// Return a complete response even when a transport ignores cancellation.
							return f.fetcher(input, init)
						}
						return Response.json(
							{ error: { code: 'NOT_FOUND' } },
							{ status: kind === 'not-found' ? 404 : 503 },
						)
					}
					return f.fetcher(input, init)
				},
			)
			// AccountTravelStore owns its AbortController; route its signal through
			// this external cancellation as well, like the real client transport.
			const cancellable: TravelApi = {
				request: (path, method, body, signal) =>
					api.request(
						path,
						method,
						body,
						AbortSignal.any([controller.signal, ...(signal ? [signal] : [])]),
					),
			}
			const store = new AccountTravelStore('a', index, cancellable, storage)
			await store.refresh()
			assert.equal(secondStarted, true)
			assert.equal(store.getSnapshot().connected, false)
			assert.deepEqual(store.getSnapshot().items, initial.getSnapshot().items)
			assert.equal(storage.getItem('baro.travel-account.v1.a'), cache)
			assert.ok(f.calls.every(c => c.route === '/travel-snapshot'))
		})
	}
})

test('오류 코드를 보존하며 취소된 미지원 요청은 fallback capability를 기억하지 않는다', async () => {
	const f = fixture({ legacy: true }),
		controller = new AbortController()
	let cancel = true
	const api = createTravelApiClient(
		'https://example.supabase.co/functions/v1/travel-api',
		'test-public-key',
		async () => 'a',
		async (input, init) => {
			const response = await f.fetcher(input, init)
			if (cancel) controller.abort()
			return response
		},
	)
	await assert.rejects(fetchCloudSnapshot(api, index, controller.signal), {
		name: 'AbortError',
	})
	cancel = false
	await fetchCloudSnapshot(api, index, new AbortController().signal)
	assert.equal(f.calls.filter(c => c.route === '/travel-snapshot').length, 2)
	await assert.rejects(
		api.request('/travel-snapshot'),
		error =>
			error instanceof TravelApiError &&
			error.status === 404 &&
			error.code === 'NOT_FOUND',
	)
})

test('로그인 계정별 캐시를 분리하고 손상·다른 계정·다른 경계 캐시는 서버로 업로드하지 않는다', async () => {
	const storage = memory(),
		f = fixture()
	f.user('a').places.set(place.id, { ...place, visits: [visit] })
	const a = new AccountTravelStore('a', index, f.api('a'), storage)
	await a.refresh()
	assert.equal(a.getSnapshot().items.length, 1)
	assert.equal(
		readAccountCache(storage, 'a', index)?.items[0].visits?.[0].inTimeline,
		false,
	)
	assert.equal(
		new AccountTravelStore('b', index, f.api('b'), storage).getSnapshot().items
			.length,
		0,
	)
	storage.setItem(
		'baro.travel-account.v1.b',
		storage.getItem('baro.travel-account.v1.a')!,
	)
	assert.equal(readAccountCache(storage, 'b', index), null)
	storage.setItem('baro.travel-account.v1.a', '{bad')
	assert.equal(readAccountCache(storage, 'a', index), null)
	assert.equal(f.calls.filter(c => c.method !== 'GET').length, 0)
})

test('다른 기기에서 추가·수정·삭제한 장소·방문·지역 설정을 다시 불러오고 캐시 삭제를 서버 삭제로 해석하지 않는다', async () => {
	const f = fixture(),
		first = new AccountTravelStore('a', index, f.api('a'), memory()),
		second = new AccountTravelStore('a', index, f.api('a'), memory())
	await Promise.all([first.refresh(), second.refresh()])
	assert.equal(await first.savePlace(place, visit), null)
	assert.equal(
		await first.saveRecord({
			...emptyRecord(),
			visitedDistrictIds: ['32060'],
			regionColors: { '32': 'red' },
		}),
		null,
	)
	await second.refresh()
	assert.equal(second.getSnapshot().items[0].note, place.note)
	assert.equal(second.getSnapshot().items[0].visits?.[0].inTimeline, false)
	assert.deepEqual(second.getSnapshot().record.visitedDistrictIds, ['32060'])
	assert.equal(second.getSnapshot().record.visitedDistrictDates, undefined)
	assert.equal(second.getSnapshot().record.regionColors?.['32'], 'red')
	assert.equal(
		await second.savePlace({ ...place, note: '다른 기기 메모' }),
		null,
	)
	assert.equal(await second.removeVisit(place.id, visit.id), null)
	await first.refresh()
	assert.equal(first.getSnapshot().items[0].note, '다른 기기 메모')
	assert.equal(first.getSnapshot().items[0].visits?.length, 0)
	assert.equal(await second.removePlace(place.id), null)
	await first.refresh()
	assert.equal(first.getSnapshot().items.length, 0)
	assert.equal(f.user('b').places.size, 0)
})

// Two independent account stores intentionally keep their form-open snapshots.
// The shared fixture applies PATCH atomically, as the existing backend does.
async function editingPair(options: { conditionalWrites?: boolean } = {}) {
	const f = fixture(options)
	f.user('a').places.set(place.id, { ...place, visits: [{ ...visit }] })
	const requests: { path: string; method: string; body: unknown }[] = []
	const api = (): TravelApi => {
		const inner = f.api('a')
		return {
			request(path, method = 'GET', body, signal) {
				requests.push({ path, method, body: structuredClone(body) })
				return inner.request(path, method, body, signal)
			},
		}
	}
	const first = new AccountTravelStore('a', index, api(), memory())
	const second = new AccountTravelStore('a', index, api(), memory())
	await Promise.all([first.refresh(), second.refresh()])
	requests.length = 0
	return { f, first, second, requests }
}

test('계정 충돌: 같은 장소·방문 메모의 오래된 편집은 먼저 저장된 내용을 덮지 않는다', async t => {
	for (const kind of ['place', 'visit'] as const) {
		await t.test(kind, async () => {
			const { f, first, second, requests } = await editingPair()
			const original = structuredClone(second.getSnapshot().items[0])
			const baseVisit = original.visits![0]
			const write = (store: AccountTravelStore, note: string) =>
				kind === 'place'
					? store.savePlace({ ...original, note }, undefined, original)
					: store.saveVisit(place.id, { ...baseVisit, note }, baseVisit)
			assert.equal(await write(first, 'A 기기 먼저 저장'), null)
			const error = await write(second, 'B 기기 충돌 입력')
			assert.match(error || '', /다른 기기|충돌/)
			const saved = f.user('a').places.get(place.id)!
			assert.equal(
				kind === 'place' ? saved.note : saved.visits![0].note,
				'A 기기 먼저 저장',
			)
			assert.equal(second.getSnapshot().connected, true)
			assert.equal(second.getSnapshot().busy, false)
			assert.equal(
				kind === 'place'
					? second.getSnapshot().items[0].note
					: second.getSnapshot().items[0].visits![0].note,
				kind === 'place' ? original.note : baseVisit.note,
			)
			const afterConflict = requests.length
			await second.refresh()
			assert.ok(
				requests
					.slice(afterConflict)
					.every(request => request.method === 'GET'),
			)
			assert.match(
				(await write(second, 'B 기기 충돌 입력')) || '',
				/다른 기기|충돌/,
			)
			const latest = structuredClone(second.getSnapshot().items[0])
			assert.equal(
				kind === 'place'
					? await second.savePlace(
							{ ...latest, note: '최신 확인 후 새 입력' },
							undefined,
							latest,
						)
					: await second.saveVisit(
							place.id,
							{ ...latest.visits![0], note: '최신 확인 후 새 입력' },
							latest.visits![0],
						),
				null,
			)
			const final = f.user('a').places.get(place.id)!
			assert.equal(
				kind === 'place' ? final.note : final.visits![0].note,
				'최신 확인 후 새 입력',
			)
		})
	}
})

test('계정 충돌: 한 필드가 충돌하면 같은 요청의 다른 변경도 일부 저장하지 않는다', async t => {
	for (const kind of ['place', 'visit'] as const) {
		await t.test(kind, async () => {
			const { f, first, second } = await editingPair()
			const original = structuredClone(second.getSnapshot().items[0])
			const baseline = original.visits![0]
			if (kind === 'place') {
				assert.equal(
					await first.savePlace(
						{ ...original, note: '먼저 쓴 메모' },
						undefined,
						original,
					),
					null,
				)
				assert.ok(
					await second.savePlace(
						{ ...original, name: '저장되면 안 되는 이름', note: '충돌 메모' },
						undefined,
						original,
					),
				)
				assert.equal(f.user('a').places.get(place.id)?.name, original.name)
				assert.equal(f.user('a').places.get(place.id)?.note, '먼저 쓴 메모')
			} else {
				assert.equal(
					await first.saveVisit(
						place.id,
						{ ...baseline, note: '먼저 쓴 방문 메모' },
						baseline,
					),
					null,
				)
				assert.ok(
					await second.saveVisit(
						place.id,
						{
							...baseline,
							date: '2026-12-02',
							note: '충돌 방문 메모',
							inTimeline: true,
						},
						baseline,
					),
				)
				assert.deepEqual(f.user('a').places.get(place.id)?.visits?.[0], {
					...baseline,
					note: '먼저 쓴 방문 메모',
				})
			}
		})
	}
})

test('계정 충돌: 같은 목표 값의 재시도는 멱등 성공하고 빈 메모 원본도 조건에 포함한다', async () => {
	const { f, first, second, requests } = await editingPair()
	const original = structuredClone(second.getSnapshot().items[0])
	assert.equal(
		await first.savePlace({ ...original, note: '' }, undefined, original),
		null,
	)
	assert.equal(
		await second.savePlace({ ...original, note: '' }, undefined, original),
		null,
	)
	await first.refresh()
	await second.refresh()
	const empty = structuredClone(first.getSnapshot().items[0])
	assert.equal(
		await first.savePlace({ ...empty, note: '빈 값 이후 A' }, undefined, empty),
		null,
	)
	assert.ok(
		await second.savePlace(
			{ ...empty, note: '빈 값 이후 B' },
			undefined,
			empty,
		),
	)
	assert.deepEqual((requests.at(-1)!.body as { expected: unknown }).expected, {
		note: '',
	})
	assert.equal(f.user('a').places.get(place.id)?.note, '빈 값 이후 A')
})

test('계정 충돌: 주소·좌표의 일부가 겹쳐도 다른 위치 선택은 하나의 필드로 충돌한다', async () => {
	const { f, first, second } = await editingPair()
	const original = structuredClone(second.getSnapshot().items[0])
	const a = { ...original, address: '겹치는 주소', lng: 129 }
	const b = { ...a, lat: 39 }
	assert.equal(await first.savePlace(a, undefined, original), null)
	assert.ok(await second.savePlace(b, undefined, original))
	assert.deepEqual(f.user('a').places.get(place.id), {
		...a,
		visits: original.visits,
	})
	// The whole desired location already present is a safe repeat of the same choice.
	assert.equal(await second.savePlace(a, undefined, original), null)
})

test('계정 충돌: 구 API가 expected를 거절하면 보호 없는 PATCH로 전환하지 않는다', async t => {
	for (const kind of ['place', 'visit', 'region'] as const) {
		await t.test(kind, async () => {
			const { f, second, requests } = await editingPair({
				conditionalWrites: false,
			})
			const original = structuredClone(second.getSnapshot().items[0])
			const error =
				kind === 'place'
					? await second.savePlace(
							{ ...original, note: '구 API에 보내지 않음' },
							undefined,
							original,
						)
					: kind === 'visit'
						? await second.saveVisit(
								place.id,
								{ ...visit, note: '구 API에 보내지 않음' },
								visit,
							)
						: await second.saveRecord(
								toggleTravelMapVisit(
									second.getSnapshot().record,
									index,
									'32060',
								),
							)
			assert.ok(error)
			assert.equal(
				requests.filter(request => request.method !== 'GET').length,
				1,
			)
			assert.equal(f.user('a').places.get(place.id)?.note, original.note)
			assert.equal(
				f.user('a').places.get(place.id)?.visits?.[0].note,
				visit.note,
			)
			assert.equal(f.user('a').regions.size, 0)
		})
	}
})

test('계정 충돌: 같은 지역의 방문·색상은 독립 병합하고 초기화도 조건부 PUT으로 처리한다', async () => {
	const { f, first, second, requests } = await editingPair()
	const initial = structuredClone(second.getSnapshot().record)
	assert.equal(
		await first.saveRecord({
			...initial,
			visitedDistrictIds: ['32060'],
			visitedDistrictDates: { '32060': '2025-12-31' },
		}),
		null,
	)
	assert.equal(
		await second.saveRecord({ ...initial, regionColors: { '32060': 'red' } }),
		null,
	)
	assert.deepEqual(f.user('a').regions.get('32060'), {
		regionId: '32060',
		visited: true,
		visitedOn: '2025-12-31',
		color: 'red',
	})
	assert.ok(second.getSnapshot().record.visitedDistrictIds.includes('32060'))
	assert.deepEqual(second.getSnapshot().record.visitedDistrictDates, {
		'32060': '2025-12-31',
	})
	assert.equal(second.getSnapshot().record.regionColors?.['32060'], 'red')
	const writes = requests.filter(request => request.method !== 'GET')
	assert.deepEqual(
		writes.map(request => request.body),
		[
			{
				visited: true,
				visitedOn: '2025-12-31',
				expected: { visited: false, visitedOn: null },
			},
			{ color: 'red', expected: { color: null } },
		],
	)
	requests.length = 0
	assert.equal(
		await second.saveRecord({
			...second.getSnapshot().record,
			visitedDistrictIds: [],
			regionColors: {},
		}),
		null,
	)
	assert.equal(f.user('a').regions.has('32060'), false)
	assert.deepEqual(requests, [
		{
			path: '/regions/32060',
			method: 'PUT',
			body: {
				visited: false,
				visitedOn: null,
				color: null,
				expected: { visited: true, visitedOn: '2025-12-31', color: 'red' },
			},
		},
	])
})

const districtRecord = (dates: string | string[]): TravelRecord => ({
	...emptyRecord(),
	visitedDistrictIds: ['32060'],
	visitedDistrictDates: { '32060': dates },
})

test('계정의 재방문 날짜를 캐시하고 한 번만 남긴 뒤 날짜 추가·전체 해제도 목록 단위로 보호한다', async () => {
	const { f, first, requests } = await editingPair()
	const storage = memory()
	const second = new AccountTravelStore('a', index, f.api('a'), storage)
	const dates = ['2024-02-29', '2025-12-31']
	assert.equal(await first.saveRecord(districtRecord(dates)), null)
	assert.deepEqual(requests.at(-1)?.body, {
		visited: true,
		visitedDates: dates,
		expected: { visited: false, visitedDates: [] },
	})
	await second.refresh()
	assert.deepEqual(second.getSnapshot().record, districtRecord(dates))
	assert.deepEqual(
		readAccountCache(storage, 'a', index)?.record,
		districtRecord(dates),
	)
	assert.equal(await first.saveRecord(districtRecord(dates[1])), null)
	assert.deepEqual(requests.at(-1)?.body, {
		visited: true,
		visitedDates: [dates[1]],
		expected: { visited: true, visitedDates: dates },
	})
	assert.deepEqual(first.getSnapshot().record.visitedDistrictDates, {
		'32060': dates[1],
	})
	assert.equal(await first.saveRecord(districtRecord(dates)), null)
	assert.deepEqual(requests.at(-1)?.body, {
		visited: true,
		visitedDates: dates,
		expected: { visited: true, visitedDates: [dates[1]] },
	})
	assert.equal(await first.saveRecord(emptyRecord()), null)
	assert.deepEqual(requests.at(-1)?.body, {
		visited: false,
		visitedDates: [],
		expected: { visited: true, visitedDates: dates },
	})
	await second.refresh()
	assert.deepEqual(readAccountCache(storage, 'a', index)?.record, emptyRecord())
})

test('계정의 마지막 방문 날짜가 같아도 이전 날짜가 바뀌면 충돌을 알리고 색상만 독립 병합한다', async () => {
	const { f, first, second, requests } = await editingPair()
	const dates = ['2024-02-29', '2025-12-31']
	const updated = ['2024-02-28', '2025-12-31']
	assert.equal(await first.saveRecord(districtRecord(dates)), null)
	await second.refresh()
	assert.equal(await first.saveRecord(districtRecord(updated)), null)
	requests.length = 0
	assert.match(
		(await second.saveRecord(districtRecord(dates[1])))!,
		/다른 기기/,
	)
	assert.deepEqual(
		requests.map(r => r.method),
		['PUT', 'GET'],
	)
	assert.deepEqual(second.getSnapshot().record, districtRecord(updated))
	assert.equal(await first.saveRecord(districtRecord(dates)), null)
	assert.equal(
		await second.saveRecord({
			...second.getSnapshot().record,
			regionColors: { '32060': 'red' },
		}),
		null,
	)
	assert.deepEqual(requests.at(-1)?.body, {
		color: 'red',
		expected: { color: null },
	})
	assert.deepEqual(second.getSnapshot().record.visitedDistrictDates, {
		'32060': dates,
	})
	assert.deepEqual(f.user('a').regions.get('32060')?.visitedDates, dates)
})

test('잘못된 재방문 목록이나 최신 날짜와 불일치하는 응답은 거부한다', async () => {
	const f = fixture()
	for (const visitedDates of [
		['2024-02-29', '2024-02-29'],
		['2024-02-29', '2020-02-29', '2024-02-29'],
		['2023-02-29', '2024-02-29'],
		['2024-02-28'],
		[],
		null,
		'2024-02-29',
	]) {
		const api = snapshotApi(f, page => ({
			...page,
			data: {
				...page.data,
				regions: [
					{
						regionId: '32060',
						visited: true,
						visitedOn: '2024-02-29',
						visitedDates,
						color: null,
					},
				],
			},
		}))
		await assert.rejects(
			fetchCloudSnapshot(api, index, new AbortController().signal),
			/지역 기록/,
		)
	}
})

test('재방문을 확인한 뒤 마지막 날짜만 내려주는 서버에서 캐시를 덮지 않고 정상 응답에서 복구한다', async () => {
	for (const legacy of [true, false]) {
		const f = fixture({ legacy })
		const storage = memory()
		const dates = ['2024-02-29', '2025-12-31']
		const server = f.user('a').regions
		const row = {
			regionId: '32060',
			visited: true,
			visitedOn: dates[1],
			color: null,
		}
		server.set('32060', { ...row, visitedDates: dates })
		const store = new AccountTravelStore('a', index, f.api('a'), storage)
		await store.refresh()
		const original = storage.getItem('baro.travel-account.v1.a')
		server.set('32060', row)
		await store.refresh()
		assert.equal(store.getSnapshot().connected, false)
		assert.deepEqual(store.getSnapshot().record, districtRecord(dates))
		assert.equal(storage.getItem('baro.travel-account.v1.a'), original)
		server.set('32060', { ...row, visitedDates: [dates[1]] })
		await store.refresh()
		assert.equal(store.getSnapshot().connected, true)
		assert.deepEqual(store.getSnapshot().record, districtRecord(dates[1]))
	}
})

test('재방문 저장과 해제, 색상 변경 응답이 날짜 목록을 누락하면 기존 계정 캐시를 지킨다', async () => {
	const f = fixture()
	const dates = ['2024-02-29', '2025-12-31']
	f.user('a').regions.set('32060', {
		regionId: '32060',
		visited: true,
		visitedOn: dates[1],
		visitedDates: dates,
		color: null,
	})
	for (const next of [
		districtRecord(['2024-02-28', dates[1]]),
		districtRecord(dates[1]),
		emptyRecord(),
		{ ...districtRecord(dates), regionColors: { '32060': 'red' as const } },
	]) {
		const storage = memory()
		const api = createTravelApiClient(
			'https://example.supabase.co/functions/v1/travel-api',
			'test-public-key',
			async () => 'a',
			async (input, init) =>
				init?.method === 'PUT'
					? Response.json({
							data: {
								regionId: '32060',
								visited: !!next.visitedDistrictIds.length,
								visitedOn: next.visitedDistrictIds.length ? dates[1] : null,
								color: next.regionColors?.['32060'] ?? null,
							},
						})
					: f.fetcher(input, init),
		)
		const store = new AccountTravelStore('a', index, api, storage)
		await store.refresh()
		const before = storage.getItem('baro.travel-account.v1.a')
		assert.match((await store.saveRecord(next))!, /지역 기록/)
		assert.equal(store.getSnapshot().connected, false)
		assert.deepEqual(store.getSnapshot().record, districtRecord(dates))
		assert.equal(storage.getItem('baro.travel-account.v1.a'), before)
	}
})

test('방문 날짜를 누락한 저장 응답은 성공으로 표시하거나 캐시에 쓰지 않는다', async () => {
	const f = fixture()
	const storage = memory()
	const api = createTravelApiClient(
		'https://example.supabase.co/functions/v1/travel-api',
		'test-public-key',
		async () => 'a',
		async (input, init) => {
			if (init?.method === 'PUT')
				return Response.json({
					data: { regionId: '32060', visited: true, color: null },
				})
			return f.fetcher(input, init)
		},
	)
	const store = new AccountTravelStore('a', index, api, storage)
	await store.refresh()
	const before = storage.getItem('baro.travel-account.v1.a')
	const next = toggleTravelMapVisit(emptyRecord(), index, '32060', '2026-01-01')
	assert.match((await store.saveRecord(next))!, /지역 기록/)
	assert.equal(store.getSnapshot().connected, false)
	assert.deepEqual(store.getSnapshot().record.visitedDistrictIds, [])
	assert.equal(storage.getItem('baro.travel-account.v1.a'), before)
})

test('계정 충돌: 다른 기기에서 해제 후 새 날짜로 방문한 지역은 오래된 해제 대신 최신 날짜를 보여준다', async () => {
	const { f, first, second, requests } = await editingPair()
	const original = {
		...emptyRecord(),
		visitedDistrictIds: ['32060'],
		visitedDistrictDates: { '32060': '2025-12-31' },
	}
	assert.equal(await first.saveRecord(original), null)
	await second.refresh()
	assert.equal(await first.saveRecord(emptyRecord()), null)
	const dated = { ...original, visitedDistrictDates: { '32060': '2026-01-01' } }
	assert.equal(await first.saveRecord(dated), null)
	requests.length = 0
	assert.match((await second.saveRecord(emptyRecord()))!, /다른 기기/)
	assert.deepEqual(
		requests.map(r => r.method),
		['PUT', 'GET'],
	)
	assert.deepEqual(
		second.getSnapshot().record.visitedDistrictDates,
		dated.visitedDistrictDates,
	)
	assert.equal(f.user('a').regions.get('32060')?.visitedOn, '2026-01-01')
})

test('계정 편집: 오래된 장소 폼은 다른 기기의 메모를 보존하고 이름·주소 변경만 보낸다', async () => {
	const { f, first, second, requests } = await editingPair()
	const original = structuredClone(second.getSnapshot().items[0])
	assert.equal(
		await first.savePlace(
			{ ...original, note: 'A 기기의 새 메모' },
			undefined,
			original,
		),
		null,
	)
	// A refresh must not replace the baseline of the already-open B form.
	await second.refresh()
	requests.length = 0
	const changed = {
		...original,
		name: 'B가 수정한 이름',
		address: '새 주소',
		lat: 37.5,
		lng: 127.1,
	}
	assert.equal(await second.savePlace(changed, undefined, original), null)
	assert.equal(f.user('a').places.get(place.id)?.note, 'A 기기의 새 메모')
	assert.deepEqual(requests, [
		{
			path: `/places/${place.id}`,
			method: 'PATCH',
			body: {
				name: changed.name,
				address: changed.address,
				lat: changed.lat,
				lng: changed.lng,
				expected: {
					name: original.name,
					address: original.address,
					lat: original.lat,
					lng: original.lng,
				},
			},
		},
	])
	assert.equal(second.getSnapshot().items[0].note, 'A 기기의 새 메모')
	assert.equal(second.getSnapshot().items[0].visits?.[0].id, visit.id)
	const locationBaseline = structuredClone(second.getSnapshot().items[0])
	requests.length = 0
	assert.equal(
		await second.savePlace(
			{ ...locationBaseline, lat: 37.6 },
			undefined,
			locationBaseline,
		),
		null,
	)
	assert.deepEqual(requests, [
		{
			path: `/places/${place.id}`,
			method: 'PATCH',
			body: {
				address: locationBaseline.address,
				lat: 37.6,
				lng: locationBaseline.lng,
				expected: {
					address: locationBaseline.address,
					lat: locationBaseline.lat,
					lng: locationBaseline.lng,
				},
			},
		},
	])
	assert.equal(f.user('a').places.get(place.id)?.note, 'A 기기의 새 메모')
})

test('계정 편집: 오래된 방문 폼의 날짜·타임라인 변경은 다른 기기의 메모를 보존한다', async () => {
	const { f, first, second, requests } = await editingPair()
	const original = structuredClone(second.getSnapshot().items[0].visits![0])
	assert.equal(
		await first.saveVisit(
			place.id,
			{ ...original, note: 'A의 방문 메모' },
			original,
		),
		null,
	)
	await second.refresh()
	requests.length = 0
	assert.equal(
		await second.saveVisit(
			place.id,
			{ ...original, date: '2026-12-02', inTimeline: true },
			original,
		),
		null,
	)
	assert.deepEqual(requests, [
		{
			path: `/places/${place.id}/visits/${visit.id}`,
			method: 'PATCH',
			body: {
				date: '2026-12-02',
				inTimeline: true,
				expected: { date: original.date, inTimeline: false },
			},
		},
	])
	assert.deepEqual(f.user('a').places.get(place.id)?.visits?.[0], {
		...original,
		date: '2026-12-02',
		inTimeline: true,
		note: 'A의 방문 메모',
	})
	assert.equal(second.getSnapshot().items[0].visits?.[0].note, 'A의 방문 메모')
})

test('계정 편집: 변경 없는 오래된 폼은 쓰지 않고 최신 장소·방문을 조회한다', async () => {
	const { f, second, requests } = await editingPair()
	const original = structuredClone(second.getSnapshot().items[0])
	f.user('a').places.set(place.id, {
		...original,
		note: '서버의 새 장소 메모',
		visits: [{ ...visit, note: '서버의 새 방문 메모' }],
	})
	assert.equal(await second.savePlace(original, undefined, original), null)
	assert.equal(second.getSnapshot().items[0].note, '서버의 새 장소 메모')
	assert.equal(await second.saveVisit(place.id, visit, visit), null)
	assert.equal(
		second.getSnapshot().items[0].visits?.[0].note,
		'서버의 새 방문 메모',
	)
	assert.deepEqual(
		requests.map(({ path, method }) => ({ path, method })),
		[
			{ path: `/places/${place.id}`, method: 'GET' },
			{ path: `/places/${place.id}/visits/${visit.id}`, method: 'GET' },
		],
	)
})

test('계정 편집: 원격 삭제와 재동기화 후에도 오래된 장소·방문 폼은 POST로 부활시키지 않는다', async t => {
	for (const refresh of [false, true]) {
		await t.test(
			refresh ? '삭제 후 재동기화함' : '삭제 후 캐시가 남음',
			async () => {
				const { f, second, requests } = await editingPair()
				const original = structuredClone(second.getSnapshot().items[0])
				f.user('a').places.get(place.id)!.visits = []
				if (refresh) await second.refresh()
				requests.length = 0
				assert.ok(
					await second.saveVisit(
						place.id,
						{ ...visit, note: '삭제 후 입력' },
						visit,
					),
				)
				assert.ok(await second.saveVisit(place.id, visit, visit))
				assert.equal(f.user('a').places.get(place.id)?.visits?.length, 0)
				assert.ok(requests.every(r => r.method !== 'POST'))
				f.user('a').places.delete(place.id)
				if (refresh) await second.refresh()
				requests.length = 0
				assert.ok(
					await second.savePlace(
						{ ...original, name: '삭제 후 입력' },
						undefined,
						original,
					),
				)
				assert.ok(await second.savePlace(original, undefined, original))
				assert.equal(f.user('a').places.size, 0)
				assert.ok(requests.every(r => r.method !== 'POST'))
			},
		)
	}
})

test('계정 편집: 메모를 명시적으로 비우고 기본 타임라인 값은 불필요하게 쓰지 않는다', async () => {
	const { f, second, requests } = await editingPair()
	const original = structuredClone(second.getSnapshot().items[0])
	assert.equal(
		await second.savePlace({ ...original, note: '' }, undefined, original),
		null,
	)
	assert.deepEqual(requests.pop(), {
		path: `/places/${place.id}`,
		method: 'PATCH',
		body: { note: '', expected: { note: original.note } },
	})
	assert.equal(f.user('a').places.get(place.id)?.note, '')
	assert.equal(
		await second.saveVisit(place.id, { ...visit, note: '' }, visit),
		null,
	)
	assert.deepEqual(requests.pop(), {
		path: `/places/${place.id}/visits/${visit.id}`,
		method: 'PATCH',
		body: { note: '', expected: { note: visit.note } },
	})
	const defaultVisit = { ...visit, inTimeline: undefined }
	f.user('a').places.get(place.id)!.visits = [{ ...defaultVisit }]
	await second.refresh()
	requests.length = 0
	assert.equal(
		await second.saveVisit(
			place.id,
			{ ...defaultVisit, inTimeline: true },
			defaultVisit,
		),
		null,
	)
	assert.ok(requests.every(r => r.method === 'GET'))
})

test('계정 편집: 신규 원본 null은 기존 ID를 덮지 않고 첫 방문 부분 성공을 같은 ID로 재시도한다', async () => {
	const { f, second, requests } = await editingPair()
	const original = structuredClone(second.getSnapshot().items[0])
	assert.ok(
		await second.savePlace(
			{ ...original, note: '다른 신규 입력' },
			undefined,
			null,
		),
	)
	assert.equal(f.user('a').places.get(place.id)?.note, original.note)
	assert.ok(
		await second.saveVisit(
			place.id,
			{ ...visit, note: '다른 신규 방문' },
			null,
		),
	)
	assert.equal(f.user('a').places.get(place.id)?.visits?.[0].note, visit.note)
	assert.ok(
		requests.filter(r => r.method !== 'GET').every(r => r.method === 'POST'),
	)
	const added = { ...place, id: 'partial-new' }
	f.fail((route, method) => route.endsWith('/visits') && method === 'POST')
	assert.ok(await second.savePlace(added, visit, null))
	f.fail(null)
	await second.refresh()
	assert.equal(await second.savePlace(added, visit, null), null)
	assert.equal(f.user('a').places.size, 2)
	assert.equal(f.user('a').places.get(added.id)?.visits?.length, 1)
})

test('지도 방문·해제를 계정에 저장하고 다른 기기에도 반영하며 다른 지역을 보존한다', async () => {
	const f = fixture(),
		storage = memory(),
		first = new AccountTravelStore('a', index, f.api('a'), memory()),
		second = new AccountTravelStore('a', index, f.api('a'), storage)
	f.user('a').regions.set('32060', {
		regionId: '32060',
		visited: false,
		color: 'red',
	})
	f.user('a').regions.set('11110', {
		regionId: '11110',
		visited: true,
		color: 'red',
	})
	await first.refresh()
	assert.equal(
		await first.saveRecord(
			toggleTravelMapVisit(
				first.getSnapshot().record,
				index,
				'32060',
				'2026-01-01',
			),
		),
		null,
	)
	assert.deepEqual(f.user('a').regions.get('32060'), {
		regionId: '32060',
		visited: true,
		visitedOn: '2026-01-01',
		color: null,
	})
	assert.deepEqual(f.user('a').regions.get('11110'), {
		regionId: '11110',
		visited: true,
		color: 'red',
	})
	await second.refresh()
	assert.ok(second.getSnapshot().record.visitedDistrictIds.includes('32060'))
	assert.deepEqual(second.getSnapshot().record.visitedDistrictDates, {
		'32060': '2026-01-01',
	})
	assert.deepEqual(
		readAccountCache(storage, 'a', index)?.record.visitedDistrictDates,
		{ '32060': '2026-01-01' },
	)
	assert.equal(second.getSnapshot().record.regionColors?.['32060'], undefined)
	assert.equal(
		await first.saveRecord(
			toggleTravelMapVisit(first.getSnapshot().record, index, '32060'),
		),
		null,
	)
	await second.refresh()
	assert.equal(
		second.getSnapshot().record.visitedDistrictIds.includes('32060'),
		false,
	)
	assert.ok(second.getSnapshot().record.visitedDistrictIds.includes('11110'))
	assert.equal(second.getSnapshot().record.visitedDistrictDates, undefined)
	assert.equal(
		readAccountCache(storage, 'a', index)?.record.visitedDistrictDates,
		undefined,
	)
	assert.deepEqual(f.user('a').regions.get('11110'), {
		regionId: '11110',
		visited: true,
		color: 'red',
	})
})

test('연결 실패 시 캐시를 읽기 전용으로 유지하고 실패한 저장을 나중에 자동 재전송하지 않는다', async () => {
	const f = fixture(),
		storage = memory(),
		store = new AccountTravelStore('a', index, f.api('a'), storage)
	await store.refresh()
	assert.equal(await store.savePlace(place), null)
	f.fail(() => true)
	assert.ok(await store.savePlace({ ...place, note: '실패하는 변경' }))
	assert.equal(store.getSnapshot().items[0].note, place.note)
	assert.equal(store.getSnapshot().connected, false)
	const before = f.calls.length
	assert.ok(await store.removePlace(place.id))
	assert.equal(f.calls.length, before)
	f.fail(null)
	await store.refresh()
	assert.equal(store.getSnapshot().items[0].note, place.note)
	assert.equal(f.user('a').places.get(place.id)?.note, place.note)
})

test('장소 생성 후 첫 방문 저장이 실패해도 입력 ID로 재시도하며 중복 장소·방문을 만들지 않는다', async () => {
	const f = fixture(),
		store = new AccountTravelStore('a', index, f.api('a'), memory())
	await store.refresh()
	f.fail((route, method) => route.endsWith('/visits') && method === 'POST')
	assert.ok(await store.savePlace(place, visit))
	assert.equal(f.user('a').places.size, 1)
	assert.equal(store.getSnapshot().items.length, 1)
	f.fail(null)
	await store.refresh()
	assert.equal(await store.savePlace(place, visit), null)
	assert.equal(f.user('a').places.size, 1)
	assert.equal(f.user('a').places.get(place.id)?.visits?.length, 1)
	await store.refresh()
	f.user('a').places.delete(place.id)
	assert.ok(await store.savePlace({ ...place, note: '삭제된 장소 수정' }))
	assert.equal(f.user('a').places.size, 0)
})

test('기기 방문 가져오기는 계정과 기기 날짜를 합치고 원본을 보존하며 과거 방문일을 추정하지 않는다', async () => {
	const { f, first, requests } = await editingPair()
	f.user('a').regions.set('32060', {
		regionId: '32060',
		visited: true,
		color: 'red',
	})
	f.user('a').regions.set('11110', {
		regionId: '11110',
		visited: true,
		visitedOn: '2022-05-01',
		color: null,
	})
	const guest = {
		items: [],
		record: {
			...emptyRecord(),
			visitedDistrictIds: ['32060', '11110', '21010'],
			visitedDistrictDates: { '32060': '2023-12-31', '11110': '2024-01-01' },
		},
	}
	const original = structuredClone(guest)
	assert.equal(await first.importGuest(guest), null)
	assert.deepEqual(guest, original)
	assert.deepEqual(
		requests.filter(r => r.method === 'PUT'),
		[
			{
				path: '/regions/32060',
				method: 'PUT',
				body: {
					visited: true,
					visitedOn: '2023-12-31',
					expected: { visited: true, visitedOn: null },
				},
			},
			{
				path: '/regions/11110',
				method: 'PUT',
				body: {
					visited: true,
					visitedDates: ['2022-05-01', '2024-01-01'],
					expected: { visited: true, visitedDates: ['2022-05-01'] },
				},
			},
			{
				path: '/regions/21010',
				method: 'PUT',
				body: {
					visited: true,
					visitedOn: null,
					expected: { visited: false, visitedOn: null },
				},
			},
		],
	)
	assert.deepEqual(first.getSnapshot().record.visitedDistrictDates, {
		'32060': '2023-12-31',
		'11110': ['2022-05-01', '2024-01-01'],
	})
	assert.equal(first.getSnapshot().record.regionColors?.['32060'], 'red')
	assert.ok(first.getSnapshot().record.visitedDistrictIds.includes('21010'))
})

test('기기와 계정의 겹치는 재방문 날짜는 한 번씩만 가져오고 반복 요청은 쓰지 않는다', async () => {
	const { first, requests } = await editingPair()
	const dates = ['2024-02-29', '2025-12-31']
	assert.equal(await first.saveRecord(districtRecord(dates)), null)
	const guest = {
		items: [],
		record: districtRecord(['2024-02-29', '2025-09-30']),
	}
	const original = structuredClone(guest)
	requests.length = 0
	assert.equal(await first.importGuest(guest), null)
	assert.equal(await first.importGuest(guest), null)
	assert.deepEqual(
		first.getSnapshot().record,
		districtRecord(['2024-02-29', '2025-09-30', '2025-12-31']),
	)
	assert.equal(requests.filter(r => r.method === 'PUT').length, 1)
	assert.deepEqual(guest, original)
})

test('가져올 재방문 날짜 합계가 한도를 넘으면 장소·지역을 모두 쓰기 전에 중단한다', async () => {
	const { first, requests } = await editingPair()
	const dates = Array.from({ length: 512 }, (_, i) =>
		new Date(Date.UTC(2020, 0, i + 1)).toISOString().slice(0, 10),
	)
	assert.equal(await first.saveRecord(districtRecord(dates)), null)
	requests.length = 0
	const guest = {
		items: [{ ...place, id: 'new-place' }],
		record: districtRecord('2024-02-29'),
	}
	assert.match((await first.importGuest(guest))!, /512/)
	assert.equal(first.getSnapshot().imported, false)
	assert.deepEqual(first.getSnapshot().record, districtRecord(dates))
	assert.ok(requests.every(r => r.method === 'GET'))
})

test('기존 브라우저 기록은 선택하기 전 업로드하지 않고 ID 충돌을 분리하며 반복 가져오기는 중복되지 않는다', async () => {
	const f = fixture(),
		storage = memory(),
		guest = {
			items: [{ ...place, visits: [visit] }],
			record: {
				...emptyRecord(),
				visitedDistrictIds: ['32060'],
				regionColors: { '32': 'blue' as const },
			},
		}
	const original = serializeTravelPlaces(guest.items)
	storage.setItem('baro.travel-places.v1', original)
	f.user('a').places.set(place.id, {
		...place,
		note: '계정에 있던 다른 기록',
		visits: [],
	})
	const store = new AccountTravelStore('a', index, f.api('a'), storage)
	await store.refresh()
	assert.equal(f.calls.filter(c => c.method !== 'GET').length, 0)
	assert.equal(await store.importGuest(guest), null)
	assert.equal(f.user('a').places.size, 2)
	assert.equal(f.user('a').places.get(place.id)?.note, '계정에 있던 다른 기록')
	const imported = [...f.user('a').places.values()].find(
		p => p.id !== place.id,
	)!
	assert.equal(imported.visits?.[0].inTimeline, false)
	assert.equal(f.user('a').regions.get('32')?.color, 'red')
	assert.equal(await store.importGuest(guest), null)
	assert.equal(f.user('a').places.size, 2)
	assert.equal(storage.getItem('baro.travel-places.v1'), original)
	assert.equal(store.getSnapshot().imported, true)
})

test('가져오기 중 일부 요청 실패 후 같은 매핑으로 이어서 가져오고 저장 한도 초과는 쓰기 전에 거절한다', async () => {
	const f = fixture(),
		storage = memory(),
		store = new AccountTravelStore('a', index, f.api('a'), storage)
	const guest = {
		items: [{ ...place, visits: [visit] }],
		record: emptyRecord(),
	}
	await store.refresh()
	f.fail((route, method) => route.endsWith('/visits') && method === 'POST')
	assert.ok(await store.importGuest(guest))
	assert.equal(f.user('a').places.size, 1)
	f.fail(null)
	await store.refresh()
	assert.equal(await store.importGuest(guest), null)
	assert.equal(f.user('a').places.size, 1)
	assert.equal(f.user('a').places.get(place.id)?.visits?.length, 1)
	for (let i = 0; i < 200; i++)
		f.user('b').places.set(`saved-${i}`, { ...place, id: `saved-${i}` })
	const full = new AccountTravelStore('b', index, f.api('b'), memory())
	await full.refresh()
	const writes = f.calls.filter(
		c => c.owner === 'b' && c.method !== 'GET',
	).length
	assert.match((await full.importGuest(guest))!, /200/)
	assert.equal(
		f.calls.filter(c => c.owner === 'b' && c.method !== 'GET').length,
		writes,
	)
})

test('계정 전환·언마운트 뒤 늦게 완료된 응답을 무시하고 다시 시작한 저장소의 최신 결과를 유지한다', async () => {
	const f = fixture()
	let release!: () => void,
		first = true
	const delayed: TravelApi = {
		async request<T>(
			route: string,
			method?: string,
			body?: unknown,
			signal?: AbortSignal,
		): Promise<T> {
			if (first) {
				first = false
				await new Promise<void>(resolve => {
					release = resolve
				})
			}
			return f.api('a').request<T>(route, method, body, signal)
		},
	}
	const store = new AccountTravelStore('a', index, delayed, memory())
	const old = store.refresh()
	store.dispose()
	store.activate()
	f.user('a').places.set(place.id, place)
	await store.refresh()
	release()
	await old
	assert.equal(store.getSnapshot().items.length, 1)
	assert.equal(store.getSnapshot().connected, true)
	store.dispose()
	const count = f.calls.length
	assert.ok(await store.removePlace(place.id))
	assert.equal(f.calls.length, count)
})

test('이전 API만 지원하면 클라이언트마다 한 번 확인한 뒤 100개 페이지와 최대 4개 방문 조회를 사용한다', async () => {
	const f = fixture({ legacy: true })
	for (let i = 0; i < 105; i++)
		f.user('a').places.set(`saved-${i}`, { ...place, id: `saved-${i}` })
	const api = f.api('a')
	const result = await fetchCloudSnapshot(
		api,
		index,
		new AbortController().signal,
	)
	assert.equal(result.items.length, 105)
	assert.equal(f.calls.filter(c => c.route === '/places').length, 2)
	assert.ok(f.peak() <= 4)
	await fetchCloudSnapshot(api, index, new AbortController().signal)
	assert.equal(f.calls.filter(c => c.route === '/travel-snapshot').length, 1)
	await fetchCloudSnapshot(f.api('b'), index, new AbortController().signal)
	assert.equal(f.calls.filter(c => c.route === '/travel-snapshot').length, 2)
	await fetchCloudSnapshot(f.api('a'), index, new AbortController().signal)
	assert.equal(f.calls.filter(c => c.route === '/travel-snapshot').length, 3)
})

test('이관되지 않은 지역과 미래 형식의 가져오기 메타데이터는 원본을 덮어쓰거나 부분 업로드하지 않는다', async () => {
	const f = fixture(),
		storage = memory(),
		store = new AccountTravelStore('a', index, f.api('a'), storage)
	await store.refresh()
	assert.match(
		(await store.importGuest({
			items: [place],
			record: { ...emptyRecord(), unmappedTownIds: ['old-town'] },
		}))!,
		/이전 경계/,
	)
	assert.equal(f.calls.filter(c => c.method !== 'GET').length, 0)
	const raw = JSON.stringify({
		version: 2,
		owner: 'a',
		completed: false,
		placeIds: {},
	})
	storage.setItem('baro.travel-import.v1.a', raw)
	assert.match(
		(await store.importGuest({ items: [place], record: emptyRecord() }))!,
		/형식/,
	)
	assert.equal(storage.getItem('baro.travel-import.v1.a'), raw)
	assert.equal(f.calls.filter(c => c.method !== 'GET').length, 0)
})

test('가져오기 재시도: 부분 성공 후 계정 장소를 편집해도 같은 장소에 방문을 연결한다', async () => {
	const f = fixture(),
		storage = memory(),
		store = new AccountTravelStore('a', index, f.api('a'), storage)
	const guest = {
		items: [{ ...place, visits: [visit] }],
		record: emptyRecord(),
	}
	const originalGuest = JSON.stringify(guest)
	await store.refresh()
	f.fail((route, method) => route.endsWith('/visits') && method === 'POST')
	assert.ok(await store.importGuest(guest))
	const mappedId = JSON.parse(storage.getItem('baro.travel-import.v1.a')!)
		.placeIds[place.id]
	f.user('a').places.get(mappedId)!.note = '계정에서 따로 수정한 메모'
	f.fail(null)
	await store.refresh()
	assert.equal(await store.importGuest(guest), null)
	assert.equal(f.user('a').places.size, 1)
	assert.equal(
		f.user('a').places.get(mappedId)?.note,
		'계정에서 따로 수정한 메모',
	)
	assert.deepEqual(f.user('a').places.get(mappedId)?.visits, [visit])
	assert.equal(
		JSON.parse(storage.getItem('baro.travel-import.v1.a')!).placeIds[place.id],
		mappedId,
	)
	assert.equal(JSON.stringify(guest), originalGuest)
})

test('가져오기 재시도: 생성이 확인된 장소가 삭제되면 새 POST 없이 원본을 보존한다', async () => {
	const f = fixture(),
		storage = memory(),
		store = new AccountTravelStore('a', index, f.api('a'), storage)
	const guest = {
		items: [{ ...place, visits: [visit] }],
		record: emptyRecord(),
	}
	await store.refresh()
	f.fail((route, method) => route.endsWith('/visits') && method === 'POST')
	assert.ok(await store.importGuest(guest))
	const before = storage.getItem('baro.travel-import.v1.a')
	f.user('a').places.delete(place.id)
	f.fail(null)
	await store.refresh()
	const writes = f.calls.filter(c => c.method !== 'GET').length
	assert.ok(await store.importGuest(guest))
	assert.equal(f.user('a').places.size, 0)
	assert.equal(f.calls.filter(c => c.method !== 'GET').length, writes)
	assert.equal(storage.getItem('baro.travel-import.v1.a'), before)
})

test('가져오기 재시도: 같은 방문 ID의 계정 편집은 재매핑하거나 덮어쓰지 않는다', async () => {
	const f = fixture(),
		storage = memory(),
		store = new AccountTravelStore('a', index, f.api('a'), storage)
	const second = { ...visit, id: 'visit-b', note: '다음 방문' }
	const guest = {
		items: [{ ...place, visits: [visit, second] }],
		record: emptyRecord(),
	}
	await store.refresh()
	let posts = 0
	f.fail((route, method) =>
		route.endsWith('/visits') && method === 'POST' ? ++posts === 2 : false,
	)
	assert.ok(await store.importGuest(guest))
	f.user('a').places.get(place.id)!.visits![0].note = '계정에서 바꾼 방문 메모'
	f.fail(null)
	await store.refresh()
	const before = storage.getItem('baro.travel-import.v1.a')
	const writes = f.calls.filter(c => c.method !== 'GET').length
	assert.ok(await store.importGuest(guest))
	assert.equal(f.user('a').places.size, 1)
	assert.deepEqual(f.user('a').places.get(place.id)?.visits, [
		{ ...visit, note: '계정에서 바꾼 방문 메모' },
	])
	assert.equal(f.calls.filter(c => c.method !== 'GET').length, writes)
	assert.equal(storage.getItem('baro.travel-import.v1.a'), before)
})

test('가져오기 재시도: 저장이 확인된 방문을 삭제하면 다시 생성하지 않는다', async () => {
	const f = fixture(),
		storage = memory()
	const store = new AccountTravelStore('a', index, f.api('a'), storage)
	const guest = {
		items: [{ ...place, visits: [visit, { ...visit, id: 'visit-b' }] }],
		record: emptyRecord(),
	}
	await store.refresh()
	let posts = 0
	f.fail((route, method) =>
		route.endsWith('/visits') && method === 'POST' ? ++posts === 2 : false,
	)
	assert.ok(await store.importGuest(guest))
	f.user('a').places.get(place.id)!.visits = []
	f.fail(null)
	await store.refresh()
	const raw = storage.getItem('baro.travel-import.v1.a')
	const writes = f.calls.filter(c => c.method !== 'GET').length
	assert.ok(await store.importGuest(guest))
	assert.deepEqual(f.user('a').places.get(place.id)?.visits, [])
	assert.equal(f.calls.filter(c => c.method !== 'GET').length, writes)
	assert.equal(storage.getItem('baro.travel-import.v1.a'), raw)
})

test('가져오기 재시도: 장소 또는 방문의 성공 응답이 유실되어도 기존 ID를 다시 사용한다', async t => {
	for (const lost of ['place', 'visit'])
		await t.test(lost, async () => {
			const f = fixture(),
				storage = memory(),
				api = f.api('a')
			let first = true
			const interrupted: TravelApi = {
				async request<T>(
					route: string,
					method = 'GET',
					body?: unknown,
					signal?: AbortSignal,
				) {
					const response = await api.request<T>(route, method, body, signal)
					if (
						first &&
						method === 'POST' &&
						(lost === 'place' ? route === '/places' : route.endsWith('/visits'))
					) {
						first = false
						throw new TravelApiError(503, '서버 저장 후 응답 유실')
					}
					return response
				},
			}
			const store = new AccountTravelStore('a', index, interrupted, storage)
			const guest = {
				items: [{ ...place, visits: [visit] }],
				record: emptyRecord(),
			}
			await store.refresh()
			assert.ok(await store.importGuest(guest))
			const placePosts = f.calls.filter(
				c => c.route === '/places' && c.method === 'POST',
			).length
			const visitPosts = f.calls.filter(
				c => c.route.endsWith('/visits') && c.method === 'POST',
			).length
			await store.refresh()
			assert.equal(await store.importGuest(guest), null)
			assert.equal(f.user('a').places.size, 1)
			assert.deepEqual(f.user('a').places.get(place.id)?.visits, [visit])
			assert.equal(
				f.calls.filter(c => c.route === '/places' && c.method === 'POST')
					.length,
				placePosts,
			)
			if (lost === 'visit')
				assert.equal(
					f.calls.filter(
						c => c.route.endsWith('/visits') && c.method === 'POST',
					).length,
					visitPosts,
				)
		})
})

test('가져오기 재시도: 첫 ID 충돌로 분리한 장소도 재시도에서 매핑을 바꾸지 않는다', async () => {
	const f = fixture(),
		storage = memory()
	f.user('a').places.set(place.id, {
		...place,
		note: '원래 계정 장소',
		visits: [],
	})
	const store = new AccountTravelStore('a', index, f.api('a'), storage)
	const guest = {
		items: [{ ...place, visits: [visit] }],
		record: emptyRecord(),
	}
	await store.refresh()
	f.fail((route, method) => route.endsWith('/visits') && method === 'POST')
	assert.ok(await store.importGuest(guest))
	const mappedId = JSON.parse(storage.getItem('baro.travel-import.v1.a')!)
		.placeIds[place.id]
	assert.notEqual(mappedId, place.id)
	f.user('a').places.get(mappedId)!.name = '가져온 뒤 계정에서 수정'
	f.fail(null)
	await store.refresh()
	assert.equal(await store.importGuest(guest), null)
	assert.equal(f.user('a').places.size, 2)
	assert.equal(f.user('a').places.get(place.id)?.note, '원래 계정 장소')
	assert.equal(
		f.user('a').places.get(mappedId)?.name,
		'가져온 뒤 계정에서 수정',
	)
	assert.deepEqual(f.user('a').places.get(mappedId)?.visits, [visit])
	assert.equal(
		JSON.parse(storage.getItem('baro.travel-import.v1.a')!).placeIds[place.id],
		mappedId,
	)
})

test('가져오기 재시도: v1 진행 원장은 동일한 기존 내용을 확인한 뒤에만 이어받는다', async t => {
	for (const state of ['same', 'edited', 'deleted'])
		await t.test(state, async () => {
			const f = fixture(),
				storage = memory()
			const mappedId = 'legacy-import-target'
			const raw = JSON.stringify({
				version: 1,
				owner: 'a',
				completed: false,
				placeIds: { [place.id]: mappedId },
			})
			storage.setItem('baro.travel-import.v1.a', raw)
			if (state !== 'deleted')
				f.user('a').places.set(mappedId, {
					...place,
					id: mappedId,
					note: state === 'edited' ? '계정에서 편집' : place.note,
					visits: [visit],
				})
			const store = new AccountTravelStore('a', index, f.api('a'), storage)
			const guest = {
				items: [{ ...place, visits: [visit, { ...visit, id: 'visit-b' }] }],
				record: emptyRecord(),
			}
			await store.refresh()
			const result = await store.importGuest(guest)
			if (state === 'same') {
				assert.equal(result, null)
				assert.equal(f.user('a').places.size, 1)
				assert.equal(f.user('a').places.get(mappedId)?.visits?.length, 2)
				assert.equal(
					JSON.parse(storage.getItem('baro.travel-import.v1.a')!).version,
					2,
				)
				assert.equal(
					f.calls.filter(c => c.route === '/places' && c.method === 'POST')
						.length,
					0,
				)
			} else {
				assert.ok(result)
				assert.equal(storage.getItem('baro.travel-import.v1.a'), raw)
				assert.equal(f.calls.filter(c => c.method !== 'GET').length, 0)
			}
		})
})

test('가져오기 재시도: 미확정 매핑에 다른 장소가 있으면 ID를 바꾸거나 방문을 붙이지 않는다', async () => {
	const f = fixture(),
		storage = memory()
	const mappedId = 'pending-import-target'
	const raw = JSON.stringify({
		version: 2,
		owner: 'a',
		completed: false,
		placeIds: { [place.id]: mappedId },
		confirmedPlaces: [],
		confirmedVisits: {},
	})
	storage.setItem('baro.travel-import.v1.a', raw)
	f.user('a').places.set(mappedId, {
		...place,
		id: mappedId,
		note: '다른 클라이언트가 만든 별도 장소',
		visits: [],
	})
	const store = new AccountTravelStore('a', index, f.api('a'), storage)
	await store.refresh()
	assert.ok(
		await store.importGuest({
			items: [{ ...place, visits: [visit] }],
			record: emptyRecord(),
		}),
	)
	assert.equal(f.user('a').places.size, 1)
	assert.deepEqual(f.user('a').places.get(mappedId)?.visits, [])
	assert.equal(storage.getItem('baro.travel-import.v1.a'), raw)
	assert.equal(f.calls.filter(c => c.method !== 'GET').length, 0)
})

test('가져오기 재시도: 진행 원장을 저장하지 못하면 네트워크 쓰기를 시작하지 않는다', async () => {
	const f = fixture(),
		saved = memory()
	let failing = true
	const storage = {
		getItem: saved.getItem,
		setItem(key: string, value: string) {
			if (failing && key === 'baro.travel-import.v1.a')
				throw new Error('원장 저장 실패')
			saved.setItem(key, value)
		},
	}
	const store = new AccountTravelStore('a', index, f.api('a'), storage)
	const guest = {
		items: [{ ...place, visits: [visit] }],
		record: emptyRecord(),
	}
	await store.refresh()
	assert.ok(await store.importGuest(guest))
	assert.equal(f.calls.filter(c => c.method !== 'GET').length, 0)
	assert.equal(saved.getItem('baro.travel-import.v1.a'), null)
	failing = false
	await store.refresh()
	assert.equal(await store.importGuest(guest), null)
	assert.equal(f.user('a').places.size, 1)
})

test('가져오기 재시도: 생성 확인 저장 실패는 진행을 멈추고 동일한 서버 장소를 복구한다', async () => {
	const f = fixture(),
		saved = memory()
	let failing = true
	const storage = {
		getItem: saved.getItem,
		setItem(key: string, value: string) {
			if (
				failing &&
				key === 'baro.travel-import.v1.a' &&
				JSON.parse(value).confirmedPlaces?.includes(place.id)
			)
				throw new Error('확인 저장 실패')
			saved.setItem(key, value)
		},
	}
	const store = new AccountTravelStore('a', index, f.api('a'), storage)
	const guest = {
		items: [{ ...place, visits: [visit] }],
		record: emptyRecord(),
	}
	await store.refresh()
	assert.ok(await store.importGuest(guest))
	assert.equal(f.user('a').places.size, 1)
	assert.equal(
		f.calls.filter(c => c.route.endsWith('/visits') && c.method === 'POST')
			.length,
		0,
	)
	const raw = JSON.parse(saved.getItem('baro.travel-import.v1.a')!)
	assert.equal(raw.placeIds[place.id], place.id)
	assert.deepEqual(raw.confirmedPlaces, [])
	failing = false
	await store.refresh()
	assert.equal(await store.importGuest(guest), null)
	assert.equal(f.user('a').places.size, 1)
	assert.equal(
		f.calls.filter(c => c.route === '/places' && c.method === 'POST').length,
		1,
	)
	assert.deepEqual(f.user('a').places.get(place.id)?.visits, [visit])
})

test('가져오기 재시도: 손상되거나 다른 계정의 원장은 변경 없이 거절한다', async t => {
	const valid = {
		version: 2,
		owner: 'a',
		completed: false,
		placeIds: { [place.id]: place.id },
		confirmedPlaces: [place.id],
		confirmedVisits: { [place.id]: [visit.id] },
	}
	for (const [label, ledger] of Object.entries({
		owner: { ...valid, owner: 'b' },
		future: { ...valid, version: 3 },
		unmappedPlace: { ...valid, confirmedPlaces: ['unknown-place'] },
		duplicatePlace: { ...valid, confirmedPlaces: [place.id, place.id] },
		unmappedVisits: { ...valid, confirmedVisits: { unknown: [visit.id] } },
		duplicateVisit: {
			...valid,
			confirmedVisits: { [place.id]: [visit.id, visit.id] },
		},
	}))
		await t.test(label, async () => {
			const f = fixture(),
				storage = memory(),
				raw = JSON.stringify(ledger)
			storage.setItem('baro.travel-import.v1.a', raw)
			const store = new AccountTravelStore('a', index, f.api('a'), storage)
			await store.refresh()
			assert.ok(
				await store.importGuest({ items: [place], record: emptyRecord() }),
			)
			assert.equal(storage.getItem('baro.travel-import.v1.a'), raw)
			assert.equal(f.calls.filter(c => c.method !== 'GET').length, 0)
			assert.equal(f.user('b').places.size, 0)
		})
})

test('가져오기 재시도: v1·v2 완료 원장은 새 기기 기록도 자동으로 재가져오지 않는다', async t => {
	for (const version of [1, 2])
		await t.test(String(version), async () => {
			const f = fixture(),
				storage = memory()
			const raw = JSON.stringify({
				version,
				owner: 'a',
				completed: true,
				placeIds: { [place.id]: place.id },
				...(version === 2
					? {
							confirmedPlaces: [place.id],
							confirmedVisits: { [place.id]: [visit.id] },
						}
					: {}),
			})
			storage.setItem('baro.travel-import.v1.a', raw)
			const store = new AccountTravelStore('a', index, f.api('a'), storage)
			await store.refresh()
			assert.equal(store.getSnapshot().imported, true)
			assert.equal(
				await store.importGuest({
					items: [{ ...place, id: 'new-guest-place' }],
					record: emptyRecord(),
				}),
				null,
			)
			assert.equal(f.user('a').places.size, 0)
			assert.equal(storage.getItem('baro.travel-import.v1.a'), raw)
			assert.equal(f.calls.filter(c => c.method !== 'GET').length, 0)
		})
})

test('가져오기 재시도: 유효한 ID가 Object 상속 속성과 같아도 자기 매핑만 사용한다', async t => {
	for (const id of ['constructor', 'toString'])
		await t.test(id, async () => {
			const f = fixture(),
				storage = memory(),
				store = new AccountTravelStore('a', index, f.api('a'), storage)
			const item = { ...place, id, visits: [{ ...visit, id }] }
			await store.refresh()
			assert.equal(
				await store.importGuest({ items: [item], record: emptyRecord() }),
				null,
			)
			assert.equal(f.user('a').places.size, 1)
			assert.equal(f.user('a').places.get(id)?.id, id)
			assert.equal(f.user('a').places.get(id)?.visits?.[0].id, id)
			const ledger = JSON.parse(storage.getItem('baro.travel-import.v1.a')!)
			assert.equal(Object.hasOwn(ledger.placeIds, id), true)
			assert.equal(ledger.placeIds[id], id)
		})
})
test('가져오기 재시도: 마지막 조회에서 확정 장소의 삭제를 관찰하면 완료로 표시하지 않는다', async () => {
	const f = fixture(),
		storage = memory(),
		api = f.api('a')
	let removed = false
	const removing: TravelApi = {
		async request<T>(
			route: string,
			method = 'GET',
			body?: unknown,
			signal?: AbortSignal,
		) {
			if (
				!removed &&
				method === 'GET' &&
				route.startsWith('/travel-snapshot') &&
				f.user('a').places.get(place.id)?.visits?.length
			) {
				removed = true
				f.user('a').places.delete(place.id)
			}
			return api.request<T>(route, method, body, signal)
		},
	}
	const store = new AccountTravelStore('a', index, removing, storage)
	const guest = {
		items: [{ ...place, visits: [visit] }],
		record: emptyRecord(),
	}
	await store.refresh()
	assert.ok(await store.importGuest(guest))
	assert.equal(removed, true)
	assert.equal(f.user('a').places.size, 0)
	assert.equal(store.getSnapshot().imported, false)
	assert.equal(
		JSON.parse(storage.getItem('baro.travel-import.v1.a')!).completed,
		false,
	)
	assert.equal(
		f.calls.filter(c => c.route === '/places' && c.method === 'POST').length,
		1,
	)
})

test('가져오기 재시도: 최신 조회 대기 중 다른 탭이 바꾼 완료·진행 원장을 덮어쓰지 않는다', async t => {
	for (const completed of [true, false])
		await t.test(completed ? 'completed' : 'mapping', async () => {
			const f = fixture(),
				storage = memory(),
				api = f.api('a')
			const initial = {
				version: 2,
				owner: 'a',
				completed: false,
				placeIds: { [place.id]: 'first-target' },
				confirmedPlaces: [],
				confirmedVisits: {},
			}
			storage.setItem('baro.travel-import.v1.a', JSON.stringify(initial))
			const replacement = JSON.stringify({
				version: 2,
				owner: 'a',
				completed,
				placeIds: { [place.id]: 'other-tab-target' },
				confirmedPlaces: completed ? [place.id] : [],
				confirmedVisits: completed ? { [place.id]: [visit.id] } : {},
			})
			let interleave = false
			const changing: TravelApi = {
				async request<T>(
					route: string,
					method = 'GET',
					body?: unknown,
					signal?: AbortSignal,
				) {
					if (
						interleave &&
						method === 'GET' &&
						route.startsWith('/travel-snapshot')
					) {
						interleave = false
						storage.setItem('baro.travel-import.v1.a', replacement)
						if (completed)
							f.user('a').places.set('other-tab-target', {
								...place,
								id: 'other-tab-target',
								visits: [visit],
							})
					}
					return api.request<T>(route, method, body, signal)
				},
			}
			const store = new AccountTravelStore('a', index, changing, storage)
			await store.refresh()
			interleave = true
			const result = await store.importGuest({
				items: [{ ...place, visits: [visit] }],
				record: emptyRecord(),
			})
			if (completed) assert.equal(result, null)
			else assert.ok(result)
			assert.equal(store.getSnapshot().imported, completed)
			assert.equal(storage.getItem('baro.travel-import.v1.a'), replacement)
			assert.equal(f.calls.filter(c => c.method !== 'GET').length, 0)
			assert.equal(f.user('a').places.has('first-target'), false)
		})
})
