import type { Locator, Page } from '@playwright/test'
import {
	apiPrefix,
	authOrigin,
	expect,
	favoritesKey,
	json,
	origin,
	seedAccount,
	stored,
	test,
} from './fixtures'
import type { BrandCatalog } from '../../src/features/nearby/model/brandCatalog'
import { REGIONS } from '../../src/features/nearby/model/catalog'
import { buildOverpassQuery } from '../../src/features/nearby/model/search'

const coffee = {
	id: 'ftc-20261217001',
	name: '별모래커피',
	industry: '외식',
	subindustry: '커피',
}
const savedCoffee = {
	type: 'brand',
	id: coffee.id,
	snapshot: expect.objectContaining({
		id: coffee.id,
		name: coffee.name,
		query: coffee.name,
	}),
}
type Search = { p_query: string; p_limit: number; p_offset: number }
const button = (scope: Page | Locator, name: string) =>
	scope.getByRole('button', { name, exact: true })
const search = (page: Page) =>
	page.getByRole('searchbox', { name: '주변에서 찾을 브랜드나 장소' })
const favorites = (page: Page) => page.getByRole('tabpanel')

async function mockBrands(page: Page, rows = [coffee], status = 200) {
	const calls: Search[] = []
	await page.route(
		authOrigin + '/rest/v1/rpc/search_franchise_brands*',
		route => {
			const request = route.request()
			if (request.method() === 'OPTIONS') return json(route, {})
			expect(request.method()).toBe('POST')
			expect(request.headers()).toHaveProperty('apikey')
			expect(request.headers()).not.toHaveProperty('authorization')
			expect(request.headers()).not.toHaveProperty('referer')
			const body: Search = request.postDataJSON()
			calls.push(body)
			if (status !== 200) return json(route, { message: 'Unavailable' }, status)
			return json(
				route,
				rows.slice(body.p_offset, body.p_offset + body.p_limit),
			)
		},
	)
	return calls
}

async function openMap(page: Page) {
	const queries: string[] = []
	await page.route(origin + '/__e2e/overpass**', route => {
		const query = new URL(route.request().url()).searchParams.get('data')!
		queries.push(query)
		const elements = query.includes(coffee.name)
			? [
					{
						type: 'node',
						id: 721,
						lat: 37.5663,
						lon: 126.9779,
						tags: { name: coffee.name + ' 시청점' },
					},
				]
			: []
		return json(route, { elements })
	})
	await page.goto('/?live=1')
	await expect(page.locator('.result-count')).toHaveText('0')
	expect(queries).toHaveLength(1)
	queries.length = 0
	return queries
}

test('추천 브랜드로 주변 매장을 검색하고 별표로 저장하면 재접속 때 목록 조회 없이 복원한다', async ({
	page,
}) => {
	const calls = await mockBrands(page)
	const queries = await openMap(page)
	const before = await stored<{ items: unknown[] }>(page, favoritesKey)
	await search(page).fill('별모래')
	const suggestion = button(page, '주변 별모래커피 검색')
	await expect(suggestion).toBeInViewport()
	expect(queries).toEqual([])
	await suggestion.click()
	await expect(page.locator('.result-count')).toHaveText('1')
	expect(queries).toHaveLength(1)
	const [query] = queries
	expect(query).toContain(coffee.name)
	await expect(
		page
			.getByRole('region', { name: '주변 매장 지도' })
			.getByTitle('별모래커피 시청점', { exact: true }),
	).toBeVisible()
	await button(page, '별모래커피 검색어 저장').click()
	const tile = button(favorites(page), '주변 별모래커피 검색')
	await expect(tile).toHaveAttribute('aria-pressed', 'true')
	expect(await stored(page, favoritesKey)).toEqual({
		version: 4,
		items: [...before.items, savedCoffee],
	})
	await page.reload()
	await expect(tile).toHaveAttribute('aria-pressed', 'true')
	await expect(button(page, '별모래커피 검색어 저장 해제')).toBeVisible()
	await expect(page.locator('.result-count')).toHaveText('1')
	expect(queries).toEqual([query, query])
	expect(calls).toEqual([{ p_query: '별모래', p_limit: 13, p_offset: 0 }])
})

test('동명 브랜드는 기존 로고와 저장 상태를 쓰고 카테고리는 기존 카탈로그의 매장만 검색한다', async ({
	page,
}) => {
	const calls = await mockBrands(page, [
		{ ...coffee, id: 'ftc-20261217002', name: '다이소' },
		{ ...coffee, name: '다이소담커피' },
	])
	const queries = await openMap(page)
	const catalog = await stored<BrandCatalog>(page, 'baro.catalog.v1')
	const cafes = catalog.brands.filter(item => item.category === 'coffee')
	const before = await stored(page, favoritesKey)
	await button(page, '즐겨찾는 검색어 추가').click()
	const dialog = page.getByRole('dialog')
	await dialog.getByRole('searchbox', { name: '추가할 검색어' }).fill('다이소')
	await expect(button(dialog, '주변 다이소담커피 검색')).toBeVisible()
	const original = button(dialog, '주변 다이소 검색')
	await expect(original).toHaveCount(1)
	await expect(original.locator('img')).toHaveJSProperty(
		'src',
		origin + '/brands/daiso.png',
	)
	await expect
		.poll(() =>
			original
				.locator('img')
				.evaluate((img: HTMLImageElement) => img.naturalWidth),
		)
		.toBeGreaterThan(0)
	await expect(button(dialog, '다이소 즐겨찾기 해제')).toHaveAttribute(
		'aria-pressed',
		'true',
	)
	await button(dialog, '카페').click()
	await expect(button(dialog, '주변 다이소담커피 검색')).toBeHidden()
	await dialog.getByRole('button', { name: /^카페 매장 한 번에 찾기/ }).click()
	await expect(page.locator('.result-name')).toHaveText('카페')
	await expect(page.locator('.result-count')).toHaveText('0')
	expect(queries.sort()).toEqual(
		cafes.map(item => buildOverpassQuery(item, REGIONS[0])).sort(),
	)
	expect(calls.map(call => call.p_query)).toEqual(['다이소'])
	expect(await stored(page, favoritesKey)).toEqual(before)
})

test('빈 입력과 지운 입력은 요청하지 않고 연속 입력 후 더 보기를 누를 때만 다음 페이지를 조회한다', async ({
	page,
}) => {
	const rows = Array.from({ length: 15 }, (_, i) => ({
		...coffee,
		id: `ftc-${20261217000 + i}`,
		name: `별모래${i + 1}`,
	}))
	const calls = await mockBrands(page, rows)
	await page.clock.install()
	await page.goto('/')
	const input = search(page)
	await input.fill('   ')
	await page.clock.fastForward(1000)
	await input.fill('서울 중구 세종대로 110')
	await page.clock.fastForward(1000)
	await input.fill('지우기')
	await input.clear()
	await page.clock.fastForward(1000)
	await input.fill('별모')
	await input.fill('별모래')
	await page.clock.fastForward(1000)
	const panel = page.getByRole('group', { name: '브랜드 제안' })
	const more = button(panel, '브랜드 더 보기')
	await expect(more).toBeVisible()
	const fieldBounds = (await page.getByRole('search').boundingBox())!
	const panelBounds = (await panel.boundingBox())!
	expect(panelBounds.y).toBeGreaterThanOrEqual(
		fieldBounds.y + fieldBounds.height,
	)
	expect(panelBounds.x).toBeCloseTo(fieldBounds.x, 0)
	expect(panelBounds.width).toBeCloseTo(fieldBounds.width, 0)
	expect(panelBounds.y + panelBounds.height).toBeLessThanOrEqual(
		page.viewportSize()!.height,
	)
	await expect(button(page, '주변 별모래13 검색')).toBeHidden()
	expect(calls).toEqual([{ p_query: '별모래', p_limit: 13, p_offset: 0 }])
	await more.click()
	await expect(button(page, '주변 별모래13 검색')).toBeVisible()
	await expect(button(page, '주변 별모래1 검색')).toBeVisible()
	await expect(more).toBeHidden()
	expect(calls.map(call => call.p_offset)).toEqual([0, 12])
})

test('추가 창에서 브랜드명을 정확히 입력하고 저장하면 브랜드 ID로 검색하고 복원한다', async ({
	page,
}) => {
	await mockBrands(page)
	await page.goto('/')
	await button(page, '즐겨찾는 검색어 추가').click()
	const dialog = page.getByRole('dialog')
	await dialog
		.getByRole('searchbox', { name: '추가할 검색어' })
		.fill(coffee.name)
	await expect(button(dialog, '주변 별모래커피 검색')).toBeVisible()
	await button(dialog, '저장하고 검색').click()
	await expect(button(page, '별모래커피 검색어 저장 해제')).toBeVisible()
	expect(await stored(page, favoritesKey)).toMatchObject({
		items: expect.arrayContaining([savedCoffee]),
	})
	await page.reload()
	const tile = button(favorites(page), '주변 별모래커피 검색')
	await expect(tile).toHaveAttribute('aria-pressed', 'true')
	await button(favorites(page), '주변 다이소 검색').click()
	await search(page).fill(coffee.name)
	await search(page).press('Enter')
	await expect(tile).toHaveAttribute('aria-pressed', 'true')
})

test('브랜드 조회가 실패해도 입력한 장소를 Enter로 바로 검색할 수 있다', async ({
	page,
}) => {
	const calls = await mockBrands(page, [], 503)
	const queries = await openMap(page)
	const input = search(page)
	await input.fill('무지개 공방')
	await expect(button(page, '다시 시도')).toBeVisible()
	await expect(input).toHaveValue('무지개 공방')
	await input.press('Enter')
	await expect(button(page, '무지개 공방 검색어 저장')).toBeVisible()
	await expect(page.locator('.result-count')).toHaveText('0')
	expect(queries).toHaveLength(1)
	expect(queries[0]).toContain('무지개 공방')
	expect(calls).toHaveLength(1)
})

test('계정의 동명 직접 검색어는 유지하고 새 브랜드만 계정에 저장하며 게스트 원본은 보존한다', async ({
	context,
	page,
}) => {
	await seedAccount(context)
	const guest = JSON.stringify({
		version: 4,
		items: [{ type: 'query', query: '기기 전용 검색' }],
	})
	await page.addInitScript(
		({ key, guest, base }) => {
			if (location.origin === base && localStorage.getItem(key) === null)
				localStorage.setItem(key, guest)
		},
		{ key: favoritesKey, guest, base: origin },
	)
	const prior = { type: 'query', query: '별모래빵집' }
	const profile = {
		version: 1,
		revision: 0,
		favorites: [prior],
		locations: [],
		imports: [],
	}
	await page.route(apiPrefix + '/nearby-profile', route => {
		const request = route.request()
		if (request.method() === 'OPTIONS') return json(route, {})
		if (request.method() === 'PUT') {
			const body = request.postDataJSON()
			expect(body.expectedRevision).toBe(profile.revision)
			profile.favorites = body.favorites
			profile.revision++
		}
		return json(route, { data: profile })
	})
	await mockBrands(page, [
		coffee,
		{ ...coffee, id: 'ftc-20261217002', name: prior.query },
	])
	await page.goto('/')
	await expect(button(favorites(page), '주변 별모래빵집 검색')).toBeVisible()
	await button(page, '즐겨찾는 검색어 추가').click()
	const dialog = page.getByRole('dialog')
	await dialog.getByRole('searchbox', { name: '추가할 검색어' }).fill('별모래')
	const save = button(dialog, '별모래커피 즐겨찾기 추가')
	await expect(save).toBeEnabled()
	await expect(button(dialog, '주변 별모래빵집 검색')).toHaveCount(1)
	await expect(button(dialog, '별모래빵집 즐겨찾기 해제')).toBeVisible()
	await save.click()
	await expect(button(dialog, '별모래커피 즐겨찾기 해제')).toBeVisible()
	expect(profile.favorites).toEqual([prior, savedCoffee])
	await page.reload()
	await expect(button(favorites(page), '주변 별모래커피 검색')).toBeVisible()
	await expect(button(favorites(page), '주변 기기 전용 검색 검색')).toHaveCount(
		0,
	)
	expect(
		await page.evaluate(key => localStorage.getItem(key), favoritesKey),
	).toBe(guest)
	expect(profile.revision).toBe(1)
})
