import test from 'node:test'
import assert from 'node:assert/strict'
import {
	readLocationPoint,
	restoreSavedLocations,
	serializeSavedLocations,
	upsertSavedLocation,
} from '../src/features/nearby/model/locations.ts'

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
