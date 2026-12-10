import test from 'node:test'
import assert from 'node:assert/strict'
import { BRANDS } from '../src/features/nearby/model/catalog.ts'
import { defaultSearchPreferences } from '../src/features/nearby/model/searchPreferences.ts'
import {
	SEARCH_SHORTCUTS_KEY,
	restoreSearchShortcuts,
	serializeSearchShortcuts,
	type SearchShortcut,
} from '../src/features/nearby/model/searchShortcuts.ts'
import {
	BRAND_GROUPS_KEY,
	restoreBrandGroups,
	serializeBrandGroups,
	type BrandGroup,
} from '../src/features/nearby/model/brandGroups.ts'
import {
	createGuestSearchShortcutsStore,
	createGuestBrandGroupsStore,
	saveGuestSearchShortcut,
	saveGuestBrandGroup,
	removeGuestSearchShortcut,
	removeGuestBrandGroup,
} from '../src/features/nearby/model/guestSearchStorage.ts'
import type {
	GuestStorageLock,
	GuestStorageSnapshot,
} from '../src/features/nearby/model/guestTravelStorage.ts'

type Entry = { id: string; name: string }
type Store<T> = {
	refresh(): void
	getSnapshot(): GuestStorageSnapshot<T[]>
	update(mutation: (latest: T[]) => T[]): Promise<string | null>
}
type Options = {
	readRaw(key: string): string | null
	writeRaw(key: string, raw: string): void
	withLock?: GuestStorageLock
}
type Adapter<T extends Entry> = {
	name: string
	key: string
	sample(id: string, name: string): T
	changeSelection(value: T): T
	selection(value: T): unknown
	serialize(items: T[]): string
	restore(raw: string | null): T[]
	create(options: Options): Store<T>
	save(value: T, original?: T | null): (latest: T[]) => T[]
	remove(id: string): (latest: T[]) => T[]
}

const shortcut: Adapter<SearchShortcut> = {
	name: '검색 조합',
	key: SEARCH_SHORTCUTS_KEY,
	sample: (id, name) => ({
		id,
		name,
		preferences: {
			...defaultSearchPreferences(),
			origin: {
				center: { lat: 37.5663, lng: 126.9779 },
				name: '저장한 회사',
				gps: false,
				savedLocationId: 'office',
				savedLocationScope: 'test-account',
			},
		},
	}),
	changeSelection: value => ({
		...value,
		categoryName: '편의점',
		preferences: {
			...value.preferences,
			brand: BRANDS[1],
			categoryId: 'convenience',
			radius: 5000,
		},
	}),
	selection: value => ({
		preferences: value.preferences,
		categoryName: value.categoryName,
	}),
	serialize: serializeSearchShortcuts,
	restore: restoreSearchShortcuts,
	create: createGuestSearchShortcutsStore,
	save: saveGuestSearchShortcut,
	remove: removeGuestSearchShortcut,
}
const group: Adapter<BrandGroup> = {
	name: '브랜드 묶음',
	key: BRAND_GROUPS_KEY,
	sample: (id, name) => ({ id, name, brands: [BRANDS[0], BRANDS[1]] }),
	changeSelection: value => ({ ...value, brands: [BRANDS[3], BRANDS[0]] }),
	selection: value => value.brands,
	serialize: serializeBrandGroups,
	restore: restoreBrandGroups,
	create: createGuestBrandGroupsStore,
	save: saveGuestBrandGroup,
	remove: removeGuestBrandGroup,
}

function locks(): GuestStorageLock {
	const tails = new Map<string, Promise<void>>()
	return async (name, work) => {
		const prior = tails.get(name) || Promise.resolve()
		let release!: () => void
		tails.set(name, new Promise<void>(resolve => (release = resolve)))
		await prior
		try {
			return await work()
		} finally {
			release()
		}
	}
}
function fixture<T extends Entry>(adapter: Adapter<T>, initial: T[] = []) {
	const raw = new Map([
		[adapter.key, adapter.serialize(initial)],
		['baro.favorites.v4', '{"preserved":"favorites"}'],
		['baro.travel.v2', '{"preserved":"travel"}'],
		['baro.nearby-account.v1.owner', '{"preserved":"account"}'],
	])
	const io = {
		failRead: false,
		failWrite: false,
		failLock: false,
		writes: [] as string[],
		locks: [] as string[],
	}
	const serialized = locks()
	const withLock: GuestStorageLock = async (name, work) => {
		io.locks.push(name)
		if (io.failLock) throw new Error('Lock unavailable')
		return serialized(name, work)
	}
	function store(support: 'supported' | 'missing' = 'supported') {
		const value = adapter.create({
			readRaw(key) {
				if (io.failRead) throw new Error('Storage unavailable')
				return raw.get(key) ?? null
			},
			writeRaw(key, value) {
				if (io.failWrite)
					throw new DOMException('Quota exceeded', 'QuotaExceededError')
				io.writes.push(key)
				raw.set(key, value)
			},
			withLock: support === 'supported' ? withLock : undefined,
		})
		value.refresh()
		return value
	}
	return {
		raw,
		io,
		store,
		items: () => adapter.restore(raw.get(adapter.key) ?? null),
	}
}

function register<T extends Entry>(adapter: Adapter<T>) {
	test(`${adapter.name}: 오래된 두 탭이 동시·순차 추가해도 양쪽 항목과 기존 원본을 보존한다`, async () => {
		for (const concurrent of [false, true]) {
			const existing = adapter.sample('existing', '기존 항목')
			const a = adapter.sample('a', 'A 항목'),
				b = adapter.sample('b', 'B 항목')
			const f = fixture(adapter, [existing]),
				first = f.store(),
				second = f.store()
			const addA = () => first.update(adapter.save(a, null))
			const addB = () => second.update(adapter.save(b, null))
			assert.deepEqual(
				concurrent
					? await Promise.all([addA(), addB()])
					: [await addA(), await addB()],
				[null, null],
			)
			assert.deepEqual(f.items(), [existing, a, b])
			assert.equal(await second.update(adapter.save(a, null)), null)
			assert.deepEqual(f.items(), [existing, a, b])
			first.refresh()
			second.refresh()
			assert.deepEqual(first.getSnapshot().value, f.items())
			assert.deepEqual(second.getSnapshot().value, f.items())
			assert.ok(
				f.io.locks.every(name => name === `baro:guest-write:${adapter.key}`),
			)
			assert.ok(f.io.writes.every(key => key === adapter.key))
			assert.equal(f.raw.get('baro.favorites.v4'), '{"preserved":"favorites"}')
			assert.equal(f.raw.get('baro.travel.v2'), '{"preserved":"travel"}')
			assert.equal(
				f.raw.get('baro.nearby-account.v1.owner'),
				'{"preserved":"account"}',
			)
		}
	})

	test(`${adapter.name}: 폼의 원본을 고정해 이름·검색 조건/브랜드 선택의 독립 편집을 합친다`, async () => {
		const original = adapter.sample('first', '처음 이름')
		const other = adapter.sample('other', '다른 항목')
		const f = fixture(adapter, [original, other]),
			first = f.store(),
			second = f.store()
		assert.equal(
			await first.update(
				adapter.save({ ...original, name: 'A가 바꾼 이름' }, original),
			),
			null,
		)
		second.refresh()
		assert.equal(
			await second.update(
				adapter.save(adapter.changeSelection(original), original),
			),
			null,
		)
		assert.deepEqual(
			f.items().map(item => item.id),
			['first', 'other'],
		)
		assert.equal(f.items()[0].name, 'A가 바꾼 이름')
		assert.deepEqual(
			adapter.selection(f.items()[0]),
			adapter.selection(adapter.changeSelection(original)),
		)
		assert.deepEqual(f.items()[1], other)
	})

	test(`${adapter.name}: 다른 탭의 삭제·추가를 보존하고 삭제된 원본의 편집을 거절한다`, async () => {
		const original = adapter.sample('deleted', '삭제될 항목')
		const other = adapter.sample('other', '다른 항목')
		const added = adapter.sample('added', '새 항목')
		const f = fixture(adapter, [original, other]),
			first = f.store(),
			second = f.store()
		assert.deepEqual(
			await Promise.all([
				first.update(adapter.remove(original.id)),
				second.update(adapter.save(added, null)),
			]),
			[null, null],
		)
		second.refresh()
		const raw = f.raw.get(adapter.key)
		assert.match(
			(await second.update(
				adapter.save({ ...original, name: '삭제 뒤 입력' }, original),
			))!,
			/삭제/,
		)
		assert.equal(f.raw.get(adapter.key), raw)
		assert.deepEqual(f.items(), [other, added])
		assert.equal(second.getSnapshot().memoryOnly, false)
	})

	test(`${adapter.name}: 이름 중복·신규 ID 충돌·20개 한도를 잠금 안의 최신 목록으로 판정한다`, async () => {
		const f = fixture(adapter),
			first = f.store(),
			second = f.store()
		const a = adapter.sample('a', '같은 이름'),
			b = adapter.sample('b', '같은 이름')
		const result = await Promise.all([
			first.update(adapter.save(a, null)),
			second.update(adapter.save(b, null)),
		])
		assert.equal(result[0], null)
		assert.match(result[1]!, /같은 이름/)
		const raw = f.raw.get(adapter.key)
		assert.ok(
			await second.update(adapter.save({ ...a, name: 'ID가 겹친 신규' }, null)),
		)
		assert.equal(f.raw.get(adapter.key), raw)
		const initial = Array.from({ length: 19 }, (_, i) =>
			adapter.sample(`item-${i}`, `항목 ${i}`),
		)
		const full = fixture(adapter, initial),
			c = full.store(),
			d = full.store()
		const last = await Promise.all([
			c.update(adapter.save(adapter.sample('last', '마지막 항목'), null)),
			d.update(adapter.save(adapter.sample('overflow', '초과 항목'), null)),
		])
		assert.equal(last[0], null)
		assert.match(last[1]!, /20개/)
		assert.deepEqual(
			full.items().map(item => item.id),
			[...initial.map(item => item.id), 'last'],
		)
	})

	test(`${adapter.name}: 손상·미지원·잘못된 항목·중복·한도 초과 원본은 전체를 읽기 전용으로 보존한다`, async () => {
		const original = adapter.sample('original', '원본')
		const stored = JSON.parse(adapter.serialize([original])).items[0]
		const malformed = [
			'{broken',
			'{"version":99,"items":[]}',
			'{"version":1,"items":{}}',
			JSON.stringify({ version: 1, items: [stored, {}] }),
			JSON.stringify({ version: 1, items: [stored, stored] }),
			JSON.stringify({
				version: 1,
				items: [stored, { ...stored, id: 'other' }],
			}),
			adapter.serialize(
				Array.from({ length: 21 }, (_, i) =>
					adapter.sample(`id-${i}`, `항목 ${i}`),
				),
			),
		]
		for (const raw of malformed) {
			const f = fixture(adapter, [original]),
				store = f.store()
			f.raw.set(adapter.key, raw)
			const writes = f.io.writes.length
			assert.ok(
				await store.update(
					adapter.save(adapter.sample('new', '새 항목'), null),
				),
			)
			assert.equal(store.getSnapshot().readOnly, true)
			assert.equal(store.getSnapshot().memoryOnly, false)
			assert.equal(f.raw.get(adapter.key), raw)
			assert.equal(f.io.writes.length, writes)
		}
		const absent = fixture(adapter)
		absent.raw.delete(adapter.key)
		const fresh = absent.store()
		assert.deepEqual(fresh.getSnapshot().value, [])
		assert.equal(fresh.getSnapshot().readOnly, false)
		assert.equal(absent.io.writes.length, 0)
	})

	test(`${adapter.name}: 잠금 미지원·거절은 원본을 쓰지 않고 임시 내용과 경고를 보존한다`, async () => {
		for (const failure of ['missing', 'rejected'] as const) {
			const existing = adapter.sample('existing', '기존 항목'),
				added = adapter.sample('added', '일시 항목')
			const f = fixture(adapter, [existing]),
				store = f.store(failure === 'missing' ? 'missing' : 'supported')
			f.io.failLock = failure === 'rejected'
			const raw = f.raw.get(adapter.key)
			assert.equal(await store.update(adapter.save(added, null)), null)
			store.refresh()
			assert.equal(f.raw.get(adapter.key), raw)
			assert.equal(f.io.writes.length, 0)
			assert.deepEqual(store.getSnapshot().value, [existing, added])
			assert.equal(store.getSnapshot().memoryOnly, true)
			assert.match(store.getSnapshot().warning, /이번 방문/)
			assert.doesNotMatch(store.getSnapshot().warning, /저장했어요/)
		}
	})

	test(`${adapter.name}: 읽기·Quota·잠금 실패는 자동 재전송 없이 명시 저장에서만 최신 목록과 함께 복구한다`, async () => {
		for (const failure of ['failRead', 'failWrite', 'failLock'] as const) {
			const original = adapter.sample('original', '원본 항목')
			const pending = adapter.sample('pending', '미저장 항목'),
				peer = adapter.sample('peer', '다른 탭 항목'),
				next = adapter.sample('next', '다음 항목')
			const f = fixture(adapter, [original]),
				first = f.store(),
				second = f.store()
			const raw = f.raw.get(adapter.key)
			f.io[failure] = true
			assert.equal(await first.update(adapter.save(pending, null)), null)
			assert.equal(f.raw.get(adapter.key), raw)
			assert.equal(first.getSnapshot().memoryOnly, true)
			f.io[failure] = false
			assert.equal(await second.update(adapter.save(peer, null)), null)
			const external = f.raw.get(adapter.key),
				writes = f.io.writes.length
			first.refresh()
			assert.equal(f.raw.get(adapter.key), external)
			assert.equal(f.io.writes.length, writes)
			assert.deepEqual(first.getSnapshot().value, [original, pending])
			assert.equal(await first.update(adapter.save(next, null)), null)
			assert.deepEqual(f.items(), [original, peer, pending, next])
			assert.equal(first.getSnapshot().memoryOnly, false)
			assert.equal(first.getSnapshot().warning, '')
		}
	})

	test(`${adapter.name}: 실패한 편집 대상이 삭제되면 재시도 전체를 중단하고 원본과 미저장 내용을 보존한다`, async () => {
		const original = adapter.sample('original', '원본 이름'),
			other = adapter.sample('other', '남길 항목')
		const f = fixture(adapter, [original, other]),
			first = f.store(),
			second = f.store()
		f.io.failWrite = true
		assert.equal(
			await first.update(
				adapter.save({ ...original, name: '미저장 편집' }, original),
			),
			null,
		)
		f.io.failWrite = false
		assert.equal(await second.update(adapter.remove(original.id)), null)
		const raw = f.raw.get(adapter.key),
			writes = f.io.writes.length
		first.refresh()
		assert.match(
			(await first.update(
				adapter.save(adapter.sample('next', '다음 항목'), null),
			))!,
			/삭제/,
		)
		assert.equal(f.raw.get(adapter.key), raw)
		assert.equal(f.io.writes.length, writes)
		assert.equal(first.getSnapshot().memoryOnly, true)
		assert.equal(first.getSnapshot().value[0].name, '미저장 편집')
		assert.deepEqual(f.items(), [other])
	})
}

register(shortcut)
register(group)

test('브랜드 묶음: 최신 카탈로그 메타데이터를 선택 변경으로 오인해 다른 탭의 구성을 되돌리지 않는다', async () => {
	const original = group.sample('group', '원본 묶음')
	const changed = group.changeSelection(original)
	const f = fixture(group, [original]),
		first = f.store(),
		second = f.store()
	assert.equal(await first.update(group.save(changed, original)), null)
	second.refresh()
	const renamed = {
		...original,
		name: 'B가 바꾼 이름',
		brands: original.brands.map(brand => ({
			...brand,
			description: '카탈로그의 최신 설명',
			logoSrc: 'https://example.invalid/new.svg',
		})),
	}
	assert.equal(await second.update(group.save(renamed, original)), null)
	assert.equal(f.items()[0].name, renamed.name)
	assert.deepEqual(f.items()[0].brands, changed.brands)
})
