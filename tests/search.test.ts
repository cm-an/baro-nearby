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
	matchesPlaceCategory,
	matchesPlaceName,
	brandsInCategory,
	brandSearchKey,
	searchBrandPlaces,
	kakaoCategoryCode,
} from '../src/features/nearby/model/search.ts'
import type { Brand, Place } from '../src/features/nearby/model/types.ts'

const center = { lat: 37.5665, lng: 126.978 }
const BRANDS = parseBrandCatalog(
	JSON.parse(
		readFileSync(
			new URL('../public/catalog/brands.json', import.meta.url),
			'utf8',
		),
	),
).brands

test('카테고리 검색은 외부 목록의 해당 브랜드만 선택하고 새 브랜드도 포함한다', () => {
	const added = { ...BRANDS[0], id: 'new-store', category: 'convenience' }
	assert.deepEqual(
		brandsInCategory('convenience', [...BRANDS, added]).map(b => b.id),
		['cu', 'gs25', 'seven', 'emart24', 'new-store'],
	)
	assert.deepEqual(brandsInCategory('all', BRANDS), [])
	assert.deepEqual(brandsInCategory('unknown', BRANDS), [])
	assert.notEqual(
		brandSearchKey(added),
		brandSearchKey({ ...added, query: '새 검색' }),
	)
	assert.notEqual(
		brandSearchKey(added),
		brandSearchKey({ ...added, categoryPattern: '편의점' }),
	)
})

test('카카오 이름 검사는 관련 상점의 잘못된 브랜드 표시를 막고 띄어쓰기·별칭·직접 검색은 유지한다', () => {
	const hottracks = { ...BRANDS[0], pattern: '핫트랙스' }
	assert.equal(matchesPlaceName(hottracks, '교보핫트랙스 강남점'), true)
	assert.equal(matchesPlaceName(hottracks, '아트박스 교보문고 강남점'), false)
	assert.equal(
		matchesPlaceName(
			{ ...hottracks, pattern: '알라딘중고서점' },
			'알라딘 중고서점 강남점',
		),
		true,
	)
	const cu = BRANDS.find(brand => brand.id === 'cu')!
	assert.equal(matchesPlaceName(cu, '씨유 한국프레스센터점'), true)
	assert.equal(matchesPlaceName(cu, 'CU 한국프레스센터점'), true)
	assert.equal(matchesPlaceName(cu, 'CUTE 매장'), false)
	assert.equal(
		matchesPlaceName(
			{ ...cu, pattern: undefined, custom: true },
			'김밥천국 종로점',
		),
		true,
	)
})

test('카카오 업종 조건으로 CU와 이름이 비슷한 여행사 등을 제외하고 슈퍼마켓은 대형마트로 제한하지 않는다', () => {
	const cu = BRANDS.find(brand => brand.id === 'cu')!
	assert.equal(kakaoCategoryCode(cu), 'CS2')
	assert.equal(kakaoCategoryCode({ ...cu, category: 'coffee' }), 'CE7')
	assert.equal(kakaoCategoryCode({ ...cu, category: 'market' }), undefined)
	assert.equal(
		kakaoCategoryCode({ ...cu, custom: true, category: undefined }),
		undefined,
	)
	assert.notEqual(
		brandSearchKey(cu),
		brandSearchKey({ ...cu, category: 'coffee' }),
	)
})

const searchPlace = (id: string, distance: number): Place => ({
	id,
	distance,
	name: id,
	lat: center.lat,
	lng: center.lng,
	address: '서울',
	source: 'kakao',
	phone: '',
})

test('여러 브랜드 결과를 거리순으로 합치고 같은 지점은 한 번만 표시하며 브랜드를 보존한다', async () => {
	const brands = brandsInCategory('convenience', BRANDS)
	const result = await searchBrandPlaces(
		brands,
		async brand => {
			if (brand.id === 'cu')
				return [searchPlace('shared', 100), searchPlace('cu-near', 20)]
			if (brand.id === 'gs25')
				return [searchPlace('shared', 100), searchPlace('gs-near', 10)]
			return []
		},
		new AbortController().signal,
	)
	assert.deepEqual(
		result.places.map(p => p.id),
		['gs-near', 'cu-near', 'shared'],
	)
	assert.deepEqual(
		result.places.map(p => p.brand?.id),
		['gs25', 'cu', 'cu'],
	)
	assert.equal(result.failedBrandCount, 0)
})

test('일부 브랜드 실패는 성공 결과와 함께 알리고 전체 실패는 오류로 구분한다', async () => {
	const brands = brandsInCategory('convenience', BRANDS)
	const result = await searchBrandPlaces(
		brands,
		async brand => {
			if (brand.id === 'cu') return [searchPlace('cu', 50)]
			throw new Error('검색 실패')
		},
		new AbortController().signal,
	)
	assert.equal(result.failedBrandCount, brands.length - 1)
	assert.equal(result.places[0].brand?.id, 'cu')
	await assert.rejects(
		searchBrandPlaces(
			brands,
			async () => {
				throw new Error('전체 연결 실패')
			},
			new AbortController().signal,
		),
		/전체 연결 실패/,
	)
	assert.deepEqual(
		await searchBrandPlaces([], async () => [], new AbortController().signal),
		{
			places: [],
			failedBrandCount: 0,
		},
	)
})

test('카테고리 검색은 최대 3건씩 실행하고 취소 후 나머지 브랜드를 요청하지 않는다', async () => {
	const brands: Brand[] = Array.from({ length: 7 }, (_, i) => ({
		...BRANDS[0],
		id: `b${i}`,
	}))
	let active = 0,
		maxActive = 0
	await searchBrandPlaces(
		brands,
		async () => {
			active++
			maxActive = Math.max(maxActive, active)
			await new Promise(resolve => setTimeout(resolve, 5))
			active--
			return []
		},
		new AbortController().signal,
	)
	assert.equal(maxActive, 3)
	const controller = new AbortController()
	let calls = 0
	await assert.rejects(
		searchBrandPlaces(
			brands,
			async () => {
				calls++
				controller.abort()
				return []
			},
			controller.signal,
		),
		{ name: 'AbortError' },
	)
	assert.equal(calls, 1)
})

test('브랜드의 업종 조건으로 입점 업체·사무실·주차장을 제외하고 기존 검색은 유지한다', () => {
	const books = { ...BRANDS[0], categoryPattern: '서점' }
	assert.equal(
		matchesPlaceCategory(books, '문화,예술 > 서점 > 대형서점 > 교보문고'),
		true,
	)
	for (const category of [
		'가정,생활 > 문구,사무용품 > 아트박스',
		'금융,보험 > 은행',
		'문화,예술 > 공연장',
		'교통,수송 > 주차장',
		'',
	])
		assert.equal(matchesPlaceCategory(books, category), false)
	const market = { ...BRANDS[0], categoryPattern: '대형마트|슈퍼마켓' }
	assert.equal(
		matchesPlaceCategory(market, '가정,생활 > 슈퍼마켓 > 노브랜드'),
		true,
	)
	assert.equal(
		matchesPlaceCategory(market, '가정,생활 > 편의점 > 이마트24'),
		false,
	)
	assert.equal(matchesPlaceCategory(BRANDS[0], ''), true)
})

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
