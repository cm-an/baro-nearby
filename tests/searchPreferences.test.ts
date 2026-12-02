import test from 'node:test'
import assert from 'node:assert/strict'
import { BRANDS, CATEGORIES } from '../src/features/nearby/model/catalog.ts'
import { createSearchFavorite } from '../src/features/nearby/model/favorites.ts'
import {
	defaultSearchPreferences,
	readSearchPreferences,
	resolveSearchPreferences,
	canResolveSearchPreferences,
	serializeSearchPreferences,
} from '../src/features/nearby/model/searchPreferences.ts'

const catalog = { brands: BRANDS, categories: CATEGORIES }
const office = {
	id: 'office',
	name: '회사',
	address: '서울 중구 세종대로 110',
	lat: 37.5665,
	lng: 126.978,
}

test('마지막 브랜드·검색 위치·반경을 왕복 복원하고 카테고리 선택도 독립적으로 유지한다', () => {
	for (const radius of [1000, 3000, 5000]) {
		const state = {
			...defaultSearchPreferences(),
			brand: BRANDS[1],
			radius,
			origin: {
				center: { lat: office.lat, lng: office.lng },
				name: '회사',
				gps: false,
				savedLocationId: office.id,
			},
		}
		const restored = resolveSearchPreferences(
			readSearchPreferences(serializeSearchPreferences(state)),
			catalog,
			[office],
		)
		assert.deepEqual(restored, state)
		assert.equal(
			resolveSearchPreferences(
				readSearchPreferences(
					serializeSearchPreferences({ ...state, categoryId: 'convenience' }),
				),
				catalog,
				[office],
			).categoryId,
			'convenience',
		)
	}
})

test('카탈로그가 늦게 도착한 카테고리는 준비 전 복원을 보류하고 삭제된 카테고리는 브랜드로 돌아간다', () => {
	const state = {
		...defaultSearchPreferences(),
		brand: BRANDS[1],
		categoryId: 'books',
	}
	const snapshot = readSearchPreferences(serializeSearchPreferences(state))
	assert.equal(canResolveSearchPreferences(snapshot, catalog), false)
	const expanded = {
		brands: [...BRANDS, { ...BRANDS[0], id: 'kyobo', category: 'books' }],
		categories: [...CATEGORIES, { id: 'books', name: '서점' }],
	}
	assert.equal(canResolveSearchPreferences(snapshot, expanded), true)
	assert.equal(
		resolveSearchPreferences(snapshot, expanded, []).categoryId,
		'books',
	)
	const fallback = resolveSearchPreferences(snapshot, catalog, [])
	assert.equal(fallback.categoryId, null)
	assert.equal(fallback.brand.id, 'cu')
})

test('카탈로그의 최신 브랜드 정보를 우선하고 제거된 브랜드는 저장한 정보로 복원한다', () => {
	const state = { ...defaultSearchPreferences(), brand: BRANDS[1] }
	const snapshot = readSearchPreferences(serializeSearchPreferences(state))
	const updated = {
		...BRANDS[1],
		query: '새 CU',
		logoSrc: 'https://example.com/new.png',
	}
	assert.equal(
		resolveSearchPreferences(snapshot, { ...catalog, brands: [updated] }, [])
			.brand,
		updated,
	)
	assert.equal(
		resolveSearchPreferences(snapshot, { brands: [], categories: [] }, []).brand
			.id,
		'cu',
	)
})

test('직접 검색어는 같은 이름의 브랜드가 추가되어도 임의 브랜드 정보와 합치지 않는다', () => {
	const state = {
		...defaultSearchPreferences(),
		brand: createSearchFavorite('진주회관', [])!,
	}
	const snapshot = readSearchPreferences(serializeSearchPreferences(state))
	const restored = resolveSearchPreferences(
		snapshot,
		{
			...catalog,
			brands: [{ ...BRANDS[0], name: '진주회관', query: '다른 검색어' }],
		},
		[],
	)
	assert.equal(restored.brand.id, 'query:진주회관')
	assert.equal(restored.brand.query, '진주회관')
	assert.equal(restored.brand.custom, true)
})

test('집·회사 편집 내용을 반영하고 삭제된 저장 위치는 마지막 좌표만 유지한다', () => {
	const state = {
		...defaultSearchPreferences(),
		origin: {
			center: { lat: 37.5, lng: 127 },
			name: '회사',
			gps: false,
			savedLocationId: 'office',
		},
	}
	const snapshot = readSearchPreferences(serializeSearchPreferences(state))
	const renamed = { ...office, name: '새 회사', lat: 37.55 }
	const restored = resolveSearchPreferences(snapshot, catalog, [renamed])
	assert.equal(restored.origin.name, '새 회사')
	assert.equal(restored.origin.center.lat, 37.55)
	const deleted = resolveSearchPreferences(snapshot, catalog, [])
	assert.deepEqual(deleted.origin.center, state.origin.center)
	assert.equal(deleted.origin.savedLocationId, undefined)
	assert.equal(deleted.origin.name, '마지막 검색 위치')
})

test('GPS 복원은 과거 위치임을 표시하고 저장하지 않은 화면 상태나 추가 필드를 남기지 않는다', () => {
	const state = {
		...defaultSearchPreferences(),
		origin: { center: { lat: 37.5, lng: 127 }, name: '내 위치', gps: true },
	}
	const raw = serializeSearchPreferences({
		...state,
		modal: 'info',
		history: ['not stored'],
	} as typeof state)
	const restored = resolveSearchPreferences(
		readSearchPreferences(raw),
		catalog,
		[],
	)
	assert.equal(restored.origin.gps, false)
	assert.equal(restored.origin.name, '마지막 내 위치')
	assert.deepEqual(restored.origin.center, state.origin.center)
	assert.equal(JSON.parse(raw).modal, undefined)
	assert.equal(JSON.parse(raw).history, undefined)
})

test('손상된 값과 미지원 형식은 기본값으로 복원하고 잘못된 좌표·반경은 부분 복구한다', () => {
	for (const raw of [null, '{bad', '{"version":99}'])
		assert.deepEqual(
			resolveSearchPreferences(readSearchPreferences(raw), catalog, []),
			defaultSearchPreferences(),
		)
	const raw = JSON.parse(
		serializeSearchPreferences({
			...defaultSearchPreferences(),
			brand: BRANDS[1],
		}),
	)
	raw.radius = 99999
	raw.origin.center.lat = 95
	const restored = resolveSearchPreferences(
		readSearchPreferences(JSON.stringify(raw)),
		catalog,
		[],
	)
	assert.equal(restored.radius, 3000)
	assert.deepEqual(restored.origin, defaultSearchPreferences().origin)
	assert.equal(restored.brand.id, 'cu')
})
