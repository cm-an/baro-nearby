import {
	test,
	expect,
	apiPrefix,
	seed,
	seedAccount,
	travel,
	editPlace,
	stored,
	json,
} from './fixtures'
import type { BrowserContext, Page } from '@playwright/test'
import type { TravelPlace } from '../../src/features/nearby/model/travelPlaces'

// All account traffic is handled here; the suite's network guard rejects real APIs.
async function account(context: BrowserContext) {
	await seed(context, [])
	const owner = await seedAccount(context)
	const state: { place: TravelPlace | null } = {
		place: {
			id: 'account-edit-place',
			name: '계정 회귀 장소',
			address: '서울 중구 세종대로 110',
			lat: 37.5663,
			lng: 126.9779,
			note: '원본 장소 메모',
			visits: [
				{
					id: 'account-edit-visit',
					date: '2026-12-01',
					note: '원본 방문 메모',
					inTimeline: true,
				},
			],
		},
	}
	const writes: { path: string; method: string; body: unknown }[] = []
	const unexpected: string[] = []
	await context.route(apiPrefix + '/**', async route => {
		const req = route.request()
		const url = new URL(req.url())
		const path = url.pathname.replace('/functions/v1/travel-api', '')
		const method = req.method()
		if (method === 'OPTIONS') return json(route, {})
		if (path === '/nearby-profile' && method === 'GET')
			return json(route, {
				data: {
					version: 1,
					revision: 0,
					favorites: [],
					locations: [],
					imports: [],
				},
			})
		if (path === '/travel-snapshot' && method === 'GET')
			return json(route, {
				data: { places: state.place ? [state.place] : [], regions: [] },
				pagination: { total: state.place ? 1 : 0, offset: 0, limit: 50 },
			})
		if (method !== 'GET')
			writes.push({ path, method, body: req.postDataJSON() })
		const notFound = () =>
			json(
				route,
				{ error: { code: 'NOT_FOUND', message: '다른 기기에서 삭제된 기록' } },
				404,
			)
		if (path === '/places/account-edit-place') {
			if (!state.place) return notFound()
			if (method === 'PATCH')
				state.place = { ...state.place, ...req.postDataJSON() }
			if (method === 'GET' || method === 'PATCH')
				return json(route, { data: { ...state.place, visits: undefined } })
		}
		if (path === '/places/account-edit-place/visits/account-edit-visit') {
			const current = state.place?.visits?.find(
				v => v.id === 'account-edit-visit',
			)
			if (!current) return notFound()
			if (method === 'PATCH') {
				const next = { ...current, ...req.postDataJSON() }
				state.place!.visits = [next]
				return json(route, { data: next })
			}
			if (method === 'GET') return json(route, { data: current })
		}
		unexpected.push(method + ' ' + path)
		return json(route, { error: { code: 'UNEXPECTED_TEST_ROUTE' } }, 500)
	})
	return { state, writes, unexpected, owner }
}

async function ready(page: Page, owner: string) {
	await travel(page)
	await expect
		.poll(
			async () =>
				(
					await stored<{ items: unknown[] } | null>(
						page,
						`baro.travel-account.v1.${owner}`,
					)
				)?.items.length,
		)
		.toBe(1)
}
async function visitForm(page: Page, name: string) {
	await page
		.getByRole('button', { name: '여행 장소 기록 열기', exact: true })
		.click()
	await page
		.getByRole('button', { name: `${name} 여행 장소 상세 보기`, exact: true })
		.click()
	await page
		.getByRole('button', { name: '2026-12-01 방문 기록 수정', exact: true })
		.click()
	await expect(
		page.getByLabel('이번 방문 메모 (선택)', { exact: true }),
	).toBeVisible()
}
const savePlace = (page: Page) =>
	page
		.getByRole('button', { name: '저장하고 지도에서 보기', exact: true })
		.click()
const saveVisit = (page: Page) =>
	page.getByRole('button', { name: '방문 기록 수정', exact: true }).click()

test('계정의 두 탭에서 열린 장소·방문 폼은 각자 바꾼 필드만 저장한다', async ({
	context,
	page,
}) => {
	const f = await account(context)
	const other = await context.newPage()
	await Promise.all([ready(page, f.owner), ready(other, f.owner)])
	await Promise.all([
		editPlace(page, '계정 회귀 장소'),
		editPlace(other, '계정 회귀 장소'),
	])
	await page
		.getByLabel('내 메모 (선택)', { exact: true })
		.fill('A가 저장한 새 장소 메모')
	await other
		.getByLabel('장소 이름', { exact: false })
		.fill('B가 저장한 장소 이름')
	await savePlace(page)
	await expect.poll(() => f.state.place?.note).toBe('A가 저장한 새 장소 메모')
	await savePlace(other)
	await expect.poll(() => f.state.place?.name).toBe('B가 저장한 장소 이름')
	expect(f.state.place?.note).toBe('A가 저장한 새 장소 메모')
	expect(f.writes).toEqual([
		{
			path: '/places/account-edit-place',
			method: 'PATCH',
			body: { note: 'A가 저장한 새 장소 메모' },
		},
		{
			path: '/places/account-edit-place',
			method: 'PATCH',
			body: { name: 'B가 저장한 장소 이름' },
		},
	])
	await Promise.all([
		visitForm(page, '계정 회귀 장소'),
		visitForm(other, 'B가 저장한 장소 이름'),
	])
	await page
		.getByLabel('이번 방문 메모 (선택)', { exact: true })
		.fill('A가 저장한 새 방문 메모')
	await other.getByLabel('방문 날짜', { exact: true }).fill('2026-12-02')
	await other
		.getByRole('checkbox', { name: '타임라인에 추가', exact: true })
		.uncheck()
	await saveVisit(page)
	await expect
		.poll(() => f.state.place?.visits?.[0].note)
		.toBe('A가 저장한 새 방문 메모')
	await saveVisit(other)
	await expect.poll(() => f.state.place?.visits?.[0].date).toBe('2026-12-02')
	expect(f.state.place?.visits?.[0]).toMatchObject({
		note: 'A가 저장한 새 방문 메모',
		inTimeline: false,
	})
	expect(f.writes.slice(2)).toEqual([
		{
			path: '/places/account-edit-place/visits/account-edit-visit',
			method: 'PATCH',
			body: { note: 'A가 저장한 새 방문 메모' },
		},
		{
			path: '/places/account-edit-place/visits/account-edit-visit',
			method: 'PATCH',
			body: { date: '2026-12-02', inTimeline: false },
		},
	])
	expect(f.unexpected).toEqual([])
	expect(await stored(page, 'baro.travel-places.v1')).toEqual({
		version: 1,
		items: [],
	})
	await other.close()
})

test('계정에서 삭제된 장소의 열린 폼은 입력을 유지하고 새 장소로 다시 만들지 않는다', async ({
	context,
	page,
}) => {
	const f = await account(context)
	await ready(page, f.owner)
	await editPlace(page, '계정 회귀 장소')
	await page
		.getByLabel('내 메모 (선택)', { exact: true })
		.fill('삭제 후 남아야 하는 장소 입력')
	f.state.place = null
	await savePlace(page)
	await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
		'삭제',
	)
	await expect(page.getByLabel('내 메모 (선택)', { exact: true })).toHaveValue(
		'삭제 후 남아야 하는 장소 입력',
	)
	expect(f.state.place).toBeNull()
	expect(f.writes).toEqual([
		{
			path: '/places/account-edit-place',
			method: 'PATCH',
			body: { note: '삭제 후 남아야 하는 장소 입력' },
		},
	])
	expect(f.unexpected).toEqual([])
})

test('계정에서 삭제된 방문의 열린 폼은 입력을 유지하고 새 방문으로 다시 만들지 않는다', async ({
	context,
	page,
}) => {
	const f = await account(context)
	await ready(page, f.owner)
	await visitForm(page, '계정 회귀 장소')
	await page
		.getByLabel('이번 방문 메모 (선택)', { exact: true })
		.fill('삭제 후 남아야 하는 방문 입력')
	f.state.place!.visits = []
	await saveVisit(page)
	await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
		'삭제',
	)
	await expect(
		page.getByLabel('이번 방문 메모 (선택)', { exact: true }),
	).toHaveValue('삭제 후 남아야 하는 방문 입력')
	expect(f.state.place?.visits).toEqual([])
	expect(f.writes).toEqual([
		{
			path: '/places/account-edit-place/visits/account-edit-visit',
			method: 'PATCH',
			body: { note: '삭제 후 남아야 하는 방문 입력' },
		},
	])
	expect(f.unexpected).toEqual([])
})
