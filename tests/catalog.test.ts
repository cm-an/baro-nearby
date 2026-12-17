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
import {
	brandSuggestions,
	franchiseQuery,
	requestFranchiseBrands,
} from '../src/features/nearby/model/franchiseBrands.ts'
import {
	defaultSearchPreferences,
	readSearchPreferences,
	serializeSearchPreferences,
} from '../src/features/nearby/model/searchPreferences.ts'
import {
	emptyNearbyProfile,
	encodeNearbyProfile,
	readNearbyProfile,
	readStoredFavorites,
} from '../src/features/nearby/model/nearbyProfile.ts'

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

const franchise = {
	id: 'ftc-12345678901234567890',
	name: '우리피자(OUR PIZZA)',
	industry: '외식',
	subindustry: '피자',
}
const lookup = (rows: unknown) =>
	requestFranchiseBrands(
		'https://example.invalid',
		'public',
		'피자',
		0,
		new AbortController().signal,
		async () => Response.json(rows),
	)

test('브랜드 자동완성은 이름만 조회하고 공백·기호·긴 입력·연락처·주소는 보내지 않는다', async () => {
	for (const input of [
		'',
		'\t  ',
		'?!',
		'가'.repeat(61),
		'010-1234-5678',
		'메일@example.com',
		'https://example.com',
		'서울시 중구 세종대로 110',
		'강남구 역삼동123-1',
	]) {
		assert.equal(franchiseQuery(input), '')
	}
	assert.equal(franchiseQuery('쌀'), '쌀')
	assert.equal(franchiseQuery('가'.repeat(60)), '가'.repeat(60))
	const signal = new AbortController().signal
	let calls = 0
	const rows = Array.from({ length: 13 }, (_, index) => ({
		...franchise,
		id: 'ftc-' + (100000 + index),
	}))
	const result = await requestFranchiseBrands(
		'https://example.invalid/',
		'public',
		'  우리   피자 ',
		12,
		signal,
		async (url, init) => {
			calls++
			assert.equal(
				url,
				'https://example.invalid/rest/v1/rpc/search_franchise_brands',
			)
			assert.deepEqual(init, {
				method: 'POST',
				headers: { apikey: 'public', 'Content-Type': 'application/json' },
				body: JSON.stringify({
					p_query: '우리 피자',
					p_limit: 13,
					p_offset: 12,
				}),
				credentials: 'omit',
				referrerPolicy: 'no-referrer',
				signal,
			})
			return Response.json(rows)
		},
	)
	assert.equal(calls, 1)
	assert.equal(result.more, true)
	assert.equal(result.brands.length, 12)
	assert.equal(result.brands.at(-1)?.id, rows[11].id)
	assert.deepEqual(await lookup([]), { brands: [], more: false })
})

test('주소와 비슷한 상호는 숫자를 보내지 않고 기기에서 전체 이름을 대조한다', async () => {
	for (const [name, prefix] of [
		['샤브로21', '샤브로'],
		['읍천리 382', '읍천리'],
		['철인7호', '철인'],
		['마린보이 코다리1번가', '코다리'],
	]) {
		assert.equal(franchiseQuery(name), prefix)
		const { brands } = await requestFranchiseBrands(
			'https://example.invalid',
			'public',
			name,
			0,
			new AbortController().signal,
			async (_, init) => {
				assert.equal(JSON.parse(String(init?.body)).p_query, prefix)
				return Response.json([
					{ ...franchise, name: prefix + '식당' },
					{ ...franchise, id: 'ftc-00000000000000000001', name },
				])
			},
		)
		const result = brandSuggestions(name, [], [], brands)
		assert.deepEqual(result.items, [brands[1]])
		assert.equal(result.exact?.name, name)
	}
	assert.equal(franchiseQuery('강남구 역삼동 111'), '')
	assert.equal(franchiseQuery('세종대로 110'), '')
})

test('공정위 표기는 유지하고 괄호 속 영문 별칭은 지도 검색어에서 분리한다', async () => {
	const {
		brands: [brand],
	} = await lookup([
		{
			...franchise,
			pattern: '.*',
			logoSrc: 'https://example.invalid/logo',
			category: 'food',
		},
	])
	assert.deepEqual(brand, {
		id: franchise.id,
		name: franchise.name,
		query: '우리피자',
		mark: '우',
		color: '#B93619',
		bg: '#FFF1EB',
		description: '외식 · 피자',
	})
	const favorite = createPlaceFavorite(place, brand, legacy)!
	const items = [brand, favorite]
	assert.deepEqual(readStoredFavorites(serializeFavoritesList(items)), items)
	const profile = { ...emptyNearbyProfile(), favorites: items }
	assert.deepEqual(
		readNearbyProfile({ ...encodeNearbyProfile(profile), revision: 0 }),
		profile,
	)
	const settings = { ...defaultSearchPreferences(), brand }
	assert.deepEqual(
		readSearchPreferences(serializeSearchPreferences(settings)),
		settings,
	)
})

test('이름·검색어·별칭이 같으면 기존 로고와 ID를 쓰고 부분 일치하는 다른 브랜드는 남긴다', async () => {
	const labels = [
		'다 이-소',
		'씨유(ＣＵ)',
		'메가엠지씨커피(MEGA MGC COFFEE)',
		'이디야커피',
		'써브웨이(Subway)',
		'우리피자(OUR PIZZA)',
		'우리 피자',
		'우리피자치킨',
	]
	const { brands } = await lookup(
		labels.map((name, index) => ({
			...franchise,
			id: 'ftc-' + (100000 + index),
			name,
		})),
	)
	for (const [index, id] of [
		'daiso',
		'cu',
		'mega',
		'ediya',
		'subway',
	].entries()) {
		const oldBrand = legacy.find(item => item.id === id)
		const query = brands[index].query
		const result = brandSuggestions(query, legacy, [], [brands[index]])
		assert.deepEqual(result.items, [oldBrand])
		assert.equal(result.exact, oldBrand)
	}
	const saved = createSearchFavorite('우리 피자', [])!
	const custom = brandSuggestions('우리피자', legacy, [saved], brands.slice(5))
	assert.deepEqual(custom.items, [saved, brands[7]])
	assert.equal(custom.exact, saved)
	const repeated = brandSuggestions(
		'OUR pizza',
		legacy,
		[brands[5]],
		[brands[5]],
	)
	assert.deepEqual(repeated.items, [brands[5]])
	assert.equal(repeated.exact, brands[5])
	assert.equal(
		brandSuggestions('우리', legacy, [brands[5]], []).exact,
		undefined,
	)
})

test('잘못된 공정위 응답과 HTTP 오류를 빈 검색 결과로 처리하지 않는다', async () => {
	for (const bad of [
		{},
		[null],
		Array(14).fill(franchise),
		...[
			{ id: 'other' },
			{ id: 'ftc-12345' },
			{ id: 'ftc-' + '1'.repeat(21) },
			{ name: '' },
			{ name: '가'.repeat(61) },
			{ industry: null },
			{ subindustry: 1 },
		].map(fields => [{ ...franchise, ...fields }]),
	])
		await assert.rejects(lookup(bad))
	await assert.rejects(
		requestFranchiseBrands(
			'https://example.invalid',
			'public',
			'커피',
			0,
			new AbortController().signal,
			async () => new Response(null, { status: 503 }),
		),
	)
})
