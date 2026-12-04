import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
	AccountTravelStore,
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
function fixture() {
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
		fail(value: typeof fail) {
			fail = value
		},
		peak: () => peakVisits,
	}
}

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

test('100개씩 페이지를 읽고 방문 조회 동시 요청은 4개로 제한한다', async () => {
	const f = fixture()
	for (let i = 0; i < 105; i++)
		f.user('a').places.set(`saved-${i}`, { ...place, id: `saved-${i}` })
	const result = await fetchCloudSnapshot(
		f.api('a'),
		index,
		new AbortController().signal,
	)
	assert.equal(result.items.length, 105)
	assert.equal(f.calls.filter(c => c.route === '/places').length, 2)
	assert.ok(f.peak() <= 4)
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
