import test from 'node:test'
import assert from 'node:assert/strict'
import {
	AccountTravelGroupsStore,
	TRAVEL_GROUPS_KEY,
	restoreTravelGroups,
	serializeTravelGroups,
	validateTravelGroup,
	saveTravelGroup,
	removeTravelGroup,
	linkTravelGroupPlace,
	travelGroupPlaces,
	travelGroupTimelinePlaces,
	planGuestTravelGroups,
	travelGroupsCacheKey,
	type TravelGroup,
	type TravelGroupsProfile,
} from '../src/features/nearby/model/travelGroups.ts'
import {
	createGuestStorage,
	type GuestStorageLock,
} from '../src/features/nearby/model/guestTravelStorage.ts'
import {
	TravelApiError,
	type TravelApi,
} from '../src/features/nearby/model/travelCloud.ts'
import type { TravelPlace } from '../src/features/nearby/model/travelPlaces.ts'
const a: TravelGroup = {
	id: '11111111-1111-4111-8111-111111111111',
	name: '강릉 여행',
	startDate: '2026-12-01',
	endDate: '2026-12-03',
	placeIds: ['place-a'],
}
const b: TravelGroup = {
	...a,
	id: '22222222-2222-4222-8222-222222222222',
	name: '서울 여행',
	placeIds: ['place-b'],
}
const place: TravelPlace = {
	id: 'place-a',
	name: '숙소',
	address: '강릉시',
	lat: 37.7,
	lng: 128.8,
	note: '',
	visits: [
		{ id: 'before', date: '2026-11-30', note: '' },
		{ id: 'start', date: '2026-12-01', note: '' },
		{ id: 'end', date: '2026-12-03', note: '', inTimeline: false },
		{ id: 'after', date: '2026-12-04', note: '' },
	],
}
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
function storageFixture() {
	const data = new Map<string, string>()
	return {
		data,
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => {
			data.set(key, value)
		},
	}
}
function server(initial: TravelGroup[] = []) {
	const state = {
		profile: { groups: clone(initial), revision: 0 } as TravelGroupsProfile,
		puts: 0,
		gets: 0,
		failGet: false,
		beforePut: null as (() => void) | null,
	}
	const api: TravelApi = {
		async request<T>(path: string, method = 'GET', body?: unknown) {
			assert.equal(path, '/travel-groups')
			if (method === 'GET') {
				state.gets++
				if (state.failGet)
					throw new TravelApiError(404, 'not found', 'NOT_FOUND')
				return { data: clone(state.profile) } as T
			}
			state.puts++
			state.beforePut?.()
			state.beforePut = null
			const input = body as { groups: TravelGroup[]; expectedRevision: number }
			if (input.expectedRevision !== state.profile.revision)
				throw new TravelApiError(409, 'changed', 'REVISION_CONFLICT')
			state.profile = {
				groups: clone(input.groups),
				revision: state.profile.revision + 1,
			}
			return { data: clone(state.profile) } as T
		},
	}
	return { state, api }
}
function guestFixture(initial: TravelGroup[] = []) {
	let raw = serializeTravelGroups(initial),
		writes = 0,
		fail = false
	let tail = Promise.resolve()
	const lock: GuestStorageLock = async (_name, work) => {
		const before = tail
		let release!: () => void
		tail = new Promise(r => {
			release = r
		})
		await before
		try {
			return await work()
		} finally {
			release()
		}
	}
	const create = () => {
		const store = createGuestStorage({
			key: TRAVEL_GROUPS_KEY,
			initial: [] as TravelGroup[],
			read() {
				const r = restoreTravelGroups(raw)
				return { ...r, value: r.items }
			},
			write(items) {
				if (fail) throw new Error('quota')
				raw = serializeTravelGroups(items)
				writes++
			},
			withLock: lock,
		})
		store.refresh()
		return store
	}
	return {
		create,
		get raw() {
			return raw
		},
		get writes() {
			return writes
		},
		fail() {
			fail = true
		},
		setRaw(value: string) {
			raw = value
		},
	}
}

test('여행 이름·기간·한도를 검증하고 이름은 NFC/trim으로 정규화한다', () => {
	assert.equal(validateTravelGroup({ ...a, name: '  가  ' }).name, '가')
	assert.equal(
		validateTravelGroup({
			...a,
			startDate: '2024-02-29',
			endDate: '2024-02-29',
		}).startDate,
		'2024-02-29',
	)
	for (const bad of [
		{ name: ' ' },
		{ name: '가'.repeat(41) },
		{ startDate: '2023-02-29' },
		{ startDate: '' },
		{ endDate: '2026-11-30' },
		{ id: 'legacy-group' },
		{ placeIds: ['same', 'same'] },
		{ placeIds: Array.from({ length: 201 }, (_, i) => `p-${i}`) },
	])
		assert.throws(() => validateTravelGroup({ ...a, ...bad }))
})
test('손상·미지원 형식·중복 그룹은 원문을 덮어쓰지 않는 읽기 전용으로 복원한다', () => {
	for (const raw of [
		'{',
		JSON.stringify({ version: 2, items: [] }),
		JSON.stringify({ version: 1, items: [a, a] }),
	]) {
		const r = restoreTravelGroups(raw)
		assert.equal(r.readOnly, true)
		assert.deepEqual(r.items, [])
	}
	assert.deepEqual(restoreTravelGroups(null), {
		items: [],
		readOnly: false,
		warning: '',
	})
	assert.deepEqual(restoreTravelGroups(serializeTravelGroups([a])).items, [a])
})
test('선택 여행 지도는 연결한 장소만, 타임라인은 기간 양끝을 포함하며 원본 방문을 보존한다', () => {
	const original = clone(place),
		outside = { ...place, id: 'place-b' },
		group = { ...a, placeIds: ['place-a', 'deleted-place'] }
	assert.deepEqual(travelGroupPlaces([place, outside], group), [place])
	assert.deepEqual(
		travelGroupTimelinePlaces([place, outside], group)[0].visits?.map(
			v => v.id,
		),
		['start', 'end'],
	)
	assert.deepEqual(place, original)
	assert.equal(travelGroupPlaces([place], null)[0], place)
})
test('묶음 이름만 수정하면 다른 탭의 기간·추가 연결을 보존하고 삭제된 기존 연결을 되살리지 않는다', () => {
	const latest = { ...a, startDate: '2026-12-02', placeIds: ['place-c'] }
	const next = saveTravelGroup({ ...a, name: '새 이름' }, a)([latest])[0]
	assert.equal(next.name, '새 이름')
	assert.equal(next.startDate, '2026-12-02')
	assert.deepEqual(next.placeIds, ['place-c'])
})
test('같은 이름 또는 날짜 쌍을 동시에 다르게 수정하면 충돌하고 삭제된 여행을 재생성하지 않는다', () => {
	assert.throws(
		() =>
			saveTravelGroup(
				{ ...a, name: '내 이름' },
				a,
			)([{ ...a, name: '다른 이름' }]),
		/같은 여행/,
	)
	assert.throws(
		() =>
			saveTravelGroup(
				{ ...a, endDate: '2026-12-05' },
				a,
			)([{ ...a, startDate: '2026-12-02' }]),
		/같은 여행/,
	)
	assert.throws(
		() => saveTravelGroup({ ...a, name: '내 이름' }, a)([]),
		/삭제한 여행/,
	)
})
test('서로 다른 장소 연결·해제는 의도만 반영하고 같은 UUID 신규 충돌을 덮어쓰지 않는다', () => {
	const next = saveTravelGroup(
		{ ...a, placeIds: ['place-c'] },
		a,
	)([{ ...a, placeIds: ['place-a', 'place-b'] }])[0]
	assert.deepEqual(next.placeIds, ['place-b', 'place-c'])
	assert.throws(
		() => saveTravelGroup(a, null)([{ ...a, name: '기존' }]),
		/같은 여행/,
	)
	assert.deepEqual(saveTravelGroup(a, null)([a]), [a])
})
test('여행 삭제는 다른 여행·원본 장소에 영향을 주지 않고 변경된 대상은 보호한다', () => {
	assert.deepEqual(removeTravelGroup(a.id, a)([a, b]), [b])
	assert.throws(
		() => removeTravelGroup(a.id, a)([{ ...a, name: '편집됨' }]),
		/같은 여행/,
	)
	assert.equal(place.name, '숙소')
})
test('새 장소 연결은 삭제/성격이 바뀐 여행에 연결하지 않고 다른 장소 추가는 보존한다', () => {
	assert.throws(() => linkTravelGroupPlace(a.id, 'new', a)([]), /삭제한 여행/)
	assert.throws(
		() => linkTravelGroupPlace(a.id, 'new', a)([{ ...a, name: '다른 여행' }]),
		/같은 여행/,
	)
	assert.deepEqual(
		linkTravelGroupPlace(
			a.id,
			'new',
			a,
		)([{ ...a, placeIds: ['place-a', 'other'] }])[0].placeIds,
		['place-a', 'other', 'new'],
	)
})
test('게스트 두 탭의 여행 추가와 서로 다른 장소 연결을 잠금 안 최신 원본에 합친다', async () => {
	const f = guestFixture(),
		x = f.create(),
		y = f.create()
	assert.deepEqual(
		await Promise.all([
			x.update(saveTravelGroup(a)),
			y.update(saveTravelGroup(b)),
		]),
		[null, null],
	)
	x.refresh()
	y.refresh()
	assert.deepEqual(
		await Promise.all([
			x.update(linkTravelGroupPlace(a.id, 'new-a', a)),
			y.update(linkTravelGroupPlace(a.id, 'new-b', a)),
		]),
		[null, null],
	)
	assert.deepEqual(
		restoreTravelGroups(f.raw).items.find(g => g.id === a.id)?.placeIds,
		['place-a', 'new-a', 'new-b'],
	)
})
test('게스트 저장 실패는 메모리에 남기고 외부 storage 갱신이 입력을 버리지 않는다', async () => {
	const f = guestFixture([a]),
		x = f.create()
	f.fail()
	assert.equal(
		await x.update(saveTravelGroup({ ...a, name: '남길 입력' }, a)),
		null,
	)
	assert.match(x.getSnapshot().warning, /이번 방문/)
	assert.equal(restoreTravelGroups(f.raw).items[0].name, a.name)
	x.refresh()
	assert.equal(x.getSnapshot().value[0].name, '남길 입력')
})
test('게스트 손상 원본은 쓰기를 거절한다', async () => {
	const f = guestFixture()
	f.setRaw('{broken')
	const x = f.create()
	assert.ok(await x.update(saveTravelGroup(a)))
	assert.equal(f.writes, 0)
	assert.equal(f.raw, '{broken')
})
test('계정은 GET/PUT envelope·expectedRevision을 사용하고 다른 계정 캐시는 읽지 않는다', async () => {
	const f = server(),
		storage = storageFixture()
	storage.setItem(
		travelGroupsCacheKey('owner-a'),
		JSON.stringify({ version: 1, owner: 'owner-b', groups: [b] }),
	)
	const x = new AccountTravelGroupsStore('owner-a', f.api, storage)
	assert.deepEqual(x.getSnapshot().items, [])
	await x.refresh()
	assert.equal(await x.save(a, null), null)
	assert.equal(f.state.profile.revision, 1)
	assert.deepEqual(f.state.profile.groups, [a])
})
test('계정 두 클라이언트의 다른 여행 추가가 revision 경합 후 모두 남는다', async () => {
	const f = server(),
		x = new AccountTravelGroupsStore('a', f.api, storageFixture()),
		y = new AccountTravelGroupsStore('a', f.api, storageFixture())
	await Promise.all([x.refresh(), y.refresh()])
	assert.deepEqual(await Promise.all([x.save(a, null), y.save(b, null)]), [
		null,
		null,
	])
	assert.deepEqual(
		f.state.profile.groups.map(g => g.id),
		[a.id, b.id],
	)
	assert.equal(f.state.puts, 3)
})
test('계정의 이름/기간 독립 수정과 다른 장소 추가가 재시도에서도 보존된다', async () => {
	const f = server([a]),
		x = new AccountTravelGroupsStore('a', f.api, storageFixture()),
		y = new AccountTravelGroupsStore('a', f.api, storageFixture())
	await Promise.all([x.refresh(), y.refresh()])
	assert.deepEqual(
		await Promise.all([
			x.save({ ...a, name: '변경 이름' }, a),
			y.save(
				{ ...a, endDate: '2026-12-05', placeIds: [...a.placeIds, 'new'] },
				a,
			),
		]),
		[null, null],
	)
	assert.deepEqual(f.state.profile.groups[0], {
		...a,
		name: '변경 이름',
		endDate: '2026-12-05',
		placeIds: ['place-a', 'new'],
	})
})
test('계정 동일 필드 충돌은 PUT 없이 원본 입력을 유지할 오류를 반환한다', async () => {
	const f = server([a]),
		x = new AccountTravelGroupsStore('a', f.api, storageFixture())
	await x.refresh()
	f.state.profile = { groups: [{ ...a, name: '다른 이름' }], revision: 1 }
	assert.match((await x.save({ ...a, name: '내 이름' }, a)) || '', /같은 여행/)
	assert.equal(f.state.puts, 0)
	assert.equal(x.getSnapshot().connected, true)
	assert.equal(x.getSnapshot().items[0].name, '다른 이름')
})
test('계정에서 삭제한 여행이나 장소 참조는 오래된 편집으로 부활하지 않는다', async () => {
	const f = server([a]),
		x = new AccountTravelGroupsStore('a', f.api, storageFixture())
	await x.refresh()
	f.state.profile = { groups: [{ ...a, placeIds: [] }], revision: 1 }
	assert.equal(await x.save({ ...a, name: '이름 수정' }, a), null)
	assert.deepEqual(f.state.profile.groups[0].placeIds, [])
	f.state.profile = { groups: [], revision: 3 }
	assert.match((await x.save(a, a)) || '', /삭제한 여행/)
	assert.equal(f.state.profile.groups.length, 0)
})
test('미배포 API404는 준비 안내·읽기 전용 상태이고 PUT하지 않는다', async () => {
	const f = server()
	f.state.failGet = true
	const x = new AccountTravelGroupsStore('a', f.api, storageFixture())
	await x.refresh()
	assert.equal(x.getSnapshot().connected, false)
	assert.match(x.getSnapshot().warning, /아직 준비/)
	assert.ok(await x.save(a, null))
	assert.equal(f.state.puts, 0)
})
test('계정 전환 뒤 도착한 이전 응답은 화면/캐시에 쓰지 않는다', async () => {
	let finish!: () => void
	const storage = storageFixture(),
		api: TravelApi = {
			request: <T>() =>
				new Promise<T>(resolve => {
					finish = () => resolve({ data: { groups: [a], revision: 1 } } as T)
				}),
		}
	const x = new AccountTravelGroupsStore('old', api, storage),
		pending = x.refresh()
	x.dispose()
	finish()
	await pending
	assert.deepEqual(x.getSnapshot().items, [])
	assert.equal(storage.data.size, 0)
})
function completedPlaces(
	storage: ReturnType<typeof storageFixture>,
	owner = 'a',
) {
	storage.setItem(
		`baro.travel-import.v1.${owner}`,
		JSON.stringify({
			version: 2,
			owner,
			completed: true,
			placeIds: { 'place-a': 'account-place' },
		}),
	)
}
const importedPlace = { ...place, id: 'account-place' }
test('기기 묶음 가져오기는 완료된 장소 ID매핑만 사용하고 원본을 바꾸지 않는다', async () => {
	const f = server(),
		storage = storageFixture()
	completedPlaces(storage)
	storage.setItem(TRAVEL_GROUPS_KEY, serializeTravelGroups([a]))
	const raw = storage.getItem(TRAVEL_GROUPS_KEY)
	const x = new AccountTravelGroupsStore('a', f.api, storage)
	await x.refresh()
	assert.equal(await x.importGuest([a], [importedPlace]), null)
	assert.deepEqual(f.state.profile.groups[0].placeIds, ['account-place'])
	assert.equal(storage.getItem(TRAVEL_GROUPS_KEY), raw)
})
test('불완료/다른 계정 장소 영수증·누락된 원격 장소는 묶음 가져오기를 전체 중단한다', () => {
	const storage = storageFixture()
	assert.throws(
		() => planGuestTravelGroups([a], 'a', storage, [importedPlace]),
		/먼저/,
	)
	completedPlaces(storage, 'b')
	assert.throws(
		() => planGuestTravelGroups([a], 'a', storage, [importedPlace]),
		/먼저/,
	)
	completedPlaces(storage)
	assert.throws(
		() => planGuestTravelGroups([a], 'a', storage, []),
		/삭제한 장소/,
	)
})
test('완료한 기기 묶음은 계정에서 삭제해도 재가져오기로 부활하지 않는다', async () => {
	const f = server(),
		storage = storageFixture()
	completedPlaces(storage)
	const x = new AccountTravelGroupsStore('a', f.api, storage)
	await x.refresh()
	await x.importGuest([a], [importedPlace])
	f.state.profile = { groups: [], revision: 2 }
	const puts = f.state.puts
	assert.match((await x.importGuest([a], [importedPlace])) || '', /이미/)
	assert.equal(f.state.puts, puts)
	assert.deepEqual(f.state.profile.groups, [])
})
test('가져오기 영수증 저장 실패는 계정 PUT 이전에 중단한다', async () => {
	const f = server(),
		storage = storageFixture()
	completedPlaces(storage)
	const x = new AccountTravelGroupsStore('a', f.api, {
		...storage,
		setItem() {
			throw new Error('quota')
		},
	})
	await x.refresh()
	assert.ok(await x.importGuest([a], [importedPlace]))
	assert.equal(f.state.puts, 0)
})
test('기존 계정 그룹 ID충돌은 덮어쓰지 않고 다음 가져오기도 모호한 대상을 인정하지 않는다', async () => {
	const f = server([{ ...a, name: '다른 계정 여행' }]),
		storage = storageFixture()
	completedPlaces(storage)
	const x = new AccountTravelGroupsStore('a', f.api, storage)
	await x.refresh()
	assert.ok(await x.importGuest([a], [importedPlace]))
	assert.ok(await x.importGuest([a], [importedPlace]))
	assert.equal(f.state.puts, 0)
	assert.equal(f.state.profile.groups[0].name, '다른 계정 여행')
})

test('서버와 같이 UUID 대소문자·NFC·제어문자·지원하지 않는 필드를 검증한다', () => {
	const id = 'A1111111-1111-4111-8111-111111111111'
	assert.equal(validateTravelGroup({ ...a, id }).id, id.toLowerCase())
	assert.equal(
		restoreTravelGroups(
			JSON.stringify({
				version: 1,
				items: [
					{ ...a, id },
					{ ...a, id: id.toLowerCase() },
				],
			}),
		).readOnly,
		true,
	)
	for (const name of ['여행\n줄바꿈', '😀'.repeat(21)])
		assert.throws(() => validateTravelGroup({ ...a, name }))
	assert.equal(
		restoreTravelGroups(
			JSON.stringify({ version: 1, items: [{ ...a, futureField: true }] }),
		).readOnly,
		true,
	)
})
test('여행 묶음 한도 도달은 기존 계정 연결을 끊거나 일부 저장하지 않는다', async () => {
	const groups = Array.from({ length: 50 }, (_, i) => ({
		...a,
		id: `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`,
	}))
	const f = server(groups),
		x = new AccountTravelGroupsStore('a', f.api, storageFixture())
	await x.refresh()
	assert.match((await x.save(b, null)) || '', /최대 50개/)
	assert.equal(f.state.puts, 0)
	assert.equal(x.getSnapshot().connected, true)
})
test('가져오기 응답 유실 뒤 계정 여행 삭제는 재시도로 생성하지 않는다', async () => {
	const f = server(),
		storage = storageFixture()
	completedPlaces(storage)
	const rawApi = f.api.request.bind(f.api)
	let loseResponse = true
	const api: TravelApi = {
		async request<T>(
			path: string,
			method = 'GET',
			body?: unknown,
			signal?: AbortSignal,
		) {
			const response = await rawApi<T>(path, method, body, signal)
			if (method === 'PUT' && loseResponse) {
				loseResponse = false
				throw new TypeError('response lost')
			}
			return response
		},
	}
	const x = new AccountTravelGroupsStore('a', api, storage)
	await x.refresh()
	assert.ok(await x.importGuest([a], [importedPlace]))
	assert.equal(f.state.puts, 1)
	f.state.profile = { groups: [], revision: 2 }
	await x.refresh()
	assert.ok(await x.importGuest([a], [importedPlace]))
	assert.equal(f.state.puts, 1)
	assert.deepEqual(f.state.profile.groups, [])
})
test('이전 저장 완료 확인 재시도는 같은 내용일 때만 인정하며 원본 장소는 다시 만들지 않는다', async () => {
	const f = server(),
		storage = storageFixture()
	completedPlaces(storage)
	let failCompleted = true
	const x = new AccountTravelGroupsStore('a', f.api, {
		...storage,
		setItem(key, value) {
			if (
				key.includes('groups-import') &&
				JSON.parse(value).completed &&
				failCompleted
			) {
				failCompleted = false
				throw new Error('quota')
			}
			storage.setItem(key, value)
		},
	})
	await x.refresh()
	assert.match((await x.importGuest([a], [importedPlace])) || '', /완료 상태/)
	assert.equal(f.state.puts, 1)
	assert.equal(await x.importGuest([a], [importedPlace]), null)
	assert.equal(f.state.puts, 1)
})

test('저장 직전 최신 조회가 실패하면 캐시는 유지하고 다음 쓰기를 잠근다', async () => {
	const f = server([a]),
		storage = storageFixture(),
		x = new AccountTravelGroupsStore('a', f.api, storage)
	await x.refresh()
	const cached = storage.getItem(travelGroupsCacheKey('a'))
	f.state.failGet = true
	assert.ok(await x.save({ ...a, name: '바꾸려던 이름' }, a))
	assert.equal(x.getSnapshot().connected, false)
	assert.equal(storage.getItem(travelGroupsCacheKey('a')), cached)
	assert.equal(f.state.puts, 0)
	assert.equal(x.getSnapshot().items[0].name, a.name)
})
