import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseBrandCatalog } from '../src/features/nearby/model/brandCatalog.ts'
import {
	BRANDS,
	DEFAULT_FAVORITES,
} from '../src/features/nearby/model/catalog.ts'
import {
	createSearchFavorite,
	restoreSavedSearches,
	serializeSavedSearches,
	createPlaceFavorite,
	isPlaceFavorite,
	restoreFavoritesList,
	serializeFavoritesList,
} from '../src/features/nearby/model/favorites.ts'
import type { Place } from '../src/features/nearby/model/types.ts'

test('영화관 검색은 기존 브랜드로 저장하고 새로고침 후 같은 로고와 카테고리로 복구한다', () => {
	const allBrands = parseBrandCatalog(
		JSON.parse(
			readFileSync(
				new URL('../public/catalog/brands.json', import.meta.url),
				'utf8',
			),
		),
	).brands
	const cinemas = [' cgv ', '롯데시네마', '메가박스'].map(name =>
		createSearchFavorite(name, allBrands)!,
	)
	assert.ok(
		cinemas.every(
			brand => brand.category === 'cinema' && !brand.custom && brand.logoSrc,
		),
	)
	const favorites = [BRANDS[0], ...cinemas]
	assert.deepEqual(
		restoreFavoritesList(serializeFavoritesList(favorites)),
		favorites,
	)
})

test('기존 브랜드 순서와 빈 즐겨찾기를 유지하며 새 저장 형식으로 옮긴다', () => {
	assert.deepEqual(
		restoreSavedSearches(null).map(item => item.id),
		DEFAULT_FAVORITES,
	)
	assert.deepEqual(restoreSavedSearches(null, '["cu","daiso"]'), [
		BRANDS[1],
		BRANDS[0],
	])
	assert.deepEqual(restoreSavedSearches(null, '[]'), [])
	assert.deepEqual(
		restoreSavedSearches(serializeSavedSearches([]), '["cu"]'),
		[],
	)
	assert.deepEqual(restoreSavedSearches('{broken', '["cu"]'), [BRANDS[1]])
})

test('일반 가게 검색어를 왕복 저장하고 브랜드와 섞인 순서를 보존한다', () => {
	const shop = createSearchFavorite('  진주회관  ')!
	const favorites = [BRANDS[1], shop, BRANDS[0]]
	assert.equal(shop.name, '진주회관')
	assert.equal(shop.custom, true)
	assert.deepEqual(
		restoreSavedSearches(serializeSavedSearches(favorites)),
		favorites,
	)
	const saved = JSON.parse(serializeSavedSearches(favorites))
	assert.deepEqual(saved.items[1], { type: 'query', query: '진주회관' })
})

test('브랜드 별칭과 대소문자·공백이 다른 검색어는 중복 복구하지 않는다', () => {
	const raw = JSON.stringify({
		version: 2,
		items: [
			{ type: 'query', query: ' CU ' },
			{ type: 'brand', id: 'cu' },
			{ type: 'query', query: 'Morris   Shop' },
			{ type: 'query', query: ' morris shop ' },
		],
	})
	const favorites = restoreSavedSearches(raw)
	assert.equal(favorites.length, 2)
	assert.equal(favorites[0], BRANDS[1])
	assert.equal(favorites[1].query, 'Morris Shop')
	assert.equal(createSearchFavorite('스타 벅스')?.id, 'starbucks')
})

test('잘못된 저장 항목과 추가 속성을 무시하고 사용자 입력을 검색 패턴으로 해석하지 않는다', () => {
	const raw = JSON.stringify({
		version: 2,
		items: [
			null,
			{ type: 'brand', id: 'unknown' },
			{ type: 'query', query: 7 },
			{ type: 'query', query: '' },
			{
				type: 'query',
				query: '우리.*가게 <b>',
				pattern: '.*',
				logoSrc: 'https://example.com/logo.png',
				fuel: true,
			},
			{ type: 'brand', id: 'daiso', name: '가짜 이름', pattern: '.*' },
		],
	})
	const favorites = restoreSavedSearches(raw)
	assert.equal(favorites.length, 2)
	assert.equal(favorites[0].query, '우리.*가게 <b>')
	assert.equal(favorites[0].pattern, undefined)
	assert.equal(favorites[0].logoSrc, undefined)
	assert.equal(favorites[0].fuel, undefined)
	assert.equal(favorites[1], BRANDS[0])
})

test('빈 검색어·과도한 길이·제어 문자를 거절하고 한글 조합을 정규화한다', () => {
	assert.equal(createSearchFavorite('   '), null)
	assert.equal(createSearchFavorite('가'.repeat(61)), null)
	assert.equal(createSearchFavorite('가게\u0000'), null)
	assert.equal(createSearchFavorite('가'.repeat(60))?.query.length, 60)
	assert.equal(
		createSearchFavorite('\u1100\u1161게')?.id,
		createSearchFavorite('가게')?.id,
	)
})

const shop: Place = {
	id: '12345',
	name: '김밥천국 종로1번가점',
	lat: 37.57,
	lng: 126.98,
	address: '서울 종로구 종로 1',
	roadAddress: '서울 종로구 종로 1',
	lotAddress: '서울 종로구 종로1가 1',
	categoryName: '음식점 > 분식',
	phone: '02-123-4567',
	source: 'kakao',
	distance: 100,
	url: 'https://example.com/not-persisted',
}

test('v3로 이전해도 v2 검색어의 순서와 빈 목록을 보존한다', () => {
	const searches = [createSearchFavorite('김밥천국')!, BRANDS[1]]
	assert.deepEqual(
		restoreFavoritesList(null, serializeSavedSearches(searches)),
		searches,
	)
	assert.deepEqual(restoreFavoritesList(null, serializeSavedSearches([])), [])
	assert.deepEqual(
		restoreFavoritesList(
			serializeFavoritesList([]),
			serializeSavedSearches(searches),
		),
		[],
	)
	assert.deepEqual(restoreFavoritesList('{broken', null, '["cu"]'), [BRANDS[1]])
})

test('검색어와 특정 지점을 독립적으로 저장하고 같은 이름의 다른 지점도 구분한다', () => {
	const query = createSearchFavorite('김밥천국')!
	const first = createPlaceFavorite(shop, query)!
	const second = createPlaceFavorite({ ...shop, id: '67890' }, query)!
	const otherSearch = createPlaceFavorite(shop, BRANDS[1])!
	const restored = restoreFavoritesList(
		serializeFavoritesList([query, first, second, otherSearch]),
	)
	assert.deepEqual(
		restored.map(item => item.id),
		[query.id, first.id, second.id],
	)
	assert.equal(isPlaceFavorite(restored[0]), false)
	assert.equal(isPlaceFavorite(restored[1]), true)
	assert.deepEqual(
		restoreFavoritesList(serializeFavoritesList([second, query, first])),
		[second, query, first],
	)
})

test('선택한 지점의 주소와 좌표만 보존하며 검색 당시 거리나 외부 URL은 저장하지 않는다', () => {
	const place = createPlaceFavorite(shop, BRANDS[0])!
	const serialized = serializeFavoritesList([place])
	assert.deepEqual(restoreFavoritesList(serialized), [place])
	assert.equal(place.place.lat, shop.lat)
	assert.equal(place.place.roadAddress, shop.roadAddress)
	assert.equal('distance' in place.place, false)
	assert.equal('url' in place.place, false)
	const data = JSON.parse(serialized)
	data.items[0].place.url = 'javascript:alert(1)'
	data.items[0].place.distance = 9999
	data.items[0].search.logoSrc = 'https://example.com/logo.png'
	assert.deepEqual(restoreFavoritesList(JSON.stringify(data)), [place])
})

test('예시·잘못된 좌표·식별자가 없는 장소는 저장하거나 복구하지 않는다', () => {
	for (const invalid of [
		{ ...shop, source: 'preview' as const },
		{ ...shop, lat: NaN },
		{ ...shop, lng: 181 },
		{ ...shop, id: '' },
		{ ...shop, name: '' },
	])
		assert.equal(createPlaceFavorite(invalid, BRANDS[0]), null)
	assert.ok(
		createPlaceFavorite({ ...shop, source: 'osm', id: 'node/123' }, BRANDS[0]),
	)
	const raw = JSON.stringify({
		version: 3,
		items: [
			{
				type: 'place',
				place: { ...shop, lat: 91 },
				search: { type: 'brand', id: 'daiso' },
			},
			{ type: 'place', place: shop, search: { type: 'brand', id: 'unknown' } },
			{ type: 'brand', id: 'cu' },
		],
	})
	assert.deepEqual(restoreFavoritesList(raw), [BRANDS[1]])
})
