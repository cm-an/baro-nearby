import {
	test,
	expect,
	origin,
	favoritesKey,
	locationsKey,
	holdWrites,
	stored,
	json,
} from './fixtures'
import type { BrowserContext, Page } from '@playwright/test'

type SavedSearch = { type: 'query'; query: string }
type SavedPlace = {
	type: 'place'
	place: {
		id: string
		name: string
		address: string
		roadAddress: string
		lotAddress: string
		categoryName: string
		lat: number
		lng: number
		phone: string
		source: 'kakao'
	}
	search: SavedSearch
	note?: string
	tags?: string[]
}
type FavoriteFile = { version: 4; items: (SavedSearch | SavedPlace)[] }
type Location = {
	id: string
	name: string
	address: string
	lat: number
	lng: number
}
type LocationFile = { version: 1; items: Location[] }
const home = {
	id: 'guest-home',
	name: '집',
	address: '처음 집 주소',
	lat: 37.52,
	lng: 127.02,
}
const savedPlace = (id: string, name: string): SavedPlace => ({
	type: 'place',
	place: {
		id,
		name,
		address: '서울 중구 세종대로 110',
		roadAddress: '',
		lotAddress: '',
		categoryName: '',
		lat: 37.5663,
		lng: 126.9779,
		phone: '',
		source: 'kakao',
	},
	search: { type: 'query', query: '회귀 가게' },
	note: `${name} 원본 메모`,
	tags: ['원본 태그'],
})
const searches = (items: FavoriteFile['items']) =>
	items.filter((v): v is SavedSearch => v.type === 'query').map(v => v.query)

async function seedNearby(
	context: BrowserContext,
	favorites: FavoriteFile['items'] = [],
	locations: Location[] = [],
) {
	await context.addInitScript(
		({ base, favoriteKey, locationKey, favorites, locations }) => {
			if (
				location.origin !== base ||
				localStorage.getItem('baro.browser-nearby-fixture.v1')
			)
				return
			localStorage.setItem(
				favoriteKey,
				JSON.stringify({ version: 4, items: favorites }),
			)
			localStorage.setItem(
				locationKey,
				JSON.stringify({ version: 1, items: locations }),
			)
			localStorage.setItem('baro.browser-nearby-fixture.v1', '1')
		},
		{
			base: origin,
			favoriteKey: favoritesKey,
			locationKey: locationsKey,
			favorites,
			locations,
		},
	)
}
async function nearby(page: Page) {
	await page.goto('/')
	await expect(
		page.getByRole('button', { name: '서울 시청 주변', exact: true }),
	).toBeEnabled()
	await expect(
		page.getByRole('button', { name: '즐겨찾는 검색어 추가', exact: true }),
	).toBeVisible()
}
async function queryForm(page: Page, query: string) {
	await page
		.getByRole('button', { name: '즐겨찾는 검색어 추가', exact: true })
		.click()
	await page
		.getByRole('searchbox', { name: '추가할 검색어', exact: true })
		.fill(query)
}
const saveQuery = (page: Page) =>
	page.getByRole('button', { name: '저장하고 검색', exact: true }).click()
async function locationForm(page: Page, current: string, name: string) {
	await page
		.getByRole('button', { name: `${current} 주변`, exact: true })
		.click()
	await page.getByRole('button', { name: '새 위치 저장', exact: true }).click()
	await page.getByRole('button', { name: /^현재 검색 위치 사용/ }).click()
	await page.getByRole('textbox', { name: '위치 이름', exact: true }).fill(name)
}
const saveLocation = (page: Page) =>
	page
		.getByRole('button', { name: '저장하고 이 위치에서 검색', exact: true })
		.click()
async function editLocation(page: Page, current: string, name: string) {
	await page
		.getByRole('button', { name: `${current} 주변`, exact: true })
		.click()
	await page
		.getByRole('button', { name: `${name} 위치 편집`, exact: true })
		.click()
}
async function notesForm(page: Page, name: string) {
	await page.getByRole('tab', { name: '개별 매장', exact: true }).click()
	await page.getByRole('button', { name: '관리', exact: true }).click()
	await page
		.getByRole('button', { name: `${name} 메모·태그 수정`, exact: true })
		.click()
}
async function watchStorage(page: Page, key: string) {
	await page.evaluate(key => {
		document.documentElement.dataset.e2eNearbyStorageEvents = '0'
		window.addEventListener('storage', event => {
			if (event.key === key)
				document.documentElement.dataset.e2eNearbyStorageEvents = String(
					Number(document.documentElement.dataset.e2eNearbyStorageEvents) + 1,
				)
		})
	}, key)
}
async function storageEvents(page: Page, count: number) {
	await expect
		.poll(async () =>
			Number(
				await page
					.locator('html')
					.getAttribute('data-e2e-nearby-storage-events'),
			),
		)
		.toBeGreaterThanOrEqual(count)
}

test('두 탭에서 검색어를 동시에 저장해도 모두 보존하고 각 화면에 반영한다', async ({
	context,
	page,
}) => {
	await seedNearby(context)
	const other = await context.newPage()
	await Promise.all([nearby(page), nearby(other)])
	await Promise.all([
		queryForm(page, '서촌 회귀 검색 A'),
		queryForm(other, '서촌 회귀 검색 B'),
	])
	await Promise.all([
		watchStorage(page, favoritesKey),
		watchStorage(other, favoritesKey),
	])
	const gate = await holdWrites(page, favoritesKey)
	try {
		await Promise.all([saveQuery(page), saveQuery(other)])
		await gate.pending(2)
	} finally {
		await gate.release()
	}
	await expect
		.poll(async () =>
			searches((await stored<FavoriteFile>(page, favoritesKey)).items).sort(),
		)
		.toEqual(['서촌 회귀 검색 A', '서촌 회귀 검색 B'])
	for (const p of [page, other]) {
		await storageEvents(p, 1)
		for (const name of ['서촌 회귀 검색 A', '서촌 회귀 검색 B'])
			await expect(
				p.getByRole('button', { name: `주변 ${name} 검색`, exact: true }),
			).toBeVisible()
	}
	await page.reload()
	await expect(
		page.getByRole('button', {
			name: '주변 서촌 회귀 검색 B 검색',
			exact: true,
		}),
	).toBeVisible()
	await other.close()
})

test('두 탭에서 집·회사를 동시에 저장해도 모두 보존하고 위치 목록에 반영한다', async ({
	context,
	page,
}) => {
	await seedNearby(context)
	const other = await context.newPage()
	await Promise.all([nearby(page), nearby(other)])
	await Promise.all([
		locationForm(page, '서울 시청', '집'),
		locationForm(other, '서울 시청', '회사'),
	])
	await Promise.all([
		watchStorage(page, locationsKey),
		watchStorage(other, locationsKey),
	])
	const gate = await holdWrites(page, locationsKey)
	try {
		await Promise.all([saveLocation(page), saveLocation(other)])
		await gate.pending(2)
	} finally {
		await gate.release()
	}
	await expect
		.poll(async () =>
			(await stored<LocationFile>(page, locationsKey)).items
				.map(v => v.name)
				.sort(),
		)
		.toEqual(['집', '회사'])
	for (const [p, current] of [
		[page, '집'],
		[other, '회사'],
	] as const) {
		await storageEvents(p, 1)
		await p
			.getByRole('button', { name: `${current} 주변`, exact: true })
			.click()
		for (const name of ['집', '회사'])
			await expect(
				p.getByRole('button', { name: `${name} 위치에서 검색`, exact: true }),
			).toBeVisible()
	}
	await other.close()
})

test('위치 편집은 다른 탭의 이름 변경을 보존하고 삭제된 위치를 되살리지 않는다', async ({
	context,
	page,
}) => {
	await seedNearby(context, [], [home])
	const other = await context.newPage()
	await Promise.all([nearby(page), nearby(other)])
	await Promise.all([
		editLocation(page, '서울 시청', '집'),
		editLocation(other, '서울 시청', '집'),
	])
	await watchStorage(other, locationsKey)
	await page
		.getByRole('textbox', { name: '위치 이름', exact: true })
		.fill('수정한 집')
	await other.getByRole('button', { name: /^현재 검색 위치 사용/ }).click()
	await saveLocation(page)
	await storageEvents(other, 1)
	await saveLocation(other)
	await expect
		.poll(async () => (await stored<LocationFile>(page, locationsKey)).items[0])
		.toMatchObject({ id: home.id, name: '수정한 집', address: '서울 시청' })
	await Promise.all([
		editLocation(page, '수정한 집', '수정한 집'),
		editLocation(other, '수정한 집', '수정한 집'),
	])
	await other
		.getByRole('textbox', { name: '위치 이름', exact: true })
		.fill('삭제 뒤 남은 위치 입력')
	await page.getByRole('button', { name: '이 위치 삭제', exact: true }).click()
	await page.getByRole('button', { name: '삭제하기', exact: true }).click()
	await storageEvents(other, 2)
	await expect
		.poll(async () => (await stored<LocationFile>(other, locationsKey)).items)
		.toEqual([])
	// The map marker is driven by the React locations store, so its removal is
	// stronger evidence than observing only localStorage or the raw event.
	await expect(
		other.locator('[aria-label="수정한 집 저장 위치 이름 보기"]'),
	).toHaveCount(0)
	await saveLocation(other)
	await expect(other.getByRole('dialog').getByRole('alert')).toContainText(
		'다른 탭에서 삭제',
	)
	await expect(
		other.getByRole('textbox', { name: '위치 이름', exact: true }),
	).toHaveValue('삭제 뒤 남은 위치 입력')
	expect((await stored<LocationFile>(page, locationsKey)).items).toEqual([])
	await other.close()
})

test('매장 메모·태그의 다른 필드 변경을 합치고 다른 탭에서 해제한 매장 편집을 거절한다', async ({
	context,
	page,
}) => {
	await seedNearby(context, [
		savedPlace('910001', '회귀 매장 A'),
		savedPlace('910002', '회귀 매장 B'),
	])
	const other = await context.newPage()
	await Promise.all([nearby(page), nearby(other)])
	await Promise.all([
		notesForm(page, '회귀 매장 A'),
		notesForm(other, '회귀 매장 A'),
	])
	await watchStorage(other, favoritesKey)
	await page.getByLabel('메모', { exact: true }).fill('A 탭에서 바꾼 메모')
	await other
		.getByPlaceholder('태그 입력 후 추가', { exact: true })
		.fill('B 탭 태그')
	await page
		.getByRole('button', { name: '메모·태그 저장', exact: true })
		.click()
	await storageEvents(other, 1)
	await other
		.getByRole('button', { name: '메모·태그 저장', exact: true })
		.click()
	await expect
		.poll(async () =>
			(await stored<FavoriteFile>(page, favoritesKey)).items.find(
				(v): v is SavedPlace => v.type === 'place' && v.place.id === '910001',
			),
		)
		.toMatchObject({
			note: 'A 탭에서 바꾼 메모',
			tags: ['원본 태그', 'B 탭 태그'],
		})
	await other
		.getByRole('button', { name: '회귀 매장 A 메모·태그 수정', exact: true })
		.click()
	await other.getByLabel('메모', { exact: true }).fill('삭제 뒤 남은 매장 입력')
	await page.getByRole('button', { name: '순서 편집', exact: true }).click()
	await page
		.getByRole('button', { name: '회귀 매장 A 즐겨찾기 해제', exact: true })
		.click()
	await storageEvents(other, 2)
	await expect(
		other.locator('[aria-label="저장한 매장 회귀 매장 A 열기"].favorite'),
	).toHaveCount(0)
	await other
		.getByRole('button', { name: '메모·태그 저장', exact: true })
		.click()
	await expect(other.getByRole('dialog').getByRole('alert')).toContainText(
		'다른 탭에서 삭제',
	)
	await expect(other.getByLabel('메모', { exact: true })).toHaveValue(
		'삭제 뒤 남은 매장 입력',
	)
	expect(
		(await stored<FavoriteFile>(page, favoritesKey)).items
			.filter(v => v.type === 'place')
			.map(v => v.place.id),
	).toEqual(['910002'])
	await other.close()
})

test('늦게 도착한 카탈로그 갱신이 다른 탭에서 추가한 즐겨찾기를 지우지 않는다', async ({
	context,
	page,
}) => {
	await seedNearby(context, [{ type: 'query', query: '처음 검색' }])
	const other = await context.newPage()
	const catalog = {
		version: 1,
		categories: [
			{ id: 'all', name: '전체' },
			{ id: 'life', name: '생활·쇼핑' },
		],
		brands: [
			{
				id: 'daiso',
				name: '다이소',
				query: '다이소',
				mark: '다',
				color: '#E32B36',
				bg: '#FFF0F1',
				category: 'life',
			},
		],
	}
	let release!: () => void
	const held = new Promise<void>(resolve => {
		release = resolve
	})
	let requests = 0,
		waiting = false,
		completed = false
	await other.route('**/catalog/brands.json', async route => {
		if (++requests === 1) return json(route, catalog)
		waiting = true
		await held
		try {
			await json(route, {
				...catalog,
				brands: [{ ...catalog.brands[0], name: '다이소 새 목록' }],
			})
		} finally {
			completed = true
		}
	})
	try {
		await Promise.all([nearby(page), nearby(other)])
		await expect.poll(() => waiting).toBe(true)
		await watchStorage(other, favoritesKey)
		await queryForm(page, '나중에 추가한 검색')
		await saveQuery(page)
		await storageEvents(other, 1)
		await expect(
			other.getByRole('button', {
				name: '주변 나중에 추가한 검색 검색',
				exact: true,
			}),
		).toBeVisible()
		release()
		await expect.poll(() => completed).toBe(true)
		await queryForm(other, '다이소')
		await expect(
			other.getByRole('button', {
				name: '주변 다이소 새 목록 검색',
				exact: true,
			}),
		).toBeVisible()
		expect(
			searches((await stored<FavoriteFile>(page, favoritesKey)).items),
		).toEqual(['처음 검색', '나중에 추가한 검색'])
	} finally {
		release()
		await other.close()
	}
})

test('즐겨찾기 Quota 실패는 원본을 보존하고 다음 명시 저장에서만 재시도한다', async ({
	context,
	page,
}) => {
	await seedNearby(context)
	await context.addInitScript(key => {
		let fail = false
		window.addEventListener('baro-e2e-deny-favorite-writes', () => {
			fail = true
		})
		window.addEventListener('baro-e2e-allow-favorite-writes', () => {
			fail = false
		})
		const write = Storage.prototype.setItem
		Storage.prototype.setItem = function (name, value) {
			if (name === key && fail)
				throw new DOMException('Browser fixture quota', 'QuotaExceededError')
			return write.call(this, name, value)
		}
	}, favoritesKey)
	await nearby(page)
	await page.evaluate(() =>
		window.dispatchEvent(new Event('baro-e2e-deny-favorite-writes')),
	)
	await queryForm(page, '임시 검색')
	await saveQuery(page)
	const warning = page
		.getByRole('status')
		.filter({ hasText: '이번 방문에서만' })
	await expect(warning).toBeVisible()
	await expect(warning).not.toContainText('저장했어요')
	expect((await stored<FavoriteFile>(page, favoritesKey)).items).toEqual([])
	await expect(
		page.getByRole('button', { name: '주변 임시 검색 검색', exact: true }),
	).toBeVisible()
	await page.evaluate(() =>
		window.dispatchEvent(new Event('baro-e2e-allow-favorite-writes')),
	)
	await queryForm(page, '정상 검색')
	await saveQuery(page)
	await expect(
		page.getByRole('status').filter({ hasText: '정상 검색 검색을 저장했어요' }),
	).toBeVisible()
	expect(
		searches((await stored<FavoriteFile>(page, favoritesKey)).items),
	).toEqual(['임시 검색', '정상 검색'])
})
