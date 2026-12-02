import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseBrandCatalog } from '../src/features/nearby/model/brandCatalog.ts'
import {
	CATEGORIES,
	DEFAULT_FAVORITES,
} from '../src/features/nearby/model/catalog.ts'
import {
	buildOverpassQuery,
	restoreFavorites,
	normalizePlaces,
	distanceMeters,
	findBrand,
	escapeHtml,
	formatDistance,
	previewPlaces,
} from '../src/features/nearby/model/search.ts'

const center = { lat: 37.5665, lng: 126.978 }
const BRANDS = parseBrandCatalog(
	JSON.parse(
		readFileSync(
			new URL('../public/catalog/brands.json', import.meta.url),
			'utf8',
		),
	),
).brands

test('영화관 카테고리의 세 브랜드를 찾고 영화관 업종으로 공개 검색한다', () => {
	assert.equal(CATEGORIES.find(c => c.id === 'cinema')?.name, '영화관')
	const cinemas = BRANDS.filter(b => b.category === 'cinema')
	assert.deepEqual(
		cinemas.map(b => b.name),
		['CGV', '롯데시네마', '메가박스'],
	)
	for (const brand of cinemas) {
		assert.equal(findBrand(brand.name.toLowerCase(), BRANDS), brand)
		assert.ok(
			buildOverpassQuery(brand, center).includes('["amenity"="cinema"]'),
		)
	}
	assert.ok(
		!buildOverpassQuery(
			BRANDS.find(b => b.id === 'mega')!,
			center,
		).includes('["amenity"="cinema"]'),
	)
})

test('즐겨찾기 저장값이 손상되어도 복구하고 사용자 순서와 빈 목록을 유지한다', () => {
	assert.deepEqual(restoreFavorites(null), DEFAULT_FAVORITES)
	assert.deepEqual(restoreFavorites('{broken'), DEFAULT_FAVORITES)
	assert.deepEqual(restoreFavorites('[]'), [])
	assert.deepEqual(restoreFavorites('["cu","daiso","cu","unknown",null]'), [
		'cu',
		'daiso',
	])
})
test('직접 입력을 검색 언어로 해석하지 않고 올바르지 않은 좌표를 거절한다', () => {
	const query = buildOverpassQuery(
		{ ...BRANDS[0], pattern: undefined, query: 'test.*";out;\n' },
		center,
	)
	assert.ok(query.includes('test\\\\.\\\\*\\";out; '))
	assert.equal(query.split('\n').length, 1)
	assert.throws(() => buildOverpassQuery(BRANDS[0], { lat: NaN, lng: 0 }))
	assert.throws(() => buildOverpassQuery(BRANDS[0], { lat: 91, lng: 0 }))
})
test('주유소 검색은 같은 이름의 다른 업종을 제외한다', () => {
	assert.ok(
		buildOverpassQuery(
			BRANDS.find(b => b.id === 'gsfuel')!,
			center,
		).includes('["amenity"="fuel"]'),
	)
	assert.ok(
		!buildOverpassQuery(BRANDS[0], center).includes('["amenity"="fuel"]'),
	)
})
test('공개 지도 지점을 거리순으로 정렬하고 중복 지점과 좌표 없는 장소를 제외한다', () => {
	const result = normalizePlaces(
		[
			{
				id: 1,
				type: 'node',
				lat: 37.57,
				lon: 126.98,
				tags: {
					name: '다이소 A',
					'addr:street': '종로',
					'addr:housenumber': '1',
				},
			},
			{
				id: 2,
				type: 'way',
				center: { lat: 37.5666, lon: 126.978 },
				tags: { name: '다이소 B' },
			},
			{
				id: 3,
				type: 'node',
				lat: 37.5666,
				lon: 126.97801,
				tags: { name: '다이소 B' },
			},
			{ id: 4, type: 'node', tags: { name: '좌표 없음' } },
		],
		center,
	)
	assert.equal(result.length, 2)
	assert.equal(result[0].name, '다이소 B')
	assert.equal(result[1].address, '종로 1')
	assert.ok(result[0].distance < result[1].distance)
})
test('브랜드 이름, 직선거리와 출력 문자열을 처리한다', () => {
	assert.equal(findBrand(' gs25 ')?.id, 'gs25')
	assert.equal(findBrand('스타벅스')?.id, 'starbucks')
	assert.equal(findBrand('이름 없는 동네 빵집'), undefined)
	assert.equal(distanceMeters(center, center), 0)
	assert.ok(
		Math.abs(distanceMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }) - 111195) <
			2,
	)
	assert.equal(formatDistance(1234), '1.2km')
	assert.equal(
		escapeHtml('<img onerror="x">'),
		'&lt;img onerror=&quot;x&quot;&gt;',
	)
})
test('예시 매장을 명시하고 검색 반경을 지키며 실제 매장 링크를 만들지 않는다', () => {
	const result = previewPlaces(BRANDS[0], center, 1000)
	assert.equal(result.length, 3)
	assert.ok(
		result.every(
			p =>
				p.source === 'preview' &&
				p.name.includes('예시 매장') &&
				!p.url &&
				p.distance <= 1000,
		),
	)
})
