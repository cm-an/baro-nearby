import {
	test,
	expect,
	apiPrefix,
	seed,
	seedAccount,
	selectDistrict,
	recordKey,
	travel,
	editPlace,
	stored,
	json,
} from './fixtures'
import type { BrowserContext, Page } from '@playwright/test'
import type { TravelPlace } from '../../src/features/nearby/model/travelPlaces'

// All account traffic is handled here; the suite's network guard rejects real APIs.
async function account(context: BrowserContext, conditionalWrites = true) {
	await seed(context, [])
	const owner = await seedAccount(context)
	const state: {
		place: TravelPlace | null
		region?: {
			regionId: string
			visited: boolean
			visitedOn: string | null
			visitedDates?: string[]
			color: 'red' | null
		}
	} = {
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
	// Compare and apply before any asynchronous route fulfillment, mirroring the
	// backend's atomic write rather than a racy GET followed by an update.
	function rejected(
		current: Record<string, unknown>,
		body: Record<string, unknown>,
	) {
		if (!conditionalWrites)
			return {
				status: 400,
				code: 'INVALID_INPUT',
				message: '지원하지 않는 expected 필드',
			}
		const { expected, ...patch } = body as Record<string, unknown> & {
			expected?: Record<string, unknown>
		}
		if (!expected)
			return {
				status: 428,
				code: 'PRECONDITION_REQUIRED',
				message: '원본 비교가 필요해요.',
			}
		expect(Object.keys(expected).sort()).toEqual(Object.keys(patch).sort())
		const location = ['address', 'lat', 'lng']
		const hasLocation = location.some(key => key in patch)
		const locationMatches =
			!hasLocation ||
			location.every(key => current[key] === expected[key]) ||
			location.every(key => current[key] === patch[key])
		const dates =
			current.visitedDates ?? (current.visitedOn ? [current.visitedOn] : [])
		const visitMatches =
			!('visited' in patch) ||
			[expected, patch].some(
				row =>
					current.visited === row.visited &&
					('visitedDates' in row
						? JSON.stringify(dates) === JSON.stringify(row.visitedDates)
						: Array.isArray(dates) &&
							dates.length <= 1 &&
							current.visitedOn === row.visitedOn),
			)
		if (
			!locationMatches ||
			!visitMatches ||
			Object.keys(patch).some(
				key =>
					key !== 'visitedDates' &&
					current[key] !== expected[key] &&
					current[key] !== patch[key],
			)
		)
			return {
				status: 409,
				code: 'WRITE_CONFLICT',
				message: '다른 기기에서 같은 내용을 수정했어요.',
			}
		return null
	}
	await context.route(apiPrefix + '/**', async route => {
		const req = route.request()
		const url = new URL(req.url())
		const path = url.pathname.replace('/functions/v1/travel-api', '')
		const method = req.method()
		if (method === 'OPTIONS') return json(route, {})
		if (path === '/travel-groups' && method === 'GET')
			return json(route, { data: { groups: [], revision: 0 } })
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
				data: {
					places: state.place ? [state.place] : [],
					regions: state.region ? [state.region] : [],
				},
				pagination: { total: state.place ? 1 : 0, offset: 0, limit: 50 },
			})
		if (method !== 'GET')
			writes.push({ path, method, body: req.postDataJSON() })
		if (path === '/regions' && method === 'GET')
			return json(route, { data: state.region ? [state.region] : [] })
		if (
			state.region &&
			path === `/regions/${state.region.regionId}` &&
			method === 'PUT'
		) {
			const input = req.postDataJSON()
			const error = rejected(state.region, input)
			if (error) return json(route, { error }, error.status)
			const { expected: _, ...patch } = input
			if (patch.visitedDates)
				patch.visitedOn = patch.visitedDates.at(-1) ?? null
			else if ('visitedOn' in patch && state.region.visitedDates)
				patch.visitedDates = patch.visitedOn ? [patch.visitedOn] : []
			state.region = { ...state.region, ...patch }
			return json(route, { data: state.region })
		}
		const notFound = () =>
			json(
				route,
				{ error: { code: 'NOT_FOUND', message: '다른 기기에서 삭제된 기록' } },
				404,
			)
		if (path === '/places/account-edit-place') {
			if (!state.place) return notFound()
			if (method === 'PATCH') {
				const input = req.postDataJSON()
				const error = rejected(state.place, input)
				if (error) return json(route, { error }, error.status)
				const { expected: _, ...patch } = input
				state.place = { ...state.place, ...patch }
			}
			if (method === 'GET' || method === 'PATCH')
				return json(route, { data: { ...state.place, visits: undefined } })
		}
		if (path === '/places/account-edit-place/visits/account-edit-visit') {
			const current = state.place?.visits?.find(
				v => v.id === 'account-edit-visit',
			)
			if (!current) return notFound()
			if (method === 'PATCH') {
				const input = req.postDataJSON()
				const error = rejected(
					{ ...current, inTimeline: current.inTimeline !== false },
					input,
				)
				if (error) return json(route, { error }, error.status)
				const { expected: _, ...patch } = input
				const next = { ...current, ...patch }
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

async function districtEditor(
	context: BrowserContext,
	page: Page,
	dates: string | string[] | null,
) {
	const f = await account(context)
	const visitedOn = Array.isArray(dates) ? (dates.at(-1) ?? null) : dates
	f.state.region = {
		regionId: '32060',
		visited: true,
		visitedOn,
		...(Array.isArray(dates) ? { visitedDates: dates } : {}),
		color: 'red',
	}
	await ready(page, f.owner)
	await selectDistrict(page, '강원특별자치도', '속초시')
	const open = page.getByRole('button', {
		name: '속초시 방문 날짜 선택',
		exact: true,
	})
	await open.click()
	const dialog = page.getByRole('dialog', {
		name: '속초시 방문 날짜',
		exact: true,
	})
	const input = dialog.getByLabel('방문 날짜', { exact: true })
	await expect(input).toHaveValue(visitedOn ?? '')
	return {
		...f,
		open,
		dialog,
		input,
		save: dialog.getByRole('button', { name: '저장', exact: true }),
	}
}

const districtWrite = (before: string | null, after: string) => ({
	path: '/regions/32060',
	method: 'PUT',
	body: {
		visited: true,
		visitedOn: after,
		expected: { visited: true, visitedOn: before },
	},
})

test('계정에서 날짜 없는 지역에 방문 날짜를 추가하고 수정해도 지정색과 기기 원본을 유지한다', async ({
	context,
	page,
}) => {
	const f = await districtEditor(context, page, null)
	const guest = await stored(page, recordKey)
	await f.input.fill('2024-02-29')
	await f.save.click()
	await expect(f.dialog).toBeHidden()
	await f.open.click()
	await expect(f.input).toHaveValue('2024-02-29')
	await f.input.fill('2023-12-31')
	await f.save.click()
	await expect(f.dialog).toBeHidden()
	expect(f.writes).toEqual([
		districtWrite(null, '2024-02-29'),
		districtWrite('2024-02-29', '2023-12-31'),
	])
	expect(f.state.region).toMatchObject({
		visited: true,
		visitedOn: '2023-12-31',
		color: 'red',
	})
	expect(await stored(page, `baro.travel-account.v1.${f.owner}`)).toMatchObject(
		{
			record: {
				visitedDistrictIds: ['32060'],
				visitedDistrictDates: { '32060': '2023-12-31' },
				regionColors: { '32060': 'red' },
			},
		},
	)
	expect(await stored(page, recordKey)).toEqual(guest)
	expect(f.unexpected).toEqual([])
})

const dateListWrite = (before: string[], after: string[]) => ({
	path: '/regions/32060',
	method: 'PUT',
	body: {
		visited: true,
		visitedDates: after,
		expected: { visited: true, visitedDates: before },
	},
})

test('계정 재방문 날짜를 추가하고 새 탭에서 개별 삭제하면 계정 캐시와 서버만 갱신된다', async ({
	context,
	page,
}) => {
	const prior = ['2024-02-29']
	const both = [...prior, '2025-12-31']
	const f = await districtEditor(context, page, prior)
	const originalGuest = await stored(page, recordKey)
	await f.dialog.getByRole('button', { name: '날짜 추가', exact: true }).click()
	await f.input.fill('2025-12-31')
	await f.save.click()
	await expect(f.dialog).toBeHidden()
	expect(f.writes).toEqual([dateListWrite(prior, both)])
	const cacheKey = `baro.travel-account.v1.${f.owner}`
	expect(await stored(page, cacheKey)).toMatchObject({
		record: { visitedDistrictDates: { '32060': both } },
	})
	const other = await context.newPage()
	await ready(other, f.owner)
	await selectDistrict(other, '강원특별자치도', '속초시')
	await other.getByRole('button', { name: '속초시 방문 날짜 선택' }).click()
	const editor = other.getByRole('dialog', { name: '속초시 방문 날짜' })
	await expect(editor.getByLabel('방문 날짜', { exact: true })).toHaveValue(
		'2025-12-31',
	)
	await editor
		.getByRole('button', { name: '2025.12.31 삭제', exact: true })
		.click()
	await editor.getByRole('button', { name: '삭제', exact: true }).click()
	await expect(editor).toBeHidden()
	expect(f.writes).toEqual([
		dateListWrite(prior, both),
		dateListWrite(both, prior),
	])
	expect(f.state.region).toMatchObject({
		visitedDates: prior,
		visitedOn: '2024-02-29',
		color: 'red',
	})
	expect(await stored(other, cacheKey)).toMatchObject({
		record: { visitedDistrictDates: { '32060': '2024-02-29' } },
	})
	expect(await stored(other, recordKey)).toEqual(originalGuest)
	expect(f.unexpected).toEqual([])
})

test('계정 재방문에서 최신 날짜가 같아도 이전 날짜가 바뀌면 409를 처리해 초안과 서버 기록을 보호한다', async ({
	context,
	page,
}) => {
	const prior = ['2024-02-29', '2025-12-31']
	const fresh = ['2024-03-01', '2025-12-31']
	const f = await districtEditor(context, page, prior)
	await f.dialog.getByRole('button', { name: '2024.02.29 수정' }).click()
	await f.input.fill('2024-03-02')
	f.state.region!.visitedDates = fresh
	await f.save.click()
	await expect(f.dialog.getByRole('alert')).toContainText(/다른 기기|최신|변경/)
	await expect(f.input).toHaveValue('2024-03-02')
	await expect(f.save).toBeDisabled()
	expect(f.writes).toEqual([dateListWrite(prior, ['2024-03-02', '2025-12-31'])])
	expect(f.state.region!.visitedDates).toEqual(fresh)
	await f.dialog.getByRole('button', { name: '취소', exact: true }).click()
	await f.open.click()
	await f.dialog.getByRole('button', { name: '2024.03.01 수정' }).click()
	await expect(f.input).toHaveValue('2024-03-01')
	expect(f.unexpected).toEqual([])
})

for (const refresh of [false, true]) {
	test(`계정 지역 방문 날짜 충돌을 ${refresh ? '편집 중 동기화로' : '저장 시 409 응답으로'} 감지하면 입력을 보존하고 다시 열 때 최신 날짜를 표시한다`, async ({
		context,
		page,
	}) => {
		const f = await districtEditor(context, page, '2023-12-31')
		await f.input.fill('2024-01-01')
		f.state.region!.visitedOn = '2024-03-01'
		if (refresh) {
			await page.evaluate(() => window.dispatchEvent(new Event('online')))
		} else {
			await f.save.click()
		}
		await expect(f.dialog.getByRole('alert')).toContainText(
			/다른 기기|최신|변경/,
		)
		await expect(f.input).toHaveValue('2024-01-01')
		await expect(f.save).toBeDisabled()
		expect(f.writes).toEqual(
			refresh ? [] : [districtWrite('2023-12-31', '2024-01-01')],
		)
		await f.dialog.getByRole('button', { name: '취소', exact: true }).click()
		await f.open.click()
		await expect(f.input).toHaveValue('2024-03-01')
		expect(f.state.region!.visitedOn).toBe('2024-03-01')
		expect(f.unexpected).toEqual([])
	})
}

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
			body: {
				note: 'A가 저장한 새 장소 메모',
				expected: { note: '원본 장소 메모' },
			},
		},
		{
			path: '/places/account-edit-place',
			method: 'PATCH',
			body: {
				name: 'B가 저장한 장소 이름',
				expected: { name: '계정 회귀 장소' },
			},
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
			body: {
				note: 'A가 저장한 새 방문 메모',
				expected: { note: '원본 방문 메모' },
			},
		},
		{
			path: '/places/account-edit-place/visits/account-edit-visit',
			method: 'PATCH',
			body: {
				date: '2026-12-02',
				inTimeline: false,
				expected: { date: '2026-12-01', inTimeline: true },
			},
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
			body: {
				note: '삭제 후 남아야 하는 장소 입력',
				expected: { note: '원본 장소 메모' },
			},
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
			body: {
				note: '삭제 후 남아야 하는 방문 입력',
				expected: { note: '원본 방문 메모' },
			},
		},
	])
	expect(f.unexpected).toEqual([])
})

for (const kind of ['place', 'visit'] as const) {
	test(`계정 ${kind === 'place' ? '장소' : '방문'}의 같은 메모 충돌은 입력을 지키고 최신 확인 후 명시적으로 다시 편집한다`, async ({
		context,
		page,
	}) => {
		const f = await account(context)
		const other = await context.newPage()
		await Promise.all([ready(page, f.owner), ready(other, f.owner)])
		const open = (p: Page) =>
			kind === 'place'
				? editPlace(p, '계정 회귀 장소')
				: visitForm(p, '계정 회귀 장소')
		const input = (p: Page) =>
			p.getByLabel(
				kind === 'place' ? '내 메모 (선택)' : '이번 방문 메모 (선택)',
				{ exact: true },
			)
		const submit = kind === 'place' ? savePlace : saveVisit
		const savedNote = () =>
			kind === 'place' ? f.state.place?.note : f.state.place?.visits?.[0].note
		await Promise.all([open(page), open(other)])
		await input(page).fill('A가 먼저 저장한 메모')
		await input(other).fill('B의 보존할 충돌 입력')
		await submit(page)
		await expect.poll(savedNote).toBe('A가 먼저 저장한 메모')
		await submit(other)
		await expect(other.getByRole('dialog').getByRole('alert')).toContainText(
			'다른 기기',
		)
		await expect(input(other)).toHaveValue('B의 보존할 충돌 입력')
		expect(savedNote()).toBe('A가 먼저 저장한 메모')
		await other.evaluate(
			() =>
				new Promise<void>(resolve =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				),
		)
		expect(f.writes).toHaveLength(2)
		await other
			.getByRole('button', { name: '최신 기록 확인', exact: true })
			.click()
		await expect(
			other.getByText('A가 먼저 저장한 메모', { exact: true }),
		).toBeVisible()
		await expect(input(other)).toHaveValue('B의 보존할 충돌 입력')
		expect(f.writes).toHaveLength(2)
		// Merely viewing server data must not silently rebase the user's draft.
		await submit(other)
		await expect(other.getByRole('dialog').getByRole('alert')).toContainText(
			'다른 기기',
		)
		expect(savedNote()).toBe('A가 먼저 저장한 메모')
		expect(f.writes).toHaveLength(3)
		await other
			.getByRole('button', {
				name: '최신 내용으로 다시 작성 (현재 입력 초기화)',
				exact: true,
			})
			.click()
		await expect(input(other)).toHaveValue('A가 먼저 저장한 메모')
		await input(other).fill('최신 확인 후 C 메모')
		await submit(other)
		await expect.poll(savedNote).toBe('최신 확인 후 C 메모')
		expect(f.writes).toHaveLength(4)
		expect(f.writes[3].body).toEqual({
			note: '최신 확인 후 C 메모',
			expected: { note: 'A가 먼저 저장한 메모' },
		})
		expect(f.unexpected).toEqual([])
		expect(await stored(other, 'baro.travel-places.v1')).toEqual({
			version: 1,
			items: [],
		})
		await other.close()
	})
}

test('충돌 보호를 지원하지 않는 구 API에서는 입력을 유지하고 무조건 저장으로 전환하지 않는다', async ({
	context,
	page,
}) => {
	const f = await account(context, false)
	await ready(page, f.owner)
	await editPlace(page, '계정 회귀 장소')
	await page
		.getByLabel('내 메모 (선택)', { exact: true })
		.fill('구 API에서 보존할 입력')
	await savePlace(page)
	await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
		/API|업데이트|버전/,
	)
	await expect(page.getByLabel('내 메모 (선택)', { exact: true })).toHaveValue(
		'구 API에서 보존할 입력',
	)
	await page.evaluate(
		() =>
			new Promise<void>(resolve =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
			),
	)
	expect(f.state.place?.note).toBe('원본 장소 메모')
	expect(f.writes).toEqual([
		{
			path: '/places/account-edit-place',
			method: 'PATCH',
			body: {
				note: '구 API에서 보존할 입력',
				expected: { note: '원본 장소 메모' },
			},
		},
	])
	expect(f.unexpected).toEqual([])
})

test('계정으로 가져올 때 같은 시군구의 재방문 날짜만 합치고 기기 원본은 그대로 둔다', async ({
	context,
	page,
}) => {
	const f = await account(context)
	const guest = {
		version: 2,
		boundaryVersion: 'sgis-2025q2-v1',
		visitedDistrictIds: ['32060'],
		visitedDistrictDates: { '32060': ['2023-01-01', '2024-02-29'] },
	}
	await context.addInitScript(
		({ key, guest }) => {
			if (!localStorage.getItem(key))
				localStorage.setItem(key, JSON.stringify(guest))
		},
		{ key: recordKey, guest },
	)
	const before = ['2024-02-29', '2025-03-04']
	f.state.region = {
		regionId: '32060',
		visited: true,
		visitedDates: before,
		visitedOn: '2025-03-04',
		color: 'red',
	}
	await ready(page, f.owner)
	const button = (name: string) =>
		page.getByRole('button', { name, exact: true })
	await button('내 계정과 여행 기록 동기화').click()
	await button('기록 가져오기 선택').click()
	const dialog = page.getByRole('dialog', {
		name: '내 계정과 여행 기록',
		exact: true,
	})
	await expect(dialog).toContainText(
		'같은 지역의 방문 날짜는 중복 없이 합쳐요.',
	)
	expect(f.writes).toEqual([])
	await button('계정에 가져오기').click()
	await expect(dialog).toContainText('이 계정으로 가져오기를 완료했어요.')
	const after = ['2023-01-01', ...before]
	expect(f.writes).toEqual([dateListWrite(before, after)])
	expect(await stored(page, recordKey)).toEqual(guest)
	expect(await stored(page, `baro.travel-account.v1.${f.owner}`)).toMatchObject(
		{
			record: {
				visitedDistrictDates: { '32060': after },
				regionColors: { '32060': 'red' },
			},
		},
	)
	expect(f.unexpected).toEqual([])
})
