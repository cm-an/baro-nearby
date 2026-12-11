import test from 'node:test'
import assert from 'node:assert/strict'
import { BRANDS, CATEGORIES } from '../src/features/nearby/model/catalog.ts'
import {
	createPlaceFavorite,
	createSearchFavorite,
	serializeFavoritesList,
	updatePlaceFavoriteNotes,
} from '../src/features/nearby/model/favorites.ts'
import { serializeSavedLocations } from '../src/features/nearby/model/locations.ts'
import {
	emptyNearbyProfile,
	encodeNearbyProfile,
	readNearbyProfile,
	readStoredFavorites,
	readStoredLocations,
	mergeNearbyGuest,
	nearbyImportId,
} from '../src/features/nearby/model/nearbyProfile.ts'
import {
	AccountNearbyStore,
	nearbyCacheKey,
} from '../src/features/nearby/model/nearbyCloud.ts'
import {
	TravelApiError,
	type TravelApi,
} from '../src/features/nearby/model/travelCloud.ts'
import {
	defaultSearchPreferences,
	readSearchPreferences,
	serializeSearchPreferences,
	resolveSearchPreferences,
} from '../src/features/nearby/model/searchPreferences.ts'
import {
	serializeSearchShortcuts,
	restoreSearchShortcuts,
	resolveSearchShortcut,
} from '../src/features/nearby/model/searchShortcuts.ts'
import type { NearbyProfile } from '../src/features/nearby/model/nearbyProfile.ts'
import type {
	Place,
	PlaceFavorite,
} from '../src/features/nearby/model/types.ts'
const home = {
	id: 'home',
	name: '집',
	address: '서울 중구',
	lat: 37.5,
	lng: 127,
}
const shop = createPlaceFavorite(
	{
		id: '123',
		name: '김밥천국 종로점',
		address: '서울 종로',
		lat: 37.6,
		lng: 127,
		source: 'kakao',
		distance: 100,
	} as Place,
	createSearchFavorite('김밥천국', [])!,
)!
const withNotes = (note: string, tags: string[]) =>
	updatePlaceFavoriteNotes([shop], shop.id, note, tags)[0]
function memory() {
	const rows = new Map<string, string>()
	return {
		rows,
		getItem: (key: string) => rows.get(key) ?? null,
		setItem: (key: string, v: string) => {
			rows.set(key, v)
		},
	}
}
function fixture() {
	const storage = memory(),
		users = new Map<string, NearbyProfile>(),
		calls: { owner: string; method: string }[] = []
	let offline = false,
		beforePut: (() => void) | null = null,
		waitGet: (() => Promise<void>) | null = null
	const user = (owner: string) => users.get(owner) ?? emptyNearbyProfile()
	const api = (owner: string): TravelApi => ({
		async request<T>(
			path: string,
			method = 'GET',
			body?: unknown,
			signal?: AbortSignal,
		) {
			assert.equal(path, '/nearby-profile')
			calls.push({ owner, method })
			if (offline) throw new TypeError('offline')
			if (method === 'GET' && waitGet) await waitGet()
			signal?.throwIfAborted()
			if (method === 'PUT') {
				beforePut?.()
				beforePut = null
				const value = body as ReturnType<typeof encodeNearbyProfile>
				assert.equal('user_id' in value, false)
				if (value.expectedRevision !== user(owner).revision)
					throw new TravelApiError(409, '충돌')
				users.set(
					owner,
					readNearbyProfile({ ...value, revision: value.expectedRevision + 1 }),
				)
			}
			const p = user(owner)
			return {
				data: JSON.parse(
					JSON.stringify({ ...encodeNearbyProfile(p), revision: p.revision }),
				),
			} as T
		},
	})
	const store = (owner = 'a') =>
		new AccountNearbyStore(owner, api(owner), storage)
	return {
		users,
		storage,
		calls,
		user,
		store,
		setOffline: (v: boolean) => {
			offline = v
		},
		conflict: (fn: () => void) => {
			beforePut = fn
		},
		wait: (fn: (() => Promise<void>) | null) => {
			waitGet = fn
		},
	}
}
test('브랜드·검색어·매장 메모·태그·저장 위치를 손실 없이 왕복하고 빈 계정에는 기본 즐겨찾기를 넣지 않는다', () => {
	const p = {
		...emptyNearbyProfile(),
		favorites: [
			BRANDS[0],
			createSearchFavorite('동네빵집', [])!,
			withNotes('창가 자리', ['맛집']),
		],
		locations: [home],
	}
	assert.deepEqual(
		readNearbyProfile({ ...encodeNearbyProfile(p), revision: 0 }),
		p,
	)
	assert.deepEqual(readStoredFavorites(serializeFavoritesList([])), [])
	assert.deepEqual(readStoredLocations(serializeSavedLocations([home])), [home])
	assert.deepEqual(
		readNearbyProfile({
			...encodeNearbyProfile(emptyNearbyProfile()),
			revision: 0,
		}).favorites,
		[],
	)
})
test('지원하지 않는 버전·잘린 항목·중복·미지 필드는 가져오기 전에 거절해 원본을 보호한다', () => {
	for (const raw of [
		'{bad',
		'{"version":5,"items":[]}',
		'{"version":4,"items":[{"type":"brand","id":"gone"}]}',
		JSON.stringify({
			version: 4,
			items: [{ type: 'query', query: '가게', future: '보존' }],
		}),
	])
		assert.throws(() => readStoredFavorites(raw))
	assert.throws(() =>
		readStoredFavorites(
			JSON.stringify({
				version: 4,
				items: [
					{ type: 'query', query: '가게' },
					{ type: 'query', query: '가게' },
				],
			}),
		),
	)
	assert.throws(() =>
		readStoredLocations(
			JSON.stringify({ version: 1, items: [home, { ...home, id: 'other' }] }),
		),
	)
	assert.throws(() =>
		readStoredLocations(JSON.stringify({ version: 2, items: [home] })),
	)
})
test('기기 가져오기는 계정 순서와 메모·태그를 보존하며 같은 이름의 다른 위치와 ID 충돌을 구분한다', async () => {
	const account = {
		...emptyNearbyProfile(),
		favorites: [withNotes('계정 메모', ['맛집']), BRANDS[0]],
		locations: [home],
	}
	const guest = {
		favorites: [withNotes('기기 메모', ['맛집', '추천']), BRANDS[1]],
		locations: [{ ...home, lat: 38, lng: 128 }],
	}
	const original = JSON.stringify({ account, guest })
	const merged = await mergeNearbyGuest(account, guest)
	assert.deepEqual(
		merged.favorites.map(v => v.id),
		[shop.id, BRANDS[0].id, BRANDS[1].id],
	)
	assert.equal(
		'note' in merged.favorites[0] && merged.favorites[0].note,
		'계정 메모\n\n기기 메모',
	)
	assert.deepEqual('tags' in merged.favorites[0] && merged.favorites[0].tags, [
		'맛집',
		'추천',
	])
	assert.equal(merged.locations[1].name, '집 (기기)')
	assert.match(merged.locations[1].id, /^import-/)
	assert.equal(JSON.stringify({ account, guest }), original)
	assert.deepEqual(await mergeNearbyGuest(account, guest), merged)
	assert.equal(await mergeNearbyGuest(merged, guest), merged)
	const deleted = { ...merged, favorites: [], locations: [] }
	assert.equal(
		await mergeNearbyGuest(deleted, guest),
		deleted,
		'반복 가져오기로 삭제한 항목을 복원하지 않음',
	)
})
test('동일 위치는 합치고 한도를 넘는 메모·태그·위치 가져오기는 전체 중단한다', async () => {
	const p = { ...emptyNearbyProfile(), locations: [home] }
	assert.equal(
		(
			await mergeNearbyGuest(p, {
				favorites: [],
				locations: [{ ...home, id: 'other' }],
			})
		).locations.length,
		1,
	)
	await assert.rejects(
		() =>
			mergeNearbyGuest(
				{ ...p, favorites: [withNotes('a'.repeat(600), [])] },
				{ favorites: [withNotes('b'.repeat(600), [])], locations: [] },
			),
		/1000/,
	)
	await assert.rejects(
		() =>
			mergeNearbyGuest(
				{ ...p, favorites: [withNotes('', ['1', '2', '3'])] },
				{ favorites: [withNotes('', ['4', '5', '6'])], locations: [] },
			),
		/5/,
	)
	await assert.rejects(
		() =>
			mergeNearbyGuest(
				{
					...p,
					locations: Array.from({ length: 20 }, (_, i) => ({
						...home,
						id: `a-${i}`,
						name: `위치${i}`,
					})),
				},
				{ favorites: [], locations: [{ ...home, id: 'new' }] },
			),
		/한도/,
	)
})
test('브랜드 이미지·설명 갱신은 기기 가져오기 영수증을 바꾸지 않는다', async () => {
	const first = { favorites: [BRANDS[0]], locations: [home] }
	assert.equal(
		await nearbyImportId(first),
		await nearbyImportId({
			...first,
			favorites: [
				{ ...BRANDS[0], name: '새 이름', logoSrc: '/brands/new.svg' },
			],
		}),
	)
})
test('로그인 시 읽기만 수행하고 명시적 가져오기는 양쪽 자료를 원자적으로 보관한다', async () => {
	const f = fixture(),
		store = f.store()
	f.storage.setItem('baro.favorites.v4', serializeFavoritesList([shop]))
	f.storage.setItem('baro.locations.v1', serializeSavedLocations([home]))
	const raw = new Map(f.storage.rows)
	await store.refresh()
	assert.equal(
		f.calls.every(v => v.method === 'GET'),
		true,
	)
	assert.deepEqual(store.getSnapshot().profile.favorites, [])
	assert.equal(
		await store.importGuest({ favorites: [shop], locations: [home] }),
		null,
	)
	assert.equal(f.calls.filter(v => v.method === 'PUT').length, 1)
	assert.equal(f.user('a').favorites.length, 1)
	assert.equal(f.user('a').locations.length, 1)
	for (const [key, value] of raw) assert.equal(f.storage.getItem(key), value)
	await store.setFavorite(shop, false)
	await store.importGuest({ favorites: [shop], locations: [home] })
	assert.equal(f.user('a').favorites.length, 0)
})
test('두 기기의 추가·순서·메모·위치 편집이 다음 동기화에 반영된다', async () => {
	const f = fixture(),
		a = f.store(),
		b = f.store()
	await Promise.all([a.refresh(), b.refresh()])
	assert.equal(await a.setFavorite(BRANDS[0], true), null)
	assert.equal(await b.setFavorite(shop, true), null)
	assert.deepEqual(
		f.user('a').favorites.map(v => v.id),
		[BRANDS[0].id, shop.id],
	)
	await b.saveNotes(shop.id, '주차 가능', ['추천'])
	await a.moveFavorite(shop.id, -1)
	await a.saveLocation(home, null)
	await b.refresh()
	assert.equal(b.getSnapshot().profile.favorites[0].id, shop.id)
	const saved = b.getSnapshot().profile.favorites[0]
	assert.equal('note' in saved && saved.note, '주차 가능')
	await b.saveLocation({ ...home, name: '우리집' }, home)
	await a.refresh()
	assert.equal(a.getSnapshot().profile.locations[0].name, '우리집')
	await b.removeLocation(home.id)
	const removed = await a.saveLocation(home, home)
	assert.ok('error' in removed)
	assert.match(removed.error, /삭제/)
	assert.deepEqual(f.user('a').locations, [])
})
test('계정 주변 편집: 열린 두 폼의 메모·태그 변경은 각자가 바꾼 필드만 저장한다', async () => {
	const f = fixture()
	f.users.set('a', {
		...emptyNearbyProfile(),
		favorites: [withNotes('원본 메모', ['원본 태그'])],
	})
	const a = f.store(),
		b = f.store()
	await Promise.all([a.refresh(), b.refresh()])
	const originalA = structuredClone(
		a.getSnapshot().profile.favorites[0],
	) as PlaceFavorite
	const originalB = structuredClone(
		b.getSnapshot().profile.favorites[0],
	) as PlaceFavorite
	assert.equal(
		await a.saveNotes(
			shop.id,
			'A 기기 수정 메모',
			originalA.tags || [],
			originalA,
		),
		null,
	)
	assert.equal(
		await b.saveNotes(
			shop.id,
			originalB.note || '',
			['B 기기 태그'],
			originalB,
		),
		null,
	)
	const saved = f.user('a').favorites[0] as PlaceFavorite
	assert.equal(saved.note, 'A 기기 수정 메모')
	assert.deepEqual(saved.tags, ['B 기기 태그'])
})
test('계정 주변 편집: 같은 메모·태그의 충돌은 PUT 없이 거절하고 같은 목표 값과 빈 값은 멱등 저장한다', async t => {
	for (const field of ['note', 'tags'] as const) {
		await t.test(field, async () => {
			const f = fixture()
			f.users.set('a', {
				...emptyNearbyProfile(),
				favorites: [withNotes('원본 메모', ['원본 태그'])],
			})
			const a = f.store(),
				b = f.store()
			await Promise.all([a.refresh(), b.refresh()])
			const original = structuredClone(
				b.getSnapshot().profile.favorites[0],
			) as PlaceFavorite
			const first = {
				note: field === 'note' ? 'A 메모' : original.note!,
				tags: field === 'tags' ? ['A 태그'] : original.tags!,
			}
			assert.equal(
				await a.saveNotes(shop.id, first.note, first.tags, original),
				null,
			)
			const writes = f.calls.filter(v => v.method === 'PUT').length
			const error = await b.saveNotes(
				shop.id,
				field === 'note' ? 'B 메모' : original.note!,
				field === 'tags' ? ['B 태그'] : original.tags!,
				original,
			)
			assert.match(error || '', /충돌|다른 기기/)
			assert.equal(f.calls.filter(v => v.method === 'PUT').length, writes)
			assert.equal(b.getSnapshot().connected, true)
			assert.equal(
				await b.saveNotes(shop.id, first.note, first.tags, original),
				null,
			)
			assert.equal(
				f.calls.filter(v => v.method === 'PUT').length,
				writes,
				'동일 목표 값은 다시 쓰지 않음',
			)
			await b.refresh()
			const latest = b.getSnapshot().profile.favorites[0] as PlaceFavorite
			assert.equal(await b.saveNotes(shop.id, '', [], latest), null)
			const emptied = f.user('a').favorites[0] as PlaceFavorite
			assert.equal(emptied.note || '', '')
			assert.deepEqual(emptied.tags || [], [])
		})
	}
})
test('계정 주변 편집: 이름·주소 좌표는 독립 병합하고 저장 결과도 최신 병합 위치를 반환한다', async () => {
	const f = fixture()
	f.users.set('a', { ...emptyNearbyProfile(), locations: [home] })
	const a = f.store(),
		b = f.store()
	await Promise.all([a.refresh(), b.refresh()])
	const original = structuredClone(b.getSnapshot().profile.locations[0])
	const moved = { ...home, address: '바뀐 집 주소', lat: 37.61, lng: 126.91 }
	assert.deepEqual(await a.saveLocation(moved, home), { location: moved })
	assert.deepEqual(
		await b.saveLocation({ ...original, name: '우리집' }, original),
		{ location: { ...moved, name: '우리집' } },
	)
	assert.deepEqual(f.user('a').locations, [{ ...moved, name: '우리집' }])
})
test('계정 주변 편집: 같은 위치 이름·주소 좌표의 충돌은 거절하고 위치 묶음 일부 일치로 통과시키지 않는다', async t => {
	for (const field of ['name', 'location'] as const) {
		await t.test(field, async () => {
			const f = fixture()
			f.users.set('a', { ...emptyNearbyProfile(), locations: [home] })
			const a = f.store(),
				b = f.store()
			await Promise.all([a.refresh(), b.refresh()])
			const first =
				field === 'name'
					? { ...home, name: 'A의 집' }
					: { ...home, address: '같은 주소', lng: 126.9 }
			const second =
				field === 'name'
					? { ...home, name: 'B의 집' }
					: { ...home, address: '같은 주소', lat: 37.7, lng: 126.9 }
			assert.deepEqual(await a.saveLocation(first, home), { location: first })
			const writes = f.calls.filter(v => v.method === 'PUT').length
			const result = await b.saveLocation(second, home)
			assert.ok('error' in result)
			assert.match(result.error, /충돌|다른 기기/)
			assert.equal(f.calls.filter(v => v.method === 'PUT').length, writes)
			assert.deepEqual(f.user('a').locations, [first])
			assert.deepEqual(await b.saveLocation(first, home), { location: first })
			assert.equal(f.calls.filter(v => v.method === 'PUT').length, writes)
		})
	}
})
test('계정 주변 편집: 원격 삭제와 재조회 뒤에도 열린 매장·위치 폼은 기록을 재생성하지 않는다', async t => {
	for (const refresh of [false, true]) {
		await t.test(refresh ? '삭제 후 재조회' : '오래된 캐시', async () => {
			const f = fixture()
			f.users.set('a', {
				...emptyNearbyProfile(),
				favorites: [shop],
				locations: [home],
			})
			const a = f.store(),
				b = f.store()
			await Promise.all([a.refresh(), b.refresh()])
			const original = structuredClone(
				b.getSnapshot().profile.favorites[0],
			) as PlaceFavorite
			await a.setFavorite(shop, false)
			await a.removeLocation(home.id)
			if (refresh) await b.refresh()
			const writes = f.calls.filter(v => v.method === 'PUT').length
			assert.match(
				(await b.saveNotes(shop.id, '삭제 후 입력', [], original)) || '',
				/삭제|해제/,
			)
			const result = await b.saveLocation(
				{ ...home, name: '삭제 후 입력' },
				home,
			)
			assert.ok('error' in result)
			assert.match(result.error, /삭제/)
			assert.equal(f.calls.filter(v => v.method === 'PUT').length, writes)
			assert.deepEqual(f.user('a').favorites, [])
			assert.deepEqual(f.user('a').locations, [])
		})
	}
})
test('계정 주변 편집: revision 충돌 재시도도 최초 원본으로 독립 필드만 합치고 같은 필드 변경은 멈춘다', async t => {
	await t.test('메모 변경은 충돌 중 추가된 태그 보존', async () => {
		const f = fixture()
		f.users.set('a', {
			...emptyNearbyProfile(),
			favorites: [withNotes('원본', ['원본'])],
		})
		const store = f.store()
		await store.refresh()
		const original = structuredClone(
			store.getSnapshot().profile.favorites[0],
		) as PlaceFavorite
		f.conflict(() =>
			f.users.set('a', {
				...f.user('a'),
				revision: 1,
				favorites: [withNotes('원본', ['원격 태그'])],
			}),
		)
		assert.equal(
			await store.saveNotes(shop.id, '사용자 메모', ['원본'], original),
			null,
		)
		assert.deepEqual(f.user('a').favorites, [
			withNotes('사용자 메모', ['원격 태그']),
		])
		assert.equal(f.calls.filter(v => v.method === 'PUT').length, 2)
	})
	await t.test('위치 이름 변경은 충돌 중 변경된 주소 보존', async () => {
		const f = fixture()
		f.users.set('a', { ...emptyNearbyProfile(), locations: [home] })
		const store = f.store()
		await store.refresh()
		const moved = { ...home, address: '원격 주소', lat: 37.7, lng: 127.3 }
		f.conflict(() =>
			f.users.set('a', { ...f.user('a'), revision: 1, locations: [moved] }),
		)
		assert.deepEqual(
			await store.saveLocation({ ...home, name: '새 이름' }, home),
			{ location: { ...moved, name: '새 이름' } },
		)
		assert.equal(f.calls.filter(v => v.method === 'PUT').length, 2)
	})
	await t.test('재시도 중 같은 메모 변경은 두 번째 PUT 없이 중단', async () => {
		const f = fixture()
		f.users.set('a', {
			...emptyNearbyProfile(),
			favorites: [withNotes('원본', [])],
		})
		const store = f.store()
		await store.refresh()
		const original = structuredClone(
			store.getSnapshot().profile.favorites[0],
		) as PlaceFavorite
		f.conflict(() =>
			f.users.set('a', {
				...f.user('a'),
				revision: 1,
				favorites: [withNotes('원격 메모', [])],
			}),
		)
		assert.match(
			(await store.saveNotes(shop.id, '사용자 메모', [], original)) || '',
			/충돌|다른 기기/,
		)
		assert.equal(f.calls.filter(v => v.method === 'PUT').length, 1)
		assert.equal((f.user('a').favorites[0] as PlaceFavorite).note, '원격 메모')
	})
})
test('계정 주변 편집: 변경 없는 오래된 폼은 쓰지 않고 최신 기록·위치를 돌려준다', async () => {
	const f = fixture()
	f.users.set('a', {
		...emptyNearbyProfile(),
		favorites: [shop],
		locations: [home],
	})
	const store = f.store()
	await store.refresh()
	const original = structuredClone(
		store.getSnapshot().profile.favorites[0],
	) as PlaceFavorite
	const moved = {
		...home,
		name: '원격 이름',
		address: '원격 주소',
		lat: 37.7,
		lng: 127.3,
	}
	f.users.set('a', {
		...f.user('a'),
		revision: 1,
		favorites: [withNotes('원격 메모', ['원격 태그'])],
		locations: [moved],
	})
	assert.equal(
		await store.saveNotes(
			shop.id,
			original.note || '',
			original.tags || [],
			original,
		),
		null,
	)
	assert.deepEqual(await store.saveLocation(home, home), { location: moved })
	assert.equal(f.calls.filter(v => v.method === 'PUT').length, 0)
	assert.equal(
		(store.getSnapshot().profile.favorites[0] as PlaceFavorite).note,
		'원격 메모',
	)
})
test('계정 주변 편집: 신규 위치의 같은 ID 재시도는 동일 값만 멱등 허용한다', async () => {
	const f = fixture(),
		store = f.store()
	await store.refresh()
	assert.deepEqual(await store.saveLocation(home, null), { location: home })
	const writes = f.calls.filter(v => v.method === 'PUT').length
	assert.deepEqual(await store.saveLocation(home, null), { location: home })
	assert.equal(f.calls.filter(v => v.method === 'PUT').length, writes)
	const conflict = await store.saveLocation(
		{ ...home, name: '다른 신규 위치' },
		null,
	)
	assert.ok('error' in conflict)
	assert.match(conflict.error, /충돌|다른/)
	assert.deepEqual(f.user('a').locations, [home])
	assert.equal(f.calls.filter(v => v.method === 'PUT').length, writes)
})
test('계정 주변 편집: 중복 위치 이름의 입력 오류는 연결과 폼 재시도를 막지 않는다', async () => {
	const f = fixture(),
		store = f.store()
	f.users.set('a', {
		...emptyNearbyProfile(),
		locations: [home, { ...home, id: 'office', name: '회사' }],
	})
	await store.refresh()
	const result = await store.saveLocation({ ...home, name: '회사' }, home)
	assert.ok('error' in result)
	assert.match(result.error, /같은 이름/)
	assert.equal(f.calls.filter(v => v.method === 'PUT').length, 0)
	assert.equal(store.getSnapshot().connected, true)
	assert.deepEqual(
		await store.saveLocation({ ...home, name: '부모님 댁' }, home),
		{ location: { ...home, name: '부모님 댁' } },
	)
})
test('revision 충돌은 최신 자료에 선택한 작업만 재적용해 다른 기기의 추가를 유지한다', async () => {
	const f = fixture(),
		a = f.store()
	await a.refresh()
	f.conflict(() => {
		f.users.set('a', {
			...emptyNearbyProfile(),
			revision: 1,
			favorites: [BRANDS[1]],
		})
	})
	assert.equal(await a.setFavorite(BRANDS[0], true), null)
	assert.deepEqual(
		f.user('a').favorites.map(v => v.id),
		[BRANDS[1].id, BRANDS[0].id],
	)
	assert.equal(f.user('a').revision, 2)
})
test('오프라인 실패를 성공처럼 표시하거나 나중에 자동 재전송하지 않는다', async () => {
	const f = fixture(),
		a = f.store()
	await a.refresh()
	f.setOffline(true)
	assert.ok(await a.setFavorite(shop, true))
	assert.equal(a.getSnapshot().connected, false)
	assert.deepEqual(f.user('a').favorites, [])
	f.setOffline(false)
	await a.refresh()
	assert.deepEqual(f.user('a').favorites, [])
	assert.equal(
		f.calls.some(v => v.method === 'PUT'),
		false,
	)
})
test('계정 캐시는 소유자별로 격리하고 실패한 초기 연결에서는 캐시를 읽기 전용으로 유지한다', async () => {
	const f = fixture(),
		a = f.store()
	await a.refresh()
	await a.setFavorite(shop, true)
	const cached = f.store()
	assert.equal(cached.getSnapshot().profile.favorites.length, 1)
	assert.equal(cached.getSnapshot().connected, false)
	assert.deepEqual(f.store('b').getSnapshot().profile.favorites, [])
	f.storage.setItem(
		nearbyCacheKey('b'),
		f.storage.getItem(nearbyCacheKey('a'))!,
	)
	assert.deepEqual(f.store('b').getSnapshot().profile.favorites, [])
	f.setOffline(true)
	await cached.refresh()
	assert.ok(await cached.setFavorite(BRANDS[0], true))
	assert.equal(cached.getSnapshot().profile.favorites.length, 1)
})
test('계정 전환·StrictMode 재시작 후 오래된 요청은 캐시나 화면을 덮지 않는다', async () => {
	const f = fixture(),
		a = f.store()
	let release!: () => void
	f.wait(
		() =>
			new Promise<void>(r => {
				release = r
			}),
	)
	const pending = a.refresh()
	a.dispose()
	a.activate()
	f.wait(null)
	await a.refresh()
	release()
	await pending
	assert.equal(a.getSnapshot().loading, false)
	assert.equal(a.getSnapshot().connected, true)
	a.dispose()
	assert.ok(await a.setFavorite(shop, true))
	assert.deepEqual(f.user('a').favorites, [])
})
test('게스트·다른 계정의 같은 위치 ID는 현재 계정의 위치로 바인딩하지 않는다', () => {
	const catalog = { brands: BRANDS, categories: CATEGORIES },
		remote = { ...home, lat: 38, lng: 128, name: '다른 집' }
	for (const savedLocationScope of [undefined, 'account-a']) {
		const p = {
			...defaultSearchPreferences(),
			origin: {
				center: { lat: home.lat, lng: home.lng },
				name: home.name,
				gps: false,
				savedLocationId: home.id,
				...(savedLocationScope ? { savedLocationScope } : {}),
			},
		}
		const snapshot = readSearchPreferences(serializeSearchPreferences(p))
		assert.deepEqual(
			resolveSearchPreferences(snapshot, catalog, [remote], [], 'account-b')
				.origin,
			p.origin,
		)
		const shortcut = { id: 'shortcut', name: '집 근처', preferences: p }
		const restored = restoreSearchShortcuts(
			serializeSearchShortcuts([shortcut]),
		)[0]
		const result = resolveSearchShortcut(
			restored,
			catalog,
			[remote],
			[],
			'account-b',
		)
		assert.ok('preferences' in result)
		assert.deepEqual(result.preferences.origin, p.origin)
		if (savedLocationScope)
			assert.equal(
				resolveSearchPreferences(
					snapshot,
					catalog,
					[remote],
					[],
					savedLocationScope,
				).origin.center.lat,
				38,
			)
	}
})

test('두 기기의 동시 추가가 충돌해도 두 항목을 모두 저장한다', async () => {
	const f = fixture(),
		a = f.store(),
		b = f.store()
	await Promise.all([a.refresh(), b.refresh()])
	const results = await Promise.all([
		a.setFavorite(BRANDS[0], true),
		b.setFavorite(BRANDS[1], true),
	])
	assert.deepEqual(results, [null, null])
	assert.deepEqual(
		new Set(f.user('a').favorites.map(v => v.id)),
		new Set([BRANDS[0].id, BRANDS[1].id]),
	)
})
test('계정 위치 조회가 실패한 동안 조합의 위치 ID와 좌표 참조를 지우지 않는다', () => {
	const preferences = {
		...defaultSearchPreferences(),
		origin: {
			center: { lat: 37, lng: 127 },
			name: '집',
			gps: false,
			savedLocationId: 'home',
			savedLocationScope: 'account-a',
		},
	}
	const result = resolveSearchShortcut(
		{ id: 'shortcut', name: '집', preferences },
		{ brands: BRANDS, categories: CATEGORIES },
		[],
		[],
		'account-a',
		false,
	)
	assert.ok('preferences' in result)
	assert.deepEqual(result.preferences.origin, preferences.origin)
})
