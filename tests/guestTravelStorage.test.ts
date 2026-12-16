import test from 'node:test'
import assert from 'node:assert/strict'
import {
	createGuestStorage,
	saveGuestTravelPlace,
	saveGuestTravelVisit,
	removeGuestTravelPlace,
	removeGuestTravelVisit,
	changeGuestTravelRecord,
	type GuestStorageLock,
} from '../src/features/nearby/model/guestTravelStorage.ts'
import {
	restoreTravelPlaces,
	serializeTravelPlaces,
	TRAVEL_PLACES_KEY,
	type TravelPlace,
} from '../src/features/nearby/model/travelPlaces.ts'
import type { TravelRecord } from '../src/features/nearby/model/travel.ts'

const place: TravelPlace = {
	id: 'trip-a',
	name: '서울 시청',
	address: '서울 중구 세종대로 110',
	lat: 37.5663,
	lng: 126.9779,
	note: '산책',
}
const other: TravelPlace = { ...place, id: 'trip-b', name: '다른 장소' }
const visit = { id: 'visit-a', date: '2020-01-01', note: '첫 방문' }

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

function placesFixture(initial: TravelPlace[] = []) {
	const io = {
		raw: serializeTravelPlaces(initial),
		failRead: false,
		failWrite: false,
		writes: 0,
	}
	const withLock = serializedLocks()
	function create(support: 'supported' | 'missing' | 'rejected' = 'supported') {
		const store = createGuestStorage<TravelPlace[]>({
			key: TRAVEL_PLACES_KEY,
			initial: [],
			read() {
				if (io.failRead) throw new Error('Storage unavailable')
				const restored = restoreTravelPlaces(io.raw)
				return { ...restored, value: restored.items }
			},
			write(items) {
				if (io.failWrite)
					throw new DOMException('Quota exceeded', 'QuotaExceededError')
				io.raw = serializeTravelPlaces(items)
				io.writes++
			},
			withLock:
				support === 'supported'
					? withLock
					: support === 'rejected'
						? async () => {
								throw new Error('Lock unavailable')
							}
						: undefined,
		})
		store.refresh()
		return store
	}
	return { io, create, saved: () => restoreTravelPlaces(io.raw).items }
}

test('같은 기록을 읽은 두 탭이 순서대로 또는 동시에 다른 장소를 추가해도 모두 보존한다', async () => {
	for (const concurrent of [false, true]) {
		const f = placesFixture()
		const a = f.create(),
			b = f.create()
		const addA = saveGuestTravelPlace(a.getSnapshot().value, place)
		const addB = saveGuestTravelPlace(b.getSnapshot().value, other)
		const results = concurrent
			? await Promise.all([a.update(addA), b.update(addB)])
			: [await a.update(addA), await b.update(addB)]
		assert.deepEqual(results, [null, null])
		assert.deepEqual(
			f
				.saved()
				.map(item => item.id)
				.sort(),
			[place.id, other.id],
		)
		a.refresh()
		b.refresh()
		assert.deepEqual(a.getSnapshot().value, f.saved())
		assert.deepEqual(b.getSnapshot().value, f.saved())
	}
})

test('다른 탭이 삭제한 장소는 오래된 탭의 추가나 편집으로 다시 살아나지 않는다', async () => {
	const f = placesFixture([place])
	const a = f.create(),
		b = f.create()
	const staleBase = b.getSnapshot().value
	assert.equal(await a.update(removeGuestTravelPlace(place.id)), null)
	assert.equal(await b.update(saveGuestTravelPlace(staleBase, other)), null)
	assert.deepEqual(f.saved(), [other])
	const before = f.io.raw
	const error = await b.update(
		saveGuestTravelPlace(staleBase, { ...place, note: '늦은 편집' }),
	)
	assert.match(error!, /다른 탭에서 삭제한 장소/)
	assert.equal(f.io.raw, before)
	assert.deepEqual(b.getSnapshot().value, [other])
})

test('한 장소의 서로 다른 편집은 합치고 같은 필드는 마지막 성공한 변경을 따른다', async () => {
	const f = placesFixture([place])
	const a = f.create(),
		b = f.create()
	const baseA = a.getSnapshot().value,
		baseB = b.getSnapshot().value
	assert.equal(
		await a.update(saveGuestTravelPlace(baseA, { ...place, name: '새 이름' })),
		null,
	)
	assert.equal(
		await b.update(saveGuestTravelPlace(baseB, { ...place, note: 'B 메모' })),
		null,
	)
	assert.equal(f.saved()[0].name, '새 이름')
	assert.equal(f.saved()[0].note, 'B 메모')
	assert.equal(
		await a.update(saveGuestTravelPlace(baseA, { ...place, note: 'A 메모' })),
		null,
	)
	assert.equal(f.saved()[0].name, '새 이름')
	assert.equal(f.saved()[0].note, 'A 메모')
})

test('장소 편집은 다른 탭의 새 방문을 유지하고 삭제한 방문을 오래된 편집으로 복구하지 않는다', async () => {
	const initial = { ...place, visits: [visit] }
	const f = placesFixture([initial])
	const a = f.create(),
		b = f.create()
	const staleBase = b.getSnapshot().value
	const newVisit = { ...visit, id: 'visit-b', note: '다른 탭의 새 방문' }
	assert.equal(
		await a.update(
			saveGuestTravelVisit(a.getSnapshot().value, place.id, newVisit),
		),
		null,
	)
	assert.equal(
		await b.update(
			saveGuestTravelPlace(staleBase, { ...initial, note: '장소 메모 편집' }),
		),
		null,
	)
	assert.deepEqual(f.saved()[0].visits, [visit, newVisit])
	assert.equal(await a.update(removeGuestTravelVisit(place.id, visit.id)), null)
	const before = f.io.raw
	const error = await b.update(
		saveGuestTravelVisit(staleBase, place.id, {
			...visit,
			note: '늦은 방문 편집',
		}),
	)
	assert.match(error!, /다른 탭에서 삭제한 방문/)
	assert.equal(f.io.raw, before)
	assert.deepEqual(f.saved()[0].visits, [newVisit])
})

test('편집 중 외부 갱신을 받은 뒤에도 폼의 원본을 기준으로 변경하고 삭제된 기록을 되살리지 않는다', async () => {
	const original = { ...place, visits: [visit] }
	const f = placesFixture([original])
	const a = f.create(),
		b = f.create()
	assert.equal(
		await a.update(
			saveGuestTravelPlace(a.getSnapshot().value, {
				...original,
				name: 'A의 이름',
			}),
		),
		null,
	)
	assert.equal(
		await a.update(
			saveGuestTravelVisit(a.getSnapshot().value, place.id, {
				...visit,
				date: '2020-02-01',
			}),
		),
		null,
	)
	b.refresh()
	// The form retains its original value even though its tab now displays new storage.
	assert.equal(
		await b.update(
			saveGuestTravelPlace([original], { ...original, note: 'B의 장소 메모' }),
		),
		null,
	)
	assert.equal(
		await b.update(
			saveGuestTravelVisit(
				b.getSnapshot().value,
				place.id,
				{ ...visit, note: 'B의 방문 메모' },
				visit,
			),
		),
		null,
	)
	assert.equal(f.saved()[0].name, 'A의 이름')
	assert.equal(f.saved()[0].note, 'B의 장소 메모')
	assert.equal(f.saved()[0].visits?.[0].date, '2020-02-01')
	assert.equal(f.saved()[0].visits?.[0].note, 'B의 방문 메모')
	assert.equal(await a.update(removeGuestTravelVisit(place.id, visit.id)), null)
	b.refresh()
	const beforeVisitEdit = f.io.raw
	assert.match(
		(await b.update(
			saveGuestTravelVisit(
				b.getSnapshot().value,
				place.id,
				{ ...visit, note: '삭제 뒤 편집' },
				visit,
			),
		))!,
		/다른 탭에서 삭제한 방문/,
	)
	assert.equal(f.io.raw, beforeVisitEdit)
	assert.equal(await a.update(removeGuestTravelPlace(place.id)), null)
	b.refresh()
	const beforePlaceEdit = f.io.raw
	assert.match(
		(await b.update(
			saveGuestTravelPlace([original], { ...original, note: '삭제 뒤 편집' }),
		))!,
		/다른 탭에서 삭제한 장소/,
	)
	assert.equal(f.io.raw, beforePlaceEdit)
})

test('방문 지역 변경도 최신 기록에 해당 지역만 적용해 다른 탭의 방문과 색을 유지한다', async () => {
	const initial: TravelRecord = {
		version: 2,
		boundaryVersion: 'test-boundary',
		visitedDistrictIds: ['old'],
		regionColors: { old: 'red' },
	}
	let saved = structuredClone(initial)
	const withLock = serializedLocks()
	const create = () => {
		const store = createGuestStorage<TravelRecord>({
			key: 'travel-regions',
			initial,
			read: () => ({
				value: structuredClone(saved),
				readOnly: false,
				warning: '',
			}),
			write: value => {
				saved = structuredClone(value)
			},
			withLock,
		})
		store.refresh()
		return store
	}
	const a = create(),
		b = create()
	const baseA = a.getSnapshot().value,
		baseB = b.getSnapshot().value
	assert.deepEqual(
		await Promise.all([
			a.update(
				changeGuestTravelRecord(baseA, {
					...baseA,
					visitedDistrictIds: ['old', 'a'],
					visitedDistrictDates: { a: '2025-12-31' },
					regionColors: { ...baseA.regionColors, a: 'red' },
				}),
			),
			b.update(
				changeGuestTravelRecord(baseB, {
					...baseB,
					visitedDistrictIds: ['old', 'b'],
					visitedDistrictDates: { b: '2026-01-01' },
					regionColors: { ...baseB.regionColors, b: 'red' },
				}),
			),
		]),
		[null, null],
	)
	assert.deepEqual([...saved.visitedDistrictIds].sort(), ['a', 'b', 'old'])
	assert.deepEqual(saved.visitedDistrictDates, {
		a: '2025-12-31',
		b: '2026-01-01',
	})
	assert.deepEqual(saved.regionColors, { old: 'red', a: 'red', b: 'red' })
	const current = a.getSnapshot().value
	assert.equal(
		await a.update(
			changeGuestTravelRecord(current, {
				...current,
				visitedDistrictIds: current.visitedDistrictIds.filter(
					id => id !== 'old',
				),
				regionColors: { a: 'red' },
			}),
		),
		null,
	)
	assert.ok(!saved.visitedDistrictIds.includes('old'))
	assert.ok(saved.visitedDistrictIds.includes('b'))
	assert.equal(saved.regionColors?.b, 'red')
	assert.deepEqual(saved.visitedDistrictDates, {
		a: '2025-12-31',
		b: '2026-01-01',
	})
	assert.equal(
		await b.update(
			changeGuestTravelRecord(saved, {
				...saved,
				visitedDistrictIds: ['b'],
				visitedDistrictDates: { b: '2026-01-01' },
			}),
		),
		null,
	)
	assert.deepEqual(saved.visitedDistrictDates, { b: '2026-01-01' })
	assert.equal(saved.regionColors?.a, 'red')
	const before = structuredClone(saved)
	const error = await b.update(
		changeGuestTravelRecord(baseB, {
			...baseB,
			boundaryVersion: 'other-boundary',
		}),
	)
	assert.match(error!, /경계 기준/)
	assert.deepEqual(saved, before)
})

test('이전 탭의 색상 변경은 새 방문 날짜를 유지하고 오래된 해제는 새 방문을 지우지 않는다', () => {
	const base: TravelRecord = {
		version: 2,
		boundaryVersion: 'test-boundary',
		visitedDistrictIds: ['32060'],
		visitedDistrictDates: { '32060': '2025-12-31' },
	}
	const latest = { ...base, visitedDistrictDates: { '32060': '2026-01-01' } }
	const recolored = changeGuestTravelRecord(base, {
		...base,
		regionColors: { '32060': 'red' },
	})(latest)
	assert.deepEqual(recolored.visitedDistrictDates, latest.visitedDistrictDates)
	const cleared = {
		...base,
		visitedDistrictIds: [],
		visitedDistrictDates: undefined,
	}
	assert.throws(
		() => changeGuestTravelRecord(base, cleared)(recolored),
		/다른 탭/,
	)
	assert.throws(() => changeGuestTravelRecord(cleared, base)(latest), /다른 탭/)
	assert.deepEqual(changeGuestTravelRecord(cleared, latest)(latest), latest)
	const removed = changeGuestTravelRecord(latest, cleared)(recolored)
	assert.equal(removed.visitedDistrictDates, undefined)
	assert.deepEqual(removed.regionColors, recolored.regionColors)
})

test('방문 날짜 편집은 다른 탭의 새 날짜나 해제를 덮지 않고 색상 변경은 유지한다', () => {
	const base: TravelRecord = {
		version: 2,
		boundaryVersion: 'test-boundary',
		visitedDistrictIds: ['32060'],
	}
	const edited = { ...base, visitedDistrictDates: { '32060': '2024-02-29' } }
	const other = { ...base, visitedDistrictDates: { '32060': '2025-01-01' } }
	for (const before of [
		base,
		{ ...base, visitedDistrictDates: { '32060': '2024-01-01' } },
	]) {
		const edit = changeGuestTravelRecord(before, edited)
		assert.throws(() => edit(other), /다른 탭/)
		assert.throws(() => edit({ ...base, visitedDistrictIds: [] }), /다른 탭/)
		assert.deepEqual(edit(edited), edited)
		const regionColors = { '32060': 'red' as const }
		assert.deepEqual(edit({ ...before, regionColors }), {
			...edited,
			regionColors,
		})
	}
})

test('지원하지 않거나 손상된 원본으로 바뀌면 편집을 거절하고 원문을 덮지 않는다', async () => {
	for (const raw of ['{broken', '{"version":99,"items":[]}']) {
		const f = placesFixture([place])
		const store = f.create()
		const base = store.getSnapshot().value
		f.io.raw = raw
		const error = await store.update(saveGuestTravelPlace(base, other))
		assert.equal(typeof error, 'string')
		assert.equal(store.getSnapshot().readOnly, true)
		assert.equal(f.io.raw, raw)
		assert.equal(f.io.writes, 0)
	}
})

test('잠금이 없거나 거절되면 영구 저장하지 않고 이후 갱신에도 일시 기록을 유지한다', async () => {
	for (const support of ['missing', 'rejected'] as const) {
		const f = placesFixture([place])
		const store = f.create(support)
		const raw = f.io.raw
		assert.equal(
			await store.update(
				saveGuestTravelPlace(store.getSnapshot().value, other),
			),
			null,
		)
		assert.equal(f.io.raw, raw)
		assert.equal(f.io.writes, 0)
		assert.match(store.getSnapshot().warning, /이번 방문에서만 기록이 유지/)
		store.refresh()
		assert.deepEqual(store.getSnapshot().value, [place, other])
		const invalid = await store.update(
			saveGuestTravelPlace(store.getSnapshot().value, {
				...other,
				note: '가'.repeat(1001),
			}),
		)
		assert.equal(typeof invalid, 'string')
		assert.match(store.getSnapshot().warning, /이번 방문에서만 기록이 유지/)
		assert.equal(await store.update(removeGuestTravelPlace(place.id)), null)
		assert.deepEqual(store.getSnapshot().value, [other])
		assert.match(store.getSnapshot().warning, /이번 방문에서만 기록이 유지/)
		assert.equal(f.io.raw, raw)
	}
})

test('읽기·쓰기 실패의 메모리 기록은 외부 갱신과 후속 수정에도 유지되고 자동으로 재전송하지 않는다', async () => {
	for (const failure of ['failRead', 'failWrite'] as const) {
		const f = placesFixture([place])
		const store = f.create()
		const raw = f.io.raw
		f.io[failure] = true
		assert.equal(
			await store.update(
				saveGuestTravelPlace(store.getSnapshot().value, other),
			),
			null,
		)
		assert.equal(f.io.raw, raw)
		assert.match(store.getSnapshot().warning, /기기에 저장하지 못/)
		f.io[failure] = false
		store.refresh()
		assert.deepEqual(store.getSnapshot().value, [place, other])
		assert.equal(await store.update(removeGuestTravelPlace(place.id)), null)
		assert.deepEqual(store.getSnapshot().value, [other])
		assert.equal(f.io.raw, raw)
		assert.equal(f.io.writes, 0)
	}
})

test('구독 중 외부 변경을 갱신하고 해제한 구독에는 이후 변경을 알리지 않는다', async () => {
	const f = placesFixture()
	const store = f.create()
	let notifications = 0
	const unsubscribe = store.subscribe(() => {
		notifications++
	})
	f.io.raw = serializeTravelPlaces([place])
	store.refresh()
	assert.equal(notifications, 1)
	assert.deepEqual(store.getSnapshot().value, [place])
	unsubscribe()
	assert.equal(
		await store.update(saveGuestTravelPlace(store.getSnapshot().value, other)),
		null,
	)
	assert.equal(notifications, 1)
	assert.deepEqual(f.saved(), [place, other])
})

test('최근 방문일이 같아도 과거 방문일이 다르면 오래된 수정과 해제를 차단한다', () => {
	const base: TravelRecord = {
		version: 2,
		boundaryVersion: 'test',
		visitedDistrictIds: ['d1'],
		visitedDistrictDates: { d1: ['2023-01-01', '2025-01-01'] },
	}
	const earlier = {
		...base,
		visitedDistrictDates: { d1: ['2024-01-01', '2025-01-01'] },
	}
	const incoming = {
		...base,
		visitedDistrictDates: { d1: ['2022-01-01', '2025-01-01'] },
	}
	const unmark = {
		...base,
		visitedDistrictIds: [],
		visitedDistrictDates: undefined,
	}
	for (const change of [earlier, unmark]) {
		const edit = changeGuestTravelRecord(base, change)
		assert.throws(() => edit(incoming), /다른 탭/)
	}
	assert.deepEqual(
		changeGuestTravelRecord(base, earlier)(structuredClone(base)),
		earlier,
	)
	const recolor = changeGuestTravelRecord(base, {
		...base,
		regionColors: { d1: 'red' },
	})
	assert.deepEqual(
		recolor(incoming).visitedDistrictDates,
		incoming.visitedDistrictDates,
	)
})
