import { test, expect, apiPrefix, seedAccount, json, stored } from './fixtures'
import type { BrowserContext, Page } from '@playwright/test'

const home = {
	id: 'account-home',
	name: '집',
	address: '처음 집 주소',
	lat: 37.52,
	lng: 127.02,
}
const savedPlace = {
	type: 'place',
	place: {
		id: '920001',
		name: '계정 회귀 매장',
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
	note: '원본 메모',
	tags: ['원본 태그'],
}
async function account(context: BrowserContext) {
	const owner = await seedAccount(context)
	const state = {
		profile: {
			version: 1,
			revision: 0,
			favorites: [structuredClone(savedPlace)],
			locations: [structuredClone(home)],
			imports: [] as string[],
		},
	}
	const writes: Record<string, unknown>[] = []
	const reads = new Map<Page, number>()
	let beforePut: (() => void) | null = null
	await context.route(apiPrefix + '/**', async route => {
		const request = route.request(),
			path = new URL(request.url()).pathname.replace(
				'/functions/v1/travel-api',
				'',
			)
		if (request.method() === 'OPTIONS') return json(route, {})
		if (path === '/travel-groups' && request.method() === 'GET')
			return json(route, { data: { groups: [], revision: 0 } })
		if (path !== '/nearby-profile')
			throw new Error('Unexpected nearby fixture path: ' + path)
		if (request.method() === 'PUT') {
			const body = request.postDataJSON()
			writes.push(body)
			beforePut?.()
			beforePut = null
			if (body.expectedRevision !== state.profile.revision)
				return json(
					route,
					{
						error: {
							code: 'REVISION_CONFLICT',
							message: '다른 기기에서 변경했어요.',
						},
					},
					409,
				)
			state.profile = {
				version: body.version,
				revision: state.profile.revision + 1,
				favorites: body.favorites,
				locations: body.locations,
				imports: body.imports,
			}
		} else
			reads.set(
				request.frame().page(),
				(reads.get(request.frame().page()) || 0) + 1,
			)
		return json(route, { data: state.profile })
	})
	return {
		owner,
		state,
		writes,
		conflict: (fn: () => void) => {
			beforePut = fn
		},
		async refresh(page: Page) {
			const prior = reads.get(page) || 0
			await expect
				.poll(async () => {
					await page.evaluate(() => window.dispatchEvent(new Event('focus')))
					return reads.get(page) || 0
				})
				.toBeGreaterThan(prior)
		},
	}
}
async function nearby(page: Page) {
	await page.goto('/')
	await expect(
		page.getByRole('button', { name: '서울 시청 주변', exact: true }),
	).toBeEnabled()
	await expect(
		page.getByRole('tab', { name: '개별 매장', exact: true }),
	).toBeVisible()
}
async function notesForm(page: Page) {
	await page.getByRole('tab', { name: '개별 매장', exact: true }).click()
	await page.getByRole('button', { name: '관리', exact: true }).click()
	await page
		.getByRole('button', { name: '계정 회귀 매장 메모·태그 수정', exact: true })
		.click()
}
const saveNotes = (page: Page) =>
	page.getByRole('button', { name: '메모·태그 저장', exact: true }).click()
async function editLocation(page: Page) {
	await page
		.getByRole('button', { name: '서울 시청 주변', exact: true })
		.click()
	await page.getByRole('button', { name: '집 위치 편집', exact: true }).click()
}
const saveLocation = (page: Page) =>
	page
		.getByRole('button', { name: '저장하고 이 위치에서 검색', exact: true })
		.click()

test('계정 두 탭의 매장 폼은 메모·태그의 독립 변경을 보존한다', async ({
	context,
	page,
}) => {
	const f = await account(context),
		other = await context.newPage()
	await Promise.all([nearby(page), nearby(other)])
	await Promise.all([notesForm(page), notesForm(other)])
	await page.getByLabel('메모', { exact: true }).fill('A 기기 수정 메모')
	await other
		.getByPlaceholder('태그 입력 후 추가', { exact: true })
		.fill('B 기기 태그')
	await saveNotes(page)
	await expect
		.poll(() => f.state.profile.favorites[0].note)
		.toBe('A 기기 수정 메모')
	await saveNotes(other)
	await expect
		.poll(() => f.state.profile.favorites[0])
		.toMatchObject({
			note: 'A 기기 수정 메모',
			tags: ['원본 태그', 'B 기기 태그'],
		})
	expect(f.writes).toHaveLength(2)
	await other.close()
})

test('계정 위치 폼은 독립 변경을 합치고 저장한 최신 좌표로 검색한다', async ({
	context,
	page,
}) => {
	const f = await account(context),
		other = await context.newPage()
	await Promise.all([nearby(page), nearby(other)])
	await Promise.all([editLocation(page), editLocation(other)])
	await page.getByRole('button', { name: /^현재 검색 위치 사용/ }).click()
	await other
		.getByRole('textbox', { name: '위치 이름', exact: true })
		.fill('우리집')
	await saveLocation(page)
	await expect
		.poll(() => f.state.profile.locations[0].address)
		.toBe('서울 시청')
	const moved = structuredClone(f.state.profile.locations[0])
	await saveLocation(other)
	await expect
		.poll(() => f.state.profile.locations[0])
		.toEqual({ ...moved, name: '우리집' })
	await expect(
		other.getByRole('dialog', { name: '검색 지역 바꾸기', exact: true }),
	).toBeHidden()
	await expect(
		other.getByRole('button', { name: '우리집 주변', exact: true }),
	).toBeVisible()
	await expect
		.poll(
			async () =>
				(await stored<{ origin: unknown }>(other, 'baro.search.v1'))?.origin,
		)
		.toMatchObject({
			name: '우리집',
			center: { lat: moved.lat, lng: moved.lng },
			savedLocationId: home.id,
			savedLocationScope: f.owner,
		})
	expect(moved.lat).not.toBe(home.lat)
	expect(f.writes).toHaveLength(2)
	await other.reload()
	await expect(
		other.getByRole('button', { name: '우리집 주변', exact: true }),
	).toBeVisible()
	await other.close()
})

test('계정 매장 폼의 같은 메모 충돌은 PUT 없이 입력을 유지하고 반복 저장도 덮지 않는다', async ({
	context,
	page,
}) => {
	const f = await account(context),
		other = await context.newPage()
	await Promise.all([nearby(page), nearby(other)])
	await Promise.all([notesForm(page), notesForm(other)])
	await page.getByLabel('메모', { exact: true }).fill('먼저 저장한 메모')
	await other.getByLabel('메모', { exact: true }).fill('보존할 충돌 입력')
	await saveNotes(page)
	await expect
		.poll(() => f.state.profile.favorites[0].note)
		.toBe('먼저 저장한 메모')
	await saveNotes(other)
	await expect(other.getByRole('dialog').getByRole('alert')).toContainText(
		/다른 기기|충돌/,
	)
	await expect(other.getByLabel('메모', { exact: true })).toHaveValue(
		'보존할 충돌 입력',
	)
	expect(f.writes).toHaveLength(1)
	await f.refresh(other)
	await expect(
		other.getByRole('button', { name: '메모·태그 저장', exact: true }),
	).toBeEnabled()
	await saveNotes(other)
	await expect(other.getByRole('dialog').getByRole('alert')).toContainText(
		/다른 기기|충돌/,
	)
	expect(f.writes).toHaveLength(1)
	expect(f.state.profile.favorites[0].note).toBe('먼저 저장한 메모')
	await other.close()
})

test('계정 위치가 원격 삭제되고 focus 재조회되어도 열린 폼은 위치를 재생성하지 않는다', async ({
	context,
	page,
}) => {
	const f = await account(context),
		other = await context.newPage()
	await Promise.all([nearby(page), nearby(other)])
	await Promise.all([editLocation(page), editLocation(other)])
	await other
		.getByRole('textbox', { name: '위치 이름', exact: true })
		.fill('삭제 뒤 남은 위치 입력')
	await page.getByRole('button', { name: '이 위치 삭제', exact: true }).click()
	await page.getByRole('button', { name: '삭제하기', exact: true }).click()
	await expect.poll(() => f.state.profile.locations).toEqual([])
	await f.refresh(other)
	await expect(
		other.locator('[aria-label="집 저장 위치 이름 보기"]'),
	).toHaveCount(0)
	await expect(
		other.getByRole('button', {
			name: '저장하고 이 위치에서 검색',
			exact: true,
		}),
	).toBeEnabled()
	const writes = f.writes.length
	await saveLocation(other)
	await expect(other.getByRole('dialog').getByRole('alert')).toContainText(
		'삭제',
	)
	await expect(
		other.getByRole('textbox', { name: '위치 이름', exact: true }),
	).toHaveValue('삭제 뒤 남은 위치 입력')
	expect(f.writes).toHaveLength(writes)
	expect(f.state.profile.locations).toEqual([])
	await other.close()
})

test('계정 매장이 원격 해제되고 focus 재조회되어도 열린 메모 폼과 태그 입력을 보존한다', async ({
	context,
	page,
}) => {
	const f = await account(context),
		other = await context.newPage()
	await Promise.all([nearby(page), nearby(other)])
	await Promise.all([notesForm(page), notesForm(other)])
	await other.getByLabel('메모', { exact: true }).fill('삭제 뒤 남은 매장 입력')
	await other
		.getByPlaceholder('태그 입력 후 추가', { exact: true })
		.fill('남은 태그')
	await page
		.getByRole('button', { name: '저장한 매장 목록', exact: true })
		.click()
	await page.getByRole('button', { name: '순서 편집', exact: true }).click()
	await page
		.getByRole('button', { name: '계정 회귀 매장 즐겨찾기 해제', exact: true })
		.click()
	await expect.poll(() => f.state.profile.favorites).toEqual([])
	await f.refresh(other)
	await expect(
		other.locator('[aria-label="저장한 매장 계정 회귀 매장 열기"].favorite'),
	).toHaveCount(0)
	await expect(
		other.getByRole('button', { name: '메모·태그 저장', exact: true }),
	).toBeEnabled()
	const writes = f.writes.length
	await saveNotes(other)
	await expect(other.getByRole('dialog').getByRole('alert')).toContainText(
		/삭제|해제/,
	)
	await expect(other.getByLabel('메모', { exact: true })).toHaveValue(
		'삭제 뒤 남은 매장 입력',
	)
	await expect(
		other.getByPlaceholder('태그 입력 후 추가', { exact: true }),
	).toHaveValue('남은 태그')
	expect(f.writes).toHaveLength(writes)
	expect(f.state.profile.favorites).toEqual([])
	await other.close()
})

test('계정 revision 충돌 재시도는 폼 원본을 유지해 원격 태그와 입력 메모를 합친다', async ({
	context,
	page,
}) => {
	const f = await account(context)
	await nearby(page)
	await notesForm(page)
	await page.getByLabel('메모', { exact: true }).fill('충돌 중 저장할 메모')
	f.conflict(() => {
		f.state.profile.revision++
		f.state.profile.favorites[0].tags = ['원격 태그']
	})
	await saveNotes(page)
	await expect
		.poll(() => f.state.profile.favorites[0])
		.toMatchObject({ note: '충돌 중 저장할 메모', tags: ['원격 태그'] })
	expect(f.writes).toHaveLength(2)
	expect(f.writes.map(v => v.expectedRevision)).toEqual([0, 1])
})

test('계정 위치의 중복 이름 오류는 입력을 보존하고 같은 폼에서 수정·재시도할 수 있다', async ({
	context,
	page,
}) => {
	const f = await account(context)
	f.state.profile.locations.push({
		...home,
		id: 'account-office',
		name: '회사',
	})
	await nearby(page)
	await editLocation(page)
	await page
		.getByRole('textbox', { name: '위치 이름', exact: true })
		.fill('회사')
	await saveLocation(page)
	await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
		'같은 이름',
	)
	await expect(
		page.getByRole('textbox', { name: '위치 이름', exact: true }),
	).toHaveValue('회사')
	await expect(
		page.getByRole('button', {
			name: '저장하고 이 위치에서 검색',
			exact: true,
		}),
	).toBeEnabled()
	expect(f.writes).toHaveLength(0)
	await page
		.getByRole('textbox', { name: '위치 이름', exact: true })
		.fill('부모님 댁')
	await saveLocation(page)
	await expect(
		page.getByRole('dialog', { name: '검색 지역 바꾸기', exact: true }),
	).toBeHidden()
	await expect.poll(() => f.state.profile.locations[0].name).toBe('부모님 댁')
	expect(f.writes).toHaveLength(1)
})
