import assert from 'node:assert/strict'
import test from 'node:test'
import { BRANDS, CATEGORIES } from '../src/features/nearby/model/catalog.ts'
import { createSearchFavorite } from '../src/features/nearby/model/favorites.ts'
import { defaultSearchPreferences } from '../src/features/nearby/model/searchPreferences.ts'
import {
	matchesSearchShortcut,
	resolveSearchShortcut,
	restoreSearchShortcuts,
	serializeSearchShortcuts,
	shortcutSummary,
	upsertSearchShortcut,
	type SearchShortcut,
} from '../src/features/nearby/model/searchShortcuts.ts'

const catalog = { brands: BRANDS, categories: CATEGORIES }
const shortcut = (
	id = 'office-stores',
	name = '회사 편의점',
): SearchShortcut => ({
	id,
	name,
	categoryName: '편의점',
	preferences: {
		...defaultSearchPreferences(),
		brand: BRANDS[1],
		categoryId: 'convenience',
		radius: 1000,
		origin: {
			center: { lat: 37.5665, lng: 126.978 },
			name: '회사',
			gps: false,
			savedLocationId: 'office',
		},
	},
})
const office = {
	id: 'office',
	name: '새 회사',
	address: '서울 중구 세종대로 110',
	lat: 37.5666,
	lng: 126.9781,
}

test('브랜드·카테고리·직접 검색어와 모든 반경의 검색 조합을 순서대로 왕복 보관한다', () => {
	const custom = createSearchFavorite('진주회관', [])!
	const values: SearchShortcut[] = [BRANDS[0], custom].flatMap((brand, index) =>
		[1000, 3000, 5000].map(radius => ({
			...shortcut(`search-${index}-${radius}`, `검색 ${index} ${radius}`),
			preferences: {
				...shortcut().preferences,
				categoryId: null,
				brand,
				radius,
			},
		})),
	)
	values.push(shortcut())
	assert.deepEqual(
		restoreSearchShortcuts(serializeSearchShortcuts(values)),
		values,
	)
	assert.equal(
		shortcutSummary(shortcut(), catalog, [office]),
		'새 회사 · 편의점 · 1km',
	)
})

test('이름을 정규화하고 중복·빈 이름·과도한 길이·저장 한도를 막으며 수정 순서는 유지한다', () => {
	const first = upsertSearchShortcut([], shortcut('first', '  회사   편의점  '))
	assert.equal(first[0].name, '회사 편의점')
	assert.throws(
		() => upsertSearchShortcut(first, shortcut('second', '회사 편의점')),
		/같은 이름/,
	)
	assert.throws(
		() => upsertSearchShortcut(first, shortcut('empty', '   ')),
		/이름/,
	)
	assert.throws(
		() => upsertSearchShortcut(first, shortcut('long', '가'.repeat(21))),
		/이름/,
	)
	const twenty = Array.from({ length: 20 }, (_, i) =>
		shortcut(`id-${i}`, `조합 ${i}`),
	)
	assert.throws(() => upsertSearchShortcut(twenty, shortcut()), /최대 20개/)
	const edited = upsertSearchShortcut(twenty, shortcut('id-5', '회사 새 검색'))
	assert.equal(edited.length, 20)
	assert.equal(edited[5].name, '회사 새 검색')
	assert.deepEqual(
		edited.map(i => i.id),
		twenty.map(i => i.id),
	)
})

test('손상된 조합은 기본 다이소 검색으로 복구하지 않고 제외하며 유효한 항목은 보존한다', () => {
	const stored = JSON.parse(serializeSearchShortcuts([shortcut()])).items[0]
	const invalid = [
		{ ...stored, id: '../bad' },
		{ ...stored, preferences: { ...stored.preferences, radius: 2000 } },
		{
			...stored,
			preferences: {
				...stored.preferences,
				brand: { type: 'brand', value: {} },
			},
		},
		{ ...stored, preferences: { ...stored.preferences, categoryId: 'all' } },
		{
			...stored,
			preferences: {
				...stored.preferences,
				origin: { name: '회사', center: { lat: 91, lng: 0 } },
			},
		},
		{ ...stored, preferences: { ...stored.preferences, version: 2 } },
	]
	assert.deepEqual(
		restoreSearchShortcuts(
			JSON.stringify({ version: 1, items: [...invalid, stored, stored] }),
		),
		[shortcut()],
	)
	for (const raw of [
		null,
		'broken',
		'{"version":2,"items":[]}',
		'{"version":1,"items":{}}',
	])
		assert.deepEqual(restoreSearchShortcuts(raw), [])
	assert.throws(
		() =>
			upsertSearchShortcut([], {
				...shortcut(),
				preferences: { ...shortcut().preferences, radius: 2000 },
			}),
		/검색 조건/,
	)
})

test('집·회사 변경은 최신 위치를 따르고 위치 삭제 후에는 저장한 좌표를 독립적으로 사용한다', () => {
	const original = shortcut()
	const moved = resolveSearchShortcut(original, catalog, [office])
	assert.ok('preferences' in moved)
	assert.deepEqual(moved.preferences.origin, {
		center: { lat: office.lat, lng: office.lng },
		name: office.name,
		gps: false,
		savedLocationId: office.id,
	})
	const removed = resolveSearchShortcut(original, catalog, [])
	assert.ok('preferences' in removed)
	assert.deepEqual(removed.preferences.origin, {
		center: original.preferences.origin.center,
		name: '회사',
		gps: false,
	})
	assert.equal(original.preferences.origin.savedLocationId, 'office')
})

test('제거되거나 비어 있는 카테고리는 다른 브랜드로 실행하지 않고 안내한다', () => {
	for (const missing of [
		{ brands: BRANDS, categories: [] },
		{ brands: [], categories: CATEGORIES },
	])
		assert.ok('error' in resolveSearchShortcut(shortcut(), missing, []))
	const updated = {
		...catalog,
		categories: CATEGORIES.map(c =>
			c.id === 'convenience' ? { ...c, name: '편의점 전체' } : c,
		),
	}
	assert.match(shortcutSummary(shortcut(), updated, []), /편의점 전체/)
	assert.ok('preferences' in resolveSearchShortcut(shortcut(), updated, []))
})

test('브랜드 최신 정보를 사용하고 삭제된 브랜드 스냅샷과 직접 검색어의 정체성을 보존한다', () => {
	const single = {
		...shortcut(),
		preferences: { ...shortcut().preferences, categoryId: null },
	}
	const latest = { ...BRANDS[1], query: '새 CU' }
	const updated = resolveSearchShortcut(
		single,
		{ ...catalog, brands: [latest] },
		[],
	)
	assert.ok('preferences' in updated)
	assert.equal(updated.preferences.brand.query, '새 CU')
	const removed = resolveSearchShortcut(
		single,
		{ brands: [], categories: [] },
		[],
	)
	assert.ok('preferences' in removed)
	assert.deepEqual(removed.preferences.brand, single.preferences.brand)
	const custom = createSearchFavorite('진주회관', [])!
	const query = {
		...single,
		preferences: { ...single.preferences, brand: custom },
	}
	const result = resolveSearchShortcut(
		restoreSearchShortcuts(serializeSearchShortcuts([query]))[0],
		{
			...catalog,
			brands: [{ ...BRANDS[0], name: '진주회관', query: '진주회관' }],
		},
		[],
	)
	assert.ok('preferences' in result)
	assert.equal(result.preferences.brand.id, custom.id)
	assert.equal(result.preferences.brand.custom, true)
})

test('GPS 조합은 고정 좌표로 보관하고 결과·이력·추가 속성은 직렬화하지 않는다', () => {
	const item = shortcut()
	const p = {
		...item.preferences,
		origin: { center: { lat: 37.5, lng: 127 }, name: '내 위치', gps: true },
		modal: 'details',
		history: ['secret'],
	}
	const raw = serializeSearchShortcuts([{ ...item, preferences: p }])
	const restored = restoreSearchShortcuts(raw)[0]
	assert.equal(restored.preferences.origin.gps, false)
	assert.equal(restored.preferences.origin.name, '마지막 내 위치')
	assert.deepEqual(restored.preferences.origin.center, p.origin.center)
	assert.doesNotMatch(raw, /history|secret|modal/)
})

test('활성 조합은 위치·검색 대상·반경이 모두 일치할 때만 표시한다', () => {
	const state = shortcut().preferences
	assert.equal(
		matchesSearchShortcut(state, { ...state, brand: BRANDS[0] }),
		true,
	)
	assert.equal(matchesSearchShortcut(state, { ...state, radius: 3000 }), false)
	assert.equal(
		matchesSearchShortcut(state, {
			...state,
			origin: { ...state.origin, center: { lat: 36, lng: 127 } },
		}),
		false,
	)
	assert.equal(
		matchesSearchShortcut(state, { ...state, categoryId: null }),
		false,
	)
	assert.equal(
		matchesSearchShortcut(
			{ ...state, categoryId: null },
			{ ...state, categoryId: null, brand: BRANDS[0] },
		),
		false,
	)
})
