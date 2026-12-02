import assert from 'node:assert/strict'
import test from 'node:test'
import { BRANDS, CATEGORIES } from '../src/features/nearby/model/catalog.ts'
import {
	readBrandGroup,
	resolveBrandGroup,
	restoreBrandGroups,
	serializeBrandGroups,
	upsertBrandGroup,
	type BrandGroup,
} from '../src/features/nearby/model/brandGroups.ts'
import {
	defaultSearchPreferences,
	readSearchPreferences,
	resolveSearchPreferences,
	serializeSearchPreferences,
} from '../src/features/nearby/model/searchPreferences.ts'
import {
	matchesSearchShortcut,
	restoreSearchShortcuts,
	resolveSearchShortcut,
	serializeSearchShortcuts,
	shortcutSummary,
} from '../src/features/nearby/model/searchShortcuts.ts'
import { searchBrandPlaces } from '../src/features/nearby/model/search.ts'

const catalog = { brands: BRANDS, categories: CATEGORIES }
const group = (id = 'my-brands', name = '내 브랜드'): BrandGroup => ({
	id,
	name,
	brands: [BRANDS[0], BRANDS[1], BRANDS[3]],
})

test('서로 다른 분류의 브랜드 묶음과 순서·빈 목록을 왕복 복원하고 추가 속성을 제거한다', () => {
	const item = group()
	assert.deepEqual(
		restoreBrandGroups(serializeBrandGroups([item, group('coffee', '카페')])),
		[item, group('coffee', '카페')],
	)
	assert.deepEqual(restoreBrandGroups(serializeBrandGroups([])), [])
	assert.deepEqual(
		readBrandGroup({
			...item,
			location: 'private',
			brands: item.brands.map(brand => ({ ...brand, token: 'private' })),
		}),
		item,
	)
	assert.doesNotMatch(
		serializeBrandGroups([
			{
				...item,
				brands: item.brands.map(brand => ({ ...brand, history: 'secret' })),
			},
		]),
		/secret|history/,
	)
})

test('이름 중복과 범위·브랜드 수·손상 데이터를 거절하며 같은 브랜드는 중복 검색하지 않는다', () => {
	assert.equal(
		readBrandGroup({ ...group(), brands: [BRANDS[0], BRANDS[0]] })?.brands
			.length,
		1,
	)
	for (const invalid of [
		{ ...group(), name: '' },
		{ ...group(), name: '가'.repeat(21) },
		{ ...group(), brands: [] },
		{ ...group(), brands: [{ ...BRANDS[0], custom: true }] },
		{ ...group(), brands: [BRANDS[0], {}] },
		{ ...group(), brands: Array.from({ length: 11 }, () => BRANDS[0]) },
		{ ...group(), id: '../bad' },
	])
		assert.equal(readBrandGroup(invalid), null)
	const first = upsertBrandGroup([], group('first', '  내   브랜드 '))
	assert.equal(first[0].name, '내 브랜드')
	assert.throws(
		() => upsertBrandGroup(first, group('second', '내 브랜드')),
		/같은 이름/,
	)
	assert.deepEqual(
		restoreBrandGroups(
			JSON.stringify({ version: 1, items: [null, {}, first[0], first[0]] }),
		),
		first,
	)
	for (const raw of [
		null,
		'broken',
		'{"version":2}',
		'{"version":1,"items":{}}',
	])
		assert.deepEqual(restoreBrandGroups(raw), [])
})

test('최대 20개 묶음을 저장하고 수정 시 ID·순서를 유지한다', () => {
	const items = Array.from({ length: 20 }, (_, i) =>
		group(`g-${i}`, `묶음 ${i}`),
	)
	assert.throws(() => upsertBrandGroup(items, group()), /최대 20개/)
	const edited = upsertBrandGroup(items, {
		...group('g-3', '수정한 묶음'),
		brands: [BRANDS[2]],
	})
	assert.deepEqual(
		edited.map(item => item.id),
		items.map(item => item.id),
	)
	assert.equal(edited[3].brands[0].id, BRANDS[2].id)
	assert.equal(edited[3].name, '수정한 묶음')
})

test('최신 카탈로그 정보는 반영하고 제거된 브랜드와 선택 순서는 유지한다', () => {
	const item = group()
	const updated = {
		...BRANDS[1],
		name: '새 CU',
		query: '새 CU',
		pattern: 'new-cu',
	}
	const result = resolveBrandGroup(item, [updated])
	assert.equal(result.brands[1], updated)
	assert.equal(result.brands[0], item.brands[0])
	assert.deepEqual(
		result.brands.map(b => b.id),
		item.brands.map(b => b.id),
	)
	assert.equal(item.brands[1].name, BRANDS[1].name)
})

test('마지막 검색은 묶음·위치·반경을 복원하고 저장된 최신 묶음 수정도 반영한다', () => {
	const state = {
		...defaultSearchPreferences(),
		group: group(),
		categoryId: 'convenience',
		radius: 1000,
	}
	const saved = readSearchPreferences(serializeSearchPreferences(state))!
	assert.deepEqual(saved.group, group())
	assert.equal(saved.categoryId, null)
	const edited = { ...group(), name: '수정한 내 브랜드', brands: [BRANDS[2]] }
	const restored = resolveSearchPreferences(saved, catalog, [], [edited])
	assert.deepEqual(restored.group, edited)
	assert.equal(restored.radius, 1000)
	assert.deepEqual(restored.origin, state.origin)
	assert.deepEqual(
		resolveSearchPreferences(saved, catalog, [], []).group,
		group(),
	)
})

test('검색 조합의 묶음은 최신 편집을 따르고 묶음 삭제 후에는 스냅샷 검색을 유지한다', () => {
	const item = {
		id: 'home-group',
		name: '집 내 브랜드',
		preferences: { ...defaultSearchPreferences(), group: group() },
	}
	const stored = restoreSearchShortcuts(serializeSearchShortcuts([item]))[0]
	assert.deepEqual(stored, item)
	const edited = { ...group(), name: '내 새 브랜드', brands: [BRANDS[2]] }
	const result = resolveSearchShortcut(stored, catalog, [], [edited])
	assert.ok('preferences' in result)
	assert.deepEqual(result.preferences.group, edited)
	assert.match(shortcutSummary(stored, catalog, [], [edited]), /내 새 브랜드/)
	const removed = resolveSearchShortcut(stored, catalog, [], [])
	assert.ok('preferences' in removed)
	assert.deepEqual(removed.preferences.group, group())
	assert.equal(
		matchesSearchShortcut(removed.preferences, {
			...removed.preferences,
			group: undefined,
		}),
		false,
	)
	assert.equal(
		matchesSearchShortcut(removed.preferences, {
			...removed.preferences,
			group: edited,
		}),
		false,
	)
	assert.deepEqual(
		restoreSearchShortcuts(
			JSON.stringify({
				version: 1,
				items: [
					{
						...JSON.parse(serializeSearchShortcuts([item])).items[0],
						preferences: {
							...JSON.parse(serializeSearchShortcuts([item])).items[0]
								.preferences,
							group: { ...group(), brands: [] },
						},
					},
				],
			}),
		),
		[],
	)
})

test('묶음에 선택한 브랜드만 검색하고 매장 브랜드를 보존해 합친다', async () => {
	const requested: string[] = []
	const selected = group().brands
	const result = await searchBrandPlaces(
		selected,
		async brand => {
			requested.push(brand.id)
			return [
				{
					id: `place-${brand.id}`,
					name: `${brand.name} 매장`,
					lat: 37.5665,
					lng: 126.978,
					address: '서울 시청',
					phone: '',
					distance: requested.length,
					source: 'kakao' as const,
				},
			]
		},
		new AbortController().signal,
	)
	assert.deepEqual(new Set(requested), new Set(selected.map(brand => brand.id)))
	assert.deepEqual(
		result.places.map(place => place.brand?.id),
		selected.map(brand => brand.id),
	)
	assert.equal(result.failedBrandCount, 0)
})
