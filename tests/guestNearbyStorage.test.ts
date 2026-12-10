import test from 'node:test'
import assert from 'node:assert/strict'
import { BRANDS } from '../src/features/nearby/model/catalog.ts'
import {
	createPlaceFavorite,
	createSearchFavorite,
	serializeFavoritesList,
	serializeSavedSearches,
	updatePlaceFavoriteNotes,
} from '../src/features/nearby/model/favorites.ts'
import {
	FAVORITES_STORAGE_KEY,
	FAVORITES_LEGACY_KEYS,
	createGuestFavoritesStore,
	createGuestLocationsStore,
	setGuestFavorite,
	saveGuestFavoriteNotes,
	moveGuestFavorite,
	saveGuestLocation,
	removeGuestLocation,
} from '../src/features/nearby/model/guestNearbyStorage.ts'
import type { GuestStorageLock } from '../src/features/nearby/model/guestTravelStorage.ts'
import {
	LOCATIONS_STORAGE_KEY,
	serializeSavedLocations,
} from '../src/features/nearby/model/locations.ts'
import {
	readStoredFavorites,
	readStoredLocations,
} from '../src/features/nearby/model/nearbyProfile.ts'
import type {
	Brand,
	Favorite,
	Place,
	PlaceFavorite,
	SavedLocation,
} from '../src/features/nearby/model/types.ts'

const query = createSearchFavorite('동네 식당')!
const secondQuery = createSearchFavorite('단골 문구점')!
const thirdQuery = createSearchFavorite('자주 가는 서점')!
const shop: Place = {
	id: '1001',
	name: 'CU 회귀 테스트점',
	address: '서울 중구 세종대로 110',
	roadAddress: '서울 중구 세종대로 110',
	lotAddress: '서울 중구 태평로1가 31',
	categoryName: '가정,생활 > 편의점',
	lat: 37.5663,
	lng: 126.9779,
	phone: '02-123-4567',
	source: 'kakao',
	distance: 50,
}
const savedShop = updatePlaceFavoriteNotes(
	[createPlaceFavorite(shop, BRANDS[1])!],
	'place:kakao:1001',
	'원본 메모',
	['원본 태그'],
)[0] as PlaceFavorite
const home: SavedLocation = {
	id: 'home-test',
	name: '집',
	address: '서울 중구 세종대로 110',
	lat: 37.5663,
	lng: 126.9779,
}
const office: SavedLocation = {
	...home,
	id: 'office-test',
	name: '회사',
	address: '서울 강남구 테헤란로 1',
	lat: 37.4979,
	lng: 127.0276,
}

function serializedLocks(): GuestStorageLock {
	const tails = new Map<string, Promise<void>>()
	return async (key, work) => {
		const previous = tails.get(key) || Promise.resolve()
		let release!: () => void
		tails.set(
			key,
			new Promise<void>(resolve => {
				release = resolve
			}),
		)
		await previous
		try {
			return await work()
		} finally {
			release()
		}
	}
}

type Support = 'supported' | 'missing' | 'rejected'
function fixture(favorites: Favorite[] = [], locations: SavedLocation[] = []) {
	const raw = new Map<string, string>([
		[FAVORITES_STORAGE_KEY, serializeFavoritesList(favorites)],
		[LOCATIONS_STORAGE_KEY, serializeSavedLocations(locations)],
		['baro.travel.v2', '{"preserved":"travel"}'],
		['baro.nearby-account.v1.some-owner', '{"preserved":"account"}'],
	])
	const io = {
		failRead: false,
		failWrite: false,
		writes: [] as string[],
		brands: [...BRANDS],
		legacyBrands: [...BRANDS],
		allowMigration: true,
	}
	const withLock = serializedLocks()
	const readRaw = (key: string) => {
		if (io.failRead) throw new Error('Storage unavailable')
		return raw.get(key) ?? null
	}
	const writeRaw = (key: string, value: string) => {
		if (io.failWrite)
			throw new DOMException('Quota exceeded', 'QuotaExceededError')
		raw.set(key, value)
		io.writes.push(key)
	}
	function lock(support: Support) {
		return support === 'supported'
			? withLock
			: support === 'rejected'
				? ((async () => {
						throw new Error('Lock unavailable')
					}) as GuestStorageLock)
				: undefined
	}
	function favoritesStore(support: Support = 'supported') {
		const store = createGuestFavoritesStore({
			readRaw,
			writeRaw,
			withLock: lock(support),
			brands: () => io.brands,
			legacyBrands: () => io.legacyBrands,
			allowMigration: () => io.allowMigration,
		})
		store.refresh()
		return store
	}
	function locationsStore(support: Support = 'supported') {
		const store = createGuestLocationsStore({
			readRaw,
			writeRaw,
			withLock: lock(support),
		})
		store.refresh()
		return store
	}
	return {
		raw,
		io,
		favoritesStore,
		locationsStore,
		favorites: () => readStoredFavorites(raw.get(FAVORITES_STORAGE_KEY)!),
		locations: () => readStoredLocations(raw.get(LOCATIONS_STORAGE_KEY)!),
	}
}

test('같은 원본을 읽은 두 탭의 브랜드·검색어·개별 매장 추가를 순차·동시 저장해도 모두 보존한다', async () => {
	for (const concurrent of [false, true]) {
		const f = fixture()
		const a = f.favoritesStore(),
			b = f.favoritesStore()
		const operations = [
			() => a.update(setGuestFavorite(BRANDS[0], true)),
			() => b.update(setGuestFavorite(query, true)),
			() => a.update(setGuestFavorite(savedShop, true)),
		]
		const results = concurrent
			? await Promise.all(operations.map(work => work()))
			: [await operations[0](), await operations[1](), await operations[2]()]
		assert.deepEqual(results, [null, null, null])
		assert.deepEqual(
			f
				.favorites()
				.map(item => item.id)
				.sort(),
			[BRANDS[0].id, query.id, savedShop.id].sort(),
		)
		a.refresh()
		b.refresh()
		assert.deepEqual(a.getSnapshot().value, f.favorites())
		assert.deepEqual(b.getSnapshot().value, f.favorites())
		assert.ok(f.io.writes.every(key => key === FAVORITES_STORAGE_KEY))
		assert.equal(f.raw.get('baro.travel.v2'), '{"preserved":"travel"}')
		assert.equal(
			f.raw.get('baro.nearby-account.v1.some-owner'),
			'{"preserved":"account"}',
		)
	}
})

test('두 탭이 같은 즐겨찾기를 켜도 중복이나 다시 해제가 생기지 않고 기존 매장 메타데이터를 덮지 않는다', async () => {
	const f = fixture()
	const a = f.favoritesStore(),
		b = f.favoritesStore()
	assert.deepEqual(
		await Promise.all([
			a.update(setGuestFavorite(savedShop, true)),
			b.update(
				setGuestFavorite({ ...savedShop, note: '늦은 스냅샷 메모' }, true),
			),
		]),
		[null, null],
	)
	assert.equal(f.favorites().length, 1)
	assert.deepEqual(f.favorites()[0], savedShop)
})

test('서로 다른 개별 매장 편집과 같은 매장의 메모·태그 독립 편집을 최신 값에 합친다', async () => {
	const other = createPlaceFavorite(
		{ ...shop, id: '1002', name: '다른 매장' },
		BRANDS[1],
	)!
	const f = fixture([savedShop, other])
	const a = f.favoritesStore(),
		b = f.favoritesStore()
	assert.equal(
		await a.update(
			saveGuestFavoriteNotes(savedShop, 'A가 바꾼 메모', savedShop.tags!),
		),
		null,
	)
	assert.equal(
		await b.update(
			saveGuestFavoriteNotes(other, '다른 매장 메모', ['개별 태그']),
		),
		null,
	)
	assert.equal(
		await b.update(
			saveGuestFavoriteNotes(savedShop, savedShop.note!, ['B가 바꾼 태그']),
		),
		null,
	)
	assert.deepEqual(
		f.favorites().map(item => ({
			id: item.id,
			...('kind' in item ? { note: item.note, tags: item.tags } : {}),
		})),
		[
			{ id: savedShop.id, note: 'A가 바꾼 메모', tags: ['B가 바꾼 태그'] },
			{ id: other.id, note: '다른 매장 메모', tags: ['개별 태그'] },
		],
	)
})

test('다른 탭이 삭제한 즐겨찾기는 stale 메모·태그 편집이나 다른 항목 저장으로 되살리지 않는다', async () => {
	const f = fixture([savedShop, query])
	const a = f.favoritesStore(),
		b = f.favoritesStore()
	assert.equal(await a.update(setGuestFavorite(savedShop, false)), null)
	b.refresh()
	const before = f.raw.get(FAVORITES_STORAGE_KEY)
	assert.match(
		(await b.update(saveGuestFavoriteNotes(savedShop, '삭제 뒤 편집', [])))!,
		/삭제|저장한 개별 매장/,
	)
	assert.equal(f.raw.get(FAVORITES_STORAGE_KEY), before)
	assert.equal(await b.update(setGuestFavorite(secondQuery, true)), null)
	assert.deepEqual(
		f.favorites().map(item => item.id),
		[query.id, secondQuery.id],
	)
})

test('즐겨찾기 순서 변경은 다른 탭의 추가·삭제를 보존하고 사라진 항목을 부활시키지 않는다', async () => {
	const f = fixture([BRANDS[0], query, savedShop])
	const a = f.favoritesStore(),
		b = f.favoritesStore()
	assert.equal(await a.update(setGuestFavorite(secondQuery, true)), null)
	assert.equal(await b.update(moveGuestFavorite(query.id, BRANDS[0].id)), null)
	assert.deepEqual(
		f.favorites().map(item => item.id),
		[query.id, BRANDS[0].id, savedShop.id, secondQuery.id],
	)
	assert.equal(await a.update(setGuestFavorite(savedShop, false)), null)
	await b.update(moveGuestFavorite(savedShop.id, secondQuery.id))
	assert.deepEqual(
		f.favorites().map(item => item.id),
		[query.id, BRANDS[0].id, secondQuery.id],
	)
})

test('두 탭의 같은 위·아래 순서 이동은 이미 적용된 상대 순서를 다시 반전하지 않는다', async () => {
	for (const placement of ['before', 'after'] as const) {
		const f = fixture([BRANDS[0], query, savedShop])
		const a = f.favoritesStore(),
			b = f.favoritesStore()
		const id = placement === 'before' ? query.id : BRANDS[0].id
		const neighborId = placement === 'before' ? BRANDS[0].id : query.id
		assert.deepEqual(
			await Promise.all([
				a.update(moveGuestFavorite(id, neighborId, placement)),
				b.update(moveGuestFavorite(id, neighborId, placement)),
			]),
			[null, null],
		)
		assert.deepEqual(
			f.favorites().map(item => item.id),
			[query.id, BRANDS[0].id, savedShop.id],
		)
	}
})

test('Quota 실패한 순서 이동 재시도는 다른 탭이 이미 반영한 이동과 새 항목을 보존한다', async () => {
	const f = fixture([BRANDS[0], query])
	const a = f.favoritesStore(),
		b = f.favoritesStore()
	f.io.failWrite = true
	assert.equal(await a.update(moveGuestFavorite(query.id, BRANDS[0].id)), null)
	f.io.failWrite = false
	assert.equal(await b.update(moveGuestFavorite(query.id, BRANDS[0].id)), null)
	assert.equal(await b.update(setGuestFavorite(savedShop, true)), null)
	const beforeRefresh = f.raw.get(FAVORITES_STORAGE_KEY)
	a.refresh()
	assert.equal(f.raw.get(FAVORITES_STORAGE_KEY), beforeRefresh)
	assert.equal(await a.update(setGuestFavorite(secondQuery, true)), null)
	assert.deepEqual(
		f.favorites().map(item => item.id),
		[query.id, BRANDS[0].id, savedShop.id, secondQuery.id],
	)
	assert.equal(a.getSnapshot().warning, '')
})

test('같은 원본을 읽은 두 탭의 집·회사 추가를 순차·동시 저장하고 외부 갱신을 반영한다', async () => {
	for (const concurrent of [false, true]) {
		const f = fixture()
		const a = f.locationsStore(),
			b = f.locationsStore()
		const addA = () => a.update(saveGuestLocation(home, null))
		const addB = () => b.update(saveGuestLocation(office, null))
		const result = concurrent
			? await Promise.all([addA(), addB()])
			: [await addA(), await addB()]
		assert.deepEqual(result, [null, null])
		assert.deepEqual(f.locations(), [home, office])
		a.refresh()
		b.refresh()
		assert.deepEqual(a.getSnapshot().value, [home, office])
		assert.deepEqual(b.getSnapshot().value, [home, office])
		assert.ok(f.io.writes.every(key => key === LOCATIONS_STORAGE_KEY))
	}
})

test('위치의 서로 다른 필드와 다른 항목 편집을 보존하고 삭제된 위치의 stale 편집은 거절한다', async () => {
	const f = fixture([], [home, office])
	const a = f.locationsStore(),
		b = f.locationsStore()
	assert.equal(
		await a.update(saveGuestLocation({ ...home, name: '우리 집' }, home)),
		null,
	)
	assert.equal(
		await b.update(saveGuestLocation({ ...office, name: '새 회사' }, office)),
		null,
	)
	assert.equal(
		await b.update(
			saveGuestLocation(
				{ ...home, lat: 37.55, address: '서울 중구 새 주소 1' },
				home,
			),
		),
		null,
	)
	assert.deepEqual(f.locations(), [
		{ ...home, name: '우리 집', lat: 37.55, address: '서울 중구 새 주소 1' },
		{ ...office, name: '새 회사' },
	])
	assert.equal(await a.update(removeGuestLocation(home.id)), null)
	b.refresh()
	const before = f.raw.get(LOCATIONS_STORAGE_KEY)
	assert.match(
		(await b.update(
			saveGuestLocation({ ...home, name: '삭제 뒤 편집' }, home),
		))!,
		/삭제/,
	)
	assert.equal(f.raw.get(LOCATIONS_STORAGE_KEY), before)
	assert.deepEqual(f.locations(), [{ ...office, name: '새 회사' }])
})

test('위치 이름 중복과 20개 한도도 잠금 안의 최신 목록으로 판정한다', async () => {
	const duplicate = fixture()
	const a = duplicate.locationsStore(),
		b = duplicate.locationsStore()
	const results = await Promise.all([
		a.update(saveGuestLocation(home, null)),
		b.update(saveGuestLocation({ ...office, name: home.name }, null)),
	])
	assert.equal(results[0], null)
	assert.match(results[1]!, /같은 이름/)
	assert.equal(b.getSnapshot().memoryOnly, false)
	assert.deepEqual(duplicate.locations(), [home])
	const initial = Array.from({ length: 19 }, (_, i) => ({
		...home,
		id: `position-${i}`,
		name: `위치 ${i}`,
	}))
	const full = fixture([], initial)
	const c = full.locationsStore(),
		d = full.locationsStore()
	const limited = await Promise.all([
		c.update(saveGuestLocation(home, null)),
		d.update(saveGuestLocation(office, null)),
	])
	assert.equal(limited[0], null)
	assert.match(limited[1]!, /20개/)
	assert.deepEqual(full.locations(), [...initial, home])
})

test('999개 원본을 읽은 두 탭이 동시에 추가해도 즐겨찾기 1000개 한도를 넘거나 기존 항목을 잃지 않는다', async () => {
	const initial = Array.from({ length: 999 }, (_, index) =>
		createSearchFavorite(`기존 검색 ${index}`)!,
	)
	const f = fixture(initial)
	const a = f.favoritesStore(),
		b = f.favoritesStore()
	const results = await Promise.all([
		a.update(setGuestFavorite(query, true)),
		b.update(setGuestFavorite(secondQuery, true)),
	])
	assert.equal(results[0], null)
	assert.match(results[1]!, /1,000개/)
	assert.deepEqual(
		f.favorites().map(item => item.id),
		[...initial.map(item => item.id), query.id],
	)
})

test('v1·v2·v3 이전은 기존 순서·검색어·매장 메타데이터와 원문을 보존하고 빈 v4를 우선한다', async () => {
	const v3 = JSON.parse(serializeFavoritesList([query, savedShop, BRANDS[0]]))
	v3.version = 3
	const cases = [
		{
			key: 'baro.favorites.v1',
			raw: JSON.stringify(['cu', 'daiso']),
			ids: ['cu', 'daiso'],
		},
		{
			key: 'baro.favorites.v2',
			raw: serializeSavedSearches([query, BRANDS[0]]),
			ids: [query.id, BRANDS[0].id],
		},
		{
			key: 'baro.favorites.v3',
			raw: JSON.stringify(v3),
			ids: [query.id, savedShop.id, BRANDS[0].id],
		},
	]
	assert.deepEqual(
		[...FAVORITES_LEGACY_KEYS],
		['baro.favorites.v3', 'baro.favorites.v2', 'baro.favorites.v1'],
	)
	for (const entry of cases) {
		const f = fixture()
		f.raw.delete(FAVORITES_STORAGE_KEY)
		f.raw.set(entry.key, entry.raw)
		const store = f.favoritesStore()
		assert.equal(await store.update(value => value), null)
		assert.deepEqual(
			f.favorites().map(item => item.id),
			entry.ids,
		)
		assert.equal(f.raw.get(entry.key), entry.raw)
		if (entry.key.endsWith('v3')) assert.deepEqual(f.favorites()[1], savedShop)
		const empty = fixture()
		empty.raw.set(entry.key, entry.raw)
		const blank = empty.favoritesStore()
		assert.equal(await blank.update(value => value), null)
		assert.deepEqual(empty.favorites(), [])
		assert.equal(empty.raw.get(entry.key), entry.raw)
	}
})

test('두 탭의 이전과 카탈로그 갱신도 최신 즐겨찾기에 적용해 다른 탭의 추가·삭제를 되돌리지 않는다', async () => {
	const f = fixture()
	f.raw.delete(FAVORITES_STORAGE_KEY)
	f.raw.set('baro.favorites.v1', JSON.stringify(['cu']))
	const a = f.favoritesStore(),
		b = f.favoritesStore()
	assert.deepEqual(
		await Promise.all([
			a.update(setGuestFavorite(query, true)),
			b.update(setGuestFavorite(secondQuery, true)),
		]),
		[null, null],
	)
	assert.equal(await a.update(setGuestFavorite(BRANDS[1], false)), null)
	f.io.brands = BRANDS.map(brand => ({
		...brand,
		description: '업데이트된 카탈로그',
	}))
	b.refresh()
	assert.equal(await b.update(value => value), null)
	assert.deepEqual(
		f.favorites().map(item => item.id),
		[query.id, secondQuery.id],
	)
	assert.equal(f.raw.get('baro.favorites.v1'), '["cu"]')
	const own = f.favoritesStore()
	assert.equal(await own.update(setGuestFavorite(f.io.brands[0], true)), null)
	assert.equal(
		(f.favorites().find(item => item.id === BRANDS[0].id) as Brand).description,
		'업데이트된 카탈로그',
	)
})

test('계정 화면에서 기기 기록을 읽기만 할 때 이전·카탈로그 갱신을 자동 기록하지 않는다', async () => {
	const f = fixture()
	f.raw.delete(FAVORITES_STORAGE_KEY)
	f.raw.set('baro.favorites.v1', JSON.stringify(['cu']))
	f.io.allowMigration = false
	const store = f.favoritesStore()
	store.refresh()
	await new Promise(resolve => setImmediate(resolve))
	assert.equal(f.raw.has(FAVORITES_STORAGE_KEY), false)
	assert.equal(f.io.writes.length, 0)
	assert.deepEqual(
		store.getSnapshot().value.map(item => item.id),
		['cu'],
	)
})

test('손상·미래 형식과 읽을 수 없는 레거시 브랜드는 원문을 보존하고 편집을 잠근다', async () => {
	for (const kind of ['favorites', 'locations'] as const) {
		for (const raw of ['{broken', '{"version":99,"items":[]}']) {
			const f = fixture([query], [home])
			const key =
				kind === 'favorites' ? FAVORITES_STORAGE_KEY : LOCATIONS_STORAGE_KEY
			const favorites = f.favoritesStore(),
				locations = f.locationsStore()
			const writes = f.io.writes.length
			f.raw.set(key, raw)
			const error =
				kind === 'favorites'
					? await favorites.update(setGuestFavorite(secondQuery, true))
					: await locations.update(saveGuestLocation(office, null))
			assert.equal(typeof error, 'string')
			assert.equal(
				(kind === 'favorites' ? favorites : locations).getSnapshot().readOnly,
				true,
			)
			assert.equal(f.raw.get(key), raw)
			assert.equal(f.io.writes.length, writes)
		}
	}
	const legacy = fixture()
	legacy.raw.delete(FAVORITES_STORAGE_KEY)
	legacy.raw.set('baro.favorites.v1', '["unresolved-brand"]')
	const store = legacy.favoritesStore()
	assert.equal(
		typeof (await store.update(setGuestFavorite(query, true))),
		'string',
	)
	assert.equal(store.getSnapshot().readOnly, true)
	assert.equal(legacy.raw.has(FAVORITES_STORAGE_KEY), false)
	assert.equal(legacy.raw.get('baro.favorites.v1'), '["unresolved-brand"]')
})

test('레거시 원문의 손상·미래 형식·복구할 수 없는 항목을 빈 목록으로 이전하지 않는다', async () => {
	for (const [key, raw] of [
		['baro.favorites.v3', '{broken'],
		['baro.favorites.v3', '{"version":99,"items":[]}'],
		[
			'baro.favorites.v3',
			'{"version":3,"items":[{"type":"query","query":"정상 검색"},null]}',
		],
		['baro.favorites.v2', '{"version":99,"items":[]}'],
		['baro.favorites.v1', '["cu",7]'],
	]) {
		const f = fixture()
		f.raw.delete(FAVORITES_STORAGE_KEY)
		f.raw.set(key, raw)
		const store = f.favoritesStore()
		assert.equal(store.getSnapshot().readOnly, true)
		assert.equal(
			typeof (await store.update(setGuestFavorite(query, true))),
			'string',
		)
		assert.equal(f.raw.get(key), raw)
		assert.equal(f.raw.has(FAVORITES_STORAGE_KEY), false)
		assert.equal(f.io.writes.length, 0)
	}
})

test('잠금 미지원·거절에서는 원본을 쓰지 않고 일시 목록과 경고를 외부 갱신 후에도 보존한다', async () => {
	for (const support of ['missing', 'rejected'] as const) {
		const f = fixture([query], [home])
		const favorites = f.favoritesStore(support),
			locations = f.locationsStore(support)
		const before = new Map(f.raw)
		assert.equal(
			await favorites.update(setGuestFavorite(secondQuery, true)),
			null,
		)
		assert.equal(await locations.update(saveGuestLocation(office, null)), null)
		favorites.refresh()
		locations.refresh()
		assert.deepEqual(
			favorites.getSnapshot().value.map(item => item.id),
			[query.id, secondQuery.id],
		)
		assert.deepEqual(locations.getSnapshot().value, [home, office])
		for (const snapshot of [favorites.getSnapshot(), locations.getSnapshot()]) {
			assert.equal(snapshot.memoryOnly, true)
			assert.match(snapshot.warning, /이번 방문/)
			assert.doesNotMatch(snapshot.warning, /저장했어요/)
		}
		assert.deepEqual(f.raw, before)
		assert.equal(f.io.writes.length, 0)
	}
})

test('읽기·Quota 실패는 원본을 보존하며 자동 재전송하지 않고 명시 저장에서만 최신 목록과 함께 복구한다', async () => {
	for (const failure of ['failRead', 'failWrite'] as const) {
		const f = fixture([query], [home])
		const favorites = f.favoritesStore(),
			locations = f.locationsStore()
		const before = new Map(f.raw)
		f.io[failure] = true
		assert.equal(
			await favorites.update(setGuestFavorite(secondQuery, true)),
			null,
		)
		assert.equal(await locations.update(saveGuestLocation(office, null)), null)
		assert.deepEqual(f.raw, before)
		assert.equal(favorites.getSnapshot().memoryOnly, true)
		assert.equal(locations.getSnapshot().memoryOnly, true)
		assert.match(favorites.getSnapshot().warning, /기기에 저장하지 못/)
		assert.match(locations.getSnapshot().warning, /기기에 저장하지 못/)
		f.io[failure] = false
		const peerFavorites = f.favoritesStore(),
			peerLocations = f.locationsStore()
		assert.equal(
			await peerFavorites.update(setGuestFavorite(thirdQuery, true)),
			null,
		)
		const peer = { ...home, id: 'peer-test', name: '친구 집' }
		assert.equal(
			await peerLocations.update(saveGuestLocation(peer, null)),
			null,
		)
		const peerRaw = new Map(f.raw),
			writes = f.io.writes.length
		favorites.refresh()
		locations.refresh()
		assert.equal(f.io.writes.length, writes)
		assert.deepEqual(f.raw, peerRaw)
		assert.deepEqual(
			favorites.getSnapshot().value.map(item => item.id),
			[query.id, secondQuery.id],
		)
		assert.deepEqual(locations.getSnapshot().value, [home, office])
		assert.equal(
			await favorites.update(setGuestFavorite(BRANDS[0], true)),
			null,
		)
		const next = { ...home, id: 'next-test', name: '다음 위치' }
		assert.equal(await locations.update(saveGuestLocation(next, null)), null)
		assert.deepEqual(
			f.favorites().map(item => item.id),
			[query.id, thirdQuery.id, secondQuery.id, BRANDS[0].id],
		)
		assert.deepEqual(f.locations(), [home, peer, office, next])
		assert.equal(favorites.getSnapshot().warning, '')
		assert.equal(locations.getSnapshot().warning, '')
		assert.equal(favorites.getSnapshot().memoryOnly, false)
		assert.equal(locations.getSnapshot().memoryOnly, false)
	}
})

test('실패한 즐겨찾기 추가 재시도는 다른 탭의 같은 ID 메타를 덮지 않고 해제 intent도 반전하지 않는다', async () => {
	const f = fixture([query])
	const a = f.favoritesStore()
	f.io.failWrite = true
	assert.equal(await a.update(setGuestFavorite(savedShop, true)), null)
	f.io.failWrite = false
	const peer = {
		...savedShop,
		note: '다른 탭의 최신 메모',
		tags: ['최신 태그'],
	}
	const b = f.favoritesStore()
	assert.equal(await b.update(setGuestFavorite(peer, true)), null)
	assert.equal(await a.update(setGuestFavorite(secondQuery, true)), null)
	assert.deepEqual(
		f.favorites().find(item => item.id === savedShop.id),
		peer,
	)
	f.io.failWrite = true
	assert.equal(await a.update(setGuestFavorite(query, false)), null)
	f.io.failWrite = false
	assert.equal(await b.update(setGuestFavorite(thirdQuery, true)), null)
	assert.equal(await a.update(setGuestFavorite(BRANDS[0], true)), null)
	assert.equal(await a.update(setGuestFavorite(query, false)), null)
	assert.ok(f.favorites().every(item => item.id !== query.id))
	assert.deepEqual(
		f.favorites().map(item => item.id),
		[savedShop.id, secondQuery.id, thirdQuery.id, BRANDS[0].id],
	)
})

test('실패한 편집 대상이 다른 탭에서 삭제되면 후속 저장 전체를 중단하고 원본과 미저장 초안을 보존한다', async () => {
	const f = fixture([savedShop], [home])
	const favorites = f.favoritesStore(),
		locations = f.locationsStore()
	f.io.failWrite = true
	assert.equal(
		await favorites.update(
			saveGuestFavoriteNotes(savedShop, '아직 못 저장한 메모', []),
		),
		null,
	)
	assert.equal(
		await locations.update(
			saveGuestLocation({ ...home, name: '아직 못 저장한 집' }, home),
		),
		null,
	)
	f.io.failWrite = false
	const peerFavorites = f.favoritesStore(),
		peerLocations = f.locationsStore()
	assert.equal(
		await peerFavorites.update(setGuestFavorite(savedShop, false)),
		null,
	)
	assert.equal(await peerFavorites.update(setGuestFavorite(query, true)), null)
	assert.equal(await peerLocations.update(removeGuestLocation(home.id)), null)
	assert.equal(
		await peerLocations.update(saveGuestLocation(office, null)),
		null,
	)
	const before = new Map(f.raw)
	assert.match(
		(await favorites.update(setGuestFavorite(secondQuery, true)))!,
		/삭제|저장한 개별 매장/,
	)
	assert.match(
		(await locations.update(
			saveGuestLocation({ ...home, id: 'next-test', name: '다음 위치' }, null),
		))!,
		/삭제/,
	)
	assert.deepEqual(f.raw, before)
	assert.equal(
		(favorites.getSnapshot().value[0] as PlaceFavorite).note,
		'아직 못 저장한 메모',
	)
	assert.equal(locations.getSnapshot().value[0].name, '아직 못 저장한 집')
	assert.equal(favorites.getSnapshot().memoryOnly, true)
	assert.equal(locations.getSnapshot().memoryOnly, true)
	assert.deepEqual(
		f.favorites().map(item => item.id),
		[query.id],
	)
	assert.deepEqual(f.locations(), [office])
})

test('외부 갱신 구독은 최신 목록을 알리고 해제한 구독에는 이후 알림을 보내지 않는다', async () => {
	const f = fixture()
	const a = f.favoritesStore(),
		b = f.favoritesStore()
	let count = 0
	const unsubscribe = b.subscribe(() => {
		count++
	})
	assert.equal(await a.update(setGuestFavorite(query, true)), null)
	b.refresh()
	assert.equal(count, 1)
	assert.deepEqual(b.getSnapshot().value, [query])
	unsubscribe()
	assert.equal(await a.update(setGuestFavorite(secondQuery, true)), null)
	b.refresh()
	assert.equal(count, 1)
	assert.deepEqual(b.getSnapshot().value, [query, secondQuery])
})
