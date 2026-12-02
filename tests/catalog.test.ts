import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BRANDS } from '../src/features/nearby/model/catalog.ts'
import {
	CATALOG_URL,
	parseBrandCatalog,
	requestBrandCatalog,
	mergeBrands,
} from '../src/features/nearby/model/brandCatalog.ts'
import {
	createPlaceFavorite,
	createSearchFavorite,
	restoreFavoritesList,
	serializeFavoritesList,
	refreshFavorites,
	hasUnresolvedLegacyBrands,
} from '../src/features/nearby/model/favorites.ts'
import { findBrand } from '../src/features/nearby/model/search.ts'

const fixture = JSON.parse(
	readFileSync(
		new URL('../public/catalog/brands.json', import.meta.url),
		'utf8',
	),
)
const legacy = parseBrandCatalog(fixture).brands
const externalBrand = {
	id: 'sample-cinema',
	name: '새 영화관',
	query: '새 영화관',
	mark: '영',
	color: '#352461',
	bg: '#F1EDFA',
	category: 'cinema',
	categoryPattern: '영화관',
	logoSrc: 'logos/new.png',
}
const sample = { ...fixture, brands: [externalBrand] }
const place = {
	id: '12345',
	name: '새 영화관 강남점',
	lat: 37.5,
	lng: 127,
	address: '서울 강남구',
	phone: '',
	distance: 10,
	source: 'kakao' as const,
}

test('외부 목록의 새 브랜드·상대 로고 주소를 읽고 검색과 저장에 사용한다', () => {
	assert.equal(BRANDS.length, 5)
	const catalog = parseBrandCatalog(sample)
	const brand = catalog.brands[0]
	assert.equal(brand.logoSrc, new URL('logos/new.png', CATALOG_URL).href)
	assert.equal(findBrand('새 영화관', catalog.brands), brand)
	assert.equal(createSearchFavorite('새 영화관', catalog.brands), brand)
	assert.equal(mergeBrands(BRANDS, catalog.brands).length, 6)
	assert.equal(
		mergeBrands(BRANDS, [{ ...BRANDS[0], name: '수정된 이름' }])[0].name,
		'수정된 이름',
	)
})

test('새 카테고리는 앱 코드 수정 없이 불러오고 잘못된 목록은 부분 반영하지 않는다', () => {
	assert.equal(
		parseBrandCatalog({
			...sample,
			categories: [{ id: 'books', name: '서점' }],
			brands: [{ ...externalBrand, category: 'books' }],
		}).categories.at(-1)?.name,
		'서점',
	)
	for (const bad of [
		{ ...sample, version: 2 },
		{ ...sample, brands: [] },
		{ ...sample, brands: [externalBrand, externalBrand] },
		{ ...sample, brands: [{ ...externalBrand, category: 'missing' }] },
		{
			...sample,
			brands: [{ ...externalBrand, logoSrc: 'javascript:alert(1)' }],
		},
		{ ...sample, brands: [{ ...externalBrand, query: '' }] },
		{ ...sample, brands: [{ ...externalBrand, categoryPattern: '[' }] },
		{ ...sample, brands: [{ ...externalBrand, categoryPattern: false }] },
	])
		assert.throws(() => parseBrandCatalog(bad))
})

test('외부 브랜드가 삭제되거나 목록이 실패해도 v4의 검색·지점·순서를 복구한다', () => {
	const brand = parseBrandCatalog(sample).brands[0]
	const shop = createPlaceFavorite(place, brand, [brand])!
	const favorites = [brand, createSearchFavorite('진주회관')!, shop]
	const raw = serializeFavoritesList(favorites)
	assert.equal(JSON.parse(raw).version, 4)
	assert.deepEqual(restoreFavoritesList(raw, null, null, []), favorites)
	assert.deepEqual(refreshFavorites(favorites, []), favorites)
	const updated = refreshFavorites(favorites, [{ ...brand, name: '새 이름' }])
	assert.deepEqual(
		updated.map(item => item.id),
		favorites.map(item => item.id),
	)
	assert.equal('kind' in updated[2] && updated[2].place.lat, place.lat)
})

test('같은 이름의 브랜드가 새로 등록돼도 v4 검색어와 개별 지점의 식별자를 보존한다', () => {
	const brand = parseBrandCatalog(sample).brands[0]
	const query = createSearchFavorite(brand.query, [])!
	const shop = createPlaceFavorite(place, query, [])!
	const favorites = [query, brand, shop]
	const restored = restoreFavoritesList(
		serializeFavoritesList(favorites),
		null,
		null,
		[brand],
	)
	assert.deepEqual(restored, favorites)
	assert.deepEqual(refreshFavorites(restored, [brand]), favorites)
})

test('기존 v1·v2·v3의 모든 18개 브랜드와 지점을 비상용 목록으로 이전한다', () => {
	const ids = legacy.map(b => b.id)
	const v3 = JSON.stringify({
		version: 3,
		items: ids.map(id => ({ type: 'brand', id })),
	})
	const v2 = JSON.stringify({
		version: 2,
		items: ids.map(id => ({ type: 'brand', id })),
	})
	for (const restored of [
		restoreFavoritesList(v3, null, null, legacy),
		restoreFavoritesList(null, v2, null, legacy),
		restoreFavoritesList(null, null, JSON.stringify(ids), legacy),
	]) {
		assert.deepEqual(
			restored.map(item => item.id),
			ids,
		)
		assert.deepEqual(
			restoreFavoritesList(serializeFavoritesList(restored), null, null, []),
			restored,
		)
	}
	const cinema = legacy.find(b => b.id === 'cgv')!
	const storedPlace = JSON.stringify({
		version: 3,
		items: [{ type: 'place', place, search: { type: 'brand', id: cinema.id } }],
	})
	assert.equal(
		restoreFavoritesList(storedPlace, null, null, legacy)[0].name,
		place.name,
	)
	assert.deepEqual(
		restoreFavoritesList('{"version":3,"items":[]}', null, null, legacy),
		[],
	)
	assert.equal(hasUnresolvedLegacyBrands(v3, null, null, BRANDS), true)
	assert.equal(hasUnresolvedLegacyBrands(v3, null, null, legacy), false)
	assert.equal(hasUnresolvedLegacyBrands(storedPlace, null, null, BRANDS), true)
})

test('네트워크·HTTP 오류와 잘못된 JSON을 거절하고 정상 목록만 받아들인다', async () => {
	const signal = new AbortController().signal
	const fetched = await requestBrandCatalog(
		CATALOG_URL,
		signal,
		async () => new Response(JSON.stringify(sample)),
	)
	assert.equal(fetched.brands[0].id, externalBrand.id)
	await assert.rejects(
		requestBrandCatalog(
			CATALOG_URL,
			signal,
			async () => new Response('{}', { status: 503 }),
		),
	)
	await assert.rejects(
		requestBrandCatalog(
			CATALOG_URL,
			signal,
			async () => new Response('{broken'),
		),
	)
	await assert.rejects(
		requestBrandCatalog(CATALOG_URL, signal, async () => {
			throw new Error('offline')
		}),
	)
})
