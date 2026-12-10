import test from 'node:test'
import assert from 'node:assert/strict'
import {
	readLocationPoint,
	restoreSavedLocations,
	serializeSavedLocations,
	upsertSavedLocation,
} from '../src/features/nearby/model/locations.ts'
import { persistSavedLocations } from '../src/features/nearby/model/locationStorage.ts'

const home = {
	id: 'home-test',
	name: '집',
	address: '서울 중구 세종대로 110',
	lat: 37.5665,
	lng: 126.978,
}
const office = {
	...home,
	id: 'office-test',
	name: '회사',
	lat: 37.4979,
	lng: 127.0276,
}

test('집·회사와 같은 좌표의 다른 이름도 저장하고 순서와 빈 목록을 왕복 복원한다', () => {
	const items = upsertSavedLocation(upsertSavedLocation([], home), office)
	assert.deepEqual(restoreSavedLocations(serializeSavedLocations(items)), [
		home,
		office,
	])
	assert.deepEqual(restoreSavedLocations(serializeSavedLocations([])), [])
	assert.deepEqual(restoreSavedLocations(null), [])
})

test('위치를 편집하면 식별자와 순서를 유지하고 중복 이름·잘못된 위치·저장 한도를 거절한다', () => {
	const edited = { ...home, name: '  우리   집  ', lat: 37.55 }
	const items = upsertSavedLocation([home, office], edited)
	assert.equal(items[0].name, '우리 집')
	assert.equal(items[0].id, home.id)
	assert.equal(items[1], office)
	assert.throws(
		() => upsertSavedLocation(items, { ...office, name: '우리 집' }),
		/같은 이름/,
	)
	for (const invalid of [
		{ ...home, lat: NaN },
		{ ...home, lng: 181 },
		{ ...home, name: '' },
		{ ...home, name: '가'.repeat(21) },
	])
		assert.throws(() => upsertSavedLocation([], invalid))
	const full = Array.from({ length: 20 }, (_, i) => ({
		...home,
		id: `id-${i}`,
		name: `위치${i}`,
	}))
	assert.throws(() => upsertSavedLocation(full, office), /20개/)
	assert.equal(upsertSavedLocation(full, { ...full[0], name: '집' }).length, 20)
})

test('손상된 저장값·중복 ID와 이름·추가 속성은 복원하지 않고 유효한 항목만 유지한다', () => {
	assert.deepEqual(restoreSavedLocations('{broken'), [])
	assert.deepEqual(restoreSavedLocations('{"version":2,"items":[]}'), [])
	const raw = JSON.stringify({
		version: 1,
		items: [
			{ ...home, token: 'not-stored', url: 'https://example.com' },
			home,
			{ ...office, name: '집' },
			null,
			{ ...office, lat: 91 },
			office,
		],
	})
	assert.deepEqual(restoreSavedLocations(raw), [home, office])
	assert.deepEqual(JSON.parse(serializeSavedLocations([home, office])).items, [
		home,
		office,
	])
})

test('주소 검색 후보는 유효한 좌표와 텍스트만 허용하며 위치 이름은 화면에 표시할 데이터로 다룬다', () => {
	assert.deepEqual(
		readLocationPoint({ ...home, name: '서울시청', ignored: true }),
		{ name: '서울시청', address: home.address, lat: home.lat, lng: home.lng },
	)
	assert.equal(readLocationPoint({ ...home, lat: '37.5' }), null)
	assert.equal(readLocationPoint({ ...home, name: '장소\u0000' }), null)
	assert.equal(readLocationPoint({ ...home, address: 7 }), null)
})

test('실제 위치 저장 경로는 기기에 기록한 경우에만 영구 저장 성공과 성공 안내를 반환한다', () => {
	let raw: string | null = null
	const result = persistSavedLocations(
		[home, office],
		'집 위치를 저장했어요',
		value => {
			raw = value
		},
	)
	assert.deepEqual(restoreSavedLocations(raw), [home, office])
	assert.deepEqual(result, {
		persisted: true,
		message: '집 위치를 저장했어요',
	})
})

test('기기 저장 실패는 기존 원문을 보존하고 일시 보관 안내를 반환하며 재시도 성공과 구분한다', () => {
	let raw = serializeSavedLocations([home])
	const original = raw
	const next = [home, office]
	let unavailable = true
	const write = (value: string) => {
		if (unavailable)
			throw new DOMException('Quota exceeded', 'QuotaExceededError')
		raw = value
	}
	const failed = persistSavedLocations(next, '회사 위치를 저장했어요', write)
	assert.equal(raw, original)
	assert.equal(failed.persisted, false)
	assert.match(failed.message, /기기에 저장하지 못/)
	assert.match(failed.message, /이번 방문에서만 유지/)
	assert.doesNotMatch(failed.message, /저장했어요/)
	// The attempted values remain usable in memory; a failed write does not mutate them.
	assert.deepEqual(next, [home, office])
	unavailable = false
	const retried = persistSavedLocations(next, '회사 위치를 저장했어요', write)
	assert.deepEqual(restoreSavedLocations(raw), next)
	assert.deepEqual(retried, {
		persisted: true,
		message: '회사 위치를 저장했어요',
	})
})

test('위치 편집과 삭제도 저장 실패 시 완료 알림 대신 일시 변경 안내를 반환한다', () => {
	const original = serializeSavedLocations([home])
	for (const [next, successMessage] of [
		[[{ ...home, name: '우리 집' }], '우리 집 위치를 저장했어요'],
		[[], '집 위치를 삭제했어요'],
	] as const) {
		let raw = original
		const failed = persistSavedLocations([...next], successMessage, () => {
			throw new Error('Storage access denied')
		})
		assert.equal(raw, original)
		assert.equal(failed.persisted, false)
		assert.match(failed.message, /이번 방문에서만 유지/)
		assert.notEqual(failed.message, successMessage)
		const succeeded = persistSavedLocations(
			[...next],
			successMessage,
			value => {
				raw = value
			},
		)
		assert.equal(succeeded.persisted, true)
		assert.equal(succeeded.message, successMessage)
		assert.deepEqual(restoreSavedLocations(raw), next)
	}
})
