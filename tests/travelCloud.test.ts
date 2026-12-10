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
function fixture({ legacy = false } = {}) {
	const users = new Map<
		string,
		{
			places: Map<string, TravelPlace>
			regions: Map<
				string,
				{ regionId: string; visited: boolean; color: string | null }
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
		const body = init?.body ? JSON.parse(String(init.body)) : null
		if (body) assert.equal('user_id' in body, false)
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
			if (method === 'DELETE') {
				state.regions.delete(id)
				return new Response(null, { status: 204 })
			}
			state.regions.set(id, { regionId: id, ...body })
			return Response.json({ data: state.regions.get(id) })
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
		regions: { regionId: string; visited: boolean; color: 'red' | null }[]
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
async function editingPair() {
	const f = fixture()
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
			body: { date: '2026-12-02', inTimeline: true },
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
		body: { note: '' },
	})
	assert.equal(f.user('a').places.get(place.id)?.note, '')
	assert.equal(
		await second.saveVisit(place.id, { ...visit, note: '' }, visit),
		null,
	)
	assert.deepEqual(requests.pop(), {
		path: `/places/${place.id}/visits/${visit.id}`,
		method: 'PATCH',
		body: { note: '' },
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
		first = new AccountTravelStore('a', index, f.api('a'), memory()),
		second = new AccountTravelStore('a', index, f.api('a'), memory())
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
			toggleTravelMapVisit(first.getSnapshot().record, index, '32060'),
		),
		null,
	)
	assert.deepEqual(f.user('a').regions.get('32060'), {
		regionId: '32060',
		visited: true,
		color: null,
	})
	assert.deepEqual(f.user('a').regions.get('11110'), {
		regionId: '11110',
		visited: true,
		color: 'red',
	})
	await second.refresh()
	assert.ok(second.getSnapshot().record.visitedDistrictIds.includes('32060'))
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
