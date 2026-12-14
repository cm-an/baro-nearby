import {
	test,
	expect,
	seed,
	seedAccount,
	apiPrefix,
	json,
	travel,
	selectDistrict,
	origin,
	placeKey,
	recordKey,
} from './fixtures'
import type { BrowserContext, Page } from '@playwright/test'
import type { TravelPlace } from '../../src/features/nearby/model/travelPlaces'

const today = '2026-12-14'
const groupsKey = 'baro.travel-groups.v1'
const groupId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const manualRecord = {
	version: 2,
	boundaryVersion: 'sgis-2025q2-v1',
	visitedDistrictIds: ['21010'],
	regionColors: { '21010': 'red' },
}
const visit = (id: string, date: string, inTimeline = true) => ({
	id,
	date,
	note: `원본 방문 ${id}`,
	inTimeline,
})
const seoul = {
	address: '서울 중구 세종대로 110',
	lat: 37.5663,
	lng: 126.9779,
}
const sokcho = {
	address: '강원특별자치도 속초시 중앙로 183',
	lat: 38.207,
	lng: 128.5918,
}
const busan = {
	address: '부산 중구 중앙대로 100',
	lat: 35.104,
	lng: 129.036,
}
const places: TravelPlace[] = [
	{
		id: 'stats-seoul-a',
		name: '올해 서울 첫 장소',
		...seoul,
		note: '수정되면 안 되는 장소 메모',
		visits: [
			visit('stats-year-start', '2026-01-01'),
			visit('stats-today', today),
			visit('stats-hidden-duplicate', '2026-12-10', false),
		],
	},
	{
		id: 'stats-seoul-b',
		name: '같은 지역 다른 장소',
		...seoul,
		note: '',
		visits: [visit('stats-seoul-second', '2026-06-15')],
	},
	{
		id: 'stats-sokcho',
		name: '타임라인에서 숨긴 속초 방문',
		...sokcho,
		note: '',
		visits: [visit('stats-hidden', '2026-12-11', false)],
	},
	{
		id: 'stats-last-year',
		name: '지난해 부산 방문',
		...busan,
		note: '',
		visits: [visit('stats-past', '2025-12-31')],
	},
	{
		id: 'stats-future',
		name: '미래 부산 방문',
		...busan,
		note: '',
		visits: [visit('stats-future-visit', '2026-12-15')],
	},
	{
		id: 'stats-undated',
		name: '날짜 없는 저장 장소',
		...busan,
		note: '',
	},
	{
		id: 'stats-unknown',
		name: '경계 밖 바다의 방문',
		address: '시군구 경계 밖 검증용 위치',
		lat: 35,
		lng: 129.6,
		note: '',
		visits: [visit('stats-unknown-visit', '2026-11-11')],
	},
]

async function seedValue(context: BrowserContext, key: string, value: unknown) {
	await context.addInitScript(
		({ base, key, value }) => {
			if (location.origin !== base) return
			const marker = `baro.browser-stats-fixture.${key}`
			if (localStorage.getItem(marker)) return
			localStorage.setItem(key, JSON.stringify(value))
			localStorage.setItem(marker, '1')
		},
		{ base: origin, key, value },
	)
}

async function freezeToday(page: Page) {
	// Freeze Date only: map loading and drawer timers must keep running.
	await page.clock.setFixedTime(new Date(`${today}T12:00:00+09:00`))
}

async function openStats(page: Page) {
	const trigger = page.getByRole('button', { name: '여행 통계', exact: true })
	await trigger.click()
	const dialog = page.getByRole('dialog', { name: '여행 통계', exact: true })
	await expect(dialog).toBeVisible()
	const period = dialog.getByRole('combobox', {
		name: '통계 기간',
		exact: true,
	})
	return { trigger, dialog, period }
}

async function sourceRaw(page: Page) {
	return page.evaluate(
		keys => keys.map(key => localStorage.getItem(key)),
		[placeKey, recordKey, groupsKey],
	)
}

async function accountRoutes(
	context: BrowserContext,
	snapshot: (route: import('@playwright/test').Route) => Promise<void>,
) {
	const unexpected: string[] = []
	await context.route(apiPrefix + '/**', async route => {
		const request = route.request()
		const url = new URL(request.url())
		if (request.method() === 'OPTIONS') return json(route, {})
		if (request.method() === 'GET' && url.pathname.endsWith('/travel-groups'))
			return json(route, { data: { groups: [], revision: 0 } })
		if (request.method() === 'GET' && url.pathname.endsWith('/nearby-profile'))
			return json(route, {
				data: {
					version: 1,
					revision: 0,
					favorites: [],
					locations: [],
					imports: [],
				},
			})
		if (request.method() === 'GET' && url.pathname.endsWith('/travel-snapshot'))
			return snapshot(route)
		unexpected.push(`${request.method()} ${url.pathname}`)
		return json(
			route,
			{ error: { message: '통계는 읽기 전용이어야 합니다.' } },
			500,
		)
	})
	return unexpected
}

test('올해 방문은 장소·지역별로 한 번만 집계하고 숨긴 방문과 미확인 지역을 구분한다', async ({
	context,
	page,
}, testInfo) => {
	await freezeToday(page)
	await seed(context, places)
	await seedValue(context, recordKey, manualRecord)
	await travel(page)
	const raw = await sourceRaw(page)
	const { dialog, trigger } = await openStats(page)
	await expect(dialog.getByTestId('travel-stats-places')).toHaveText('4')
	await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('2')
	expect(
		await dialog
			.getByRole('meter', { name: '서울특별시 방문 비율' })
			.evaluate(element => (element as HTMLMeterElement).value),
	).toBe(4)
	expect(
		await dialog
			.getByRole('meter', { name: '강원특별자치도 방문 비율' })
			.evaluate(element => (element as HTMLMeterElement).value),
	).toBeCloseTo(100 / 18)
	await expect(dialog).toContainText('1 / 25')
	await expect(dialog).toContainText('1 / 18')
	await expect(dialog).toContainText('1곳은 지역을 확인하지 못해')
	await expect(dialog).toContainText('방문 날짜가 없는 장소 1곳')
	await expect(dialog).toContainText('2026.01.01')
	await expect(dialog).toContainText('타임라인')
	await page.screenshot({
		path: `/tmp/baro-stats-filled-${testInfo.project.name}.png`,
	})
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()
	await expect(trigger).toBeFocused()
	expect(await sourceRaw(page)).toEqual(raw)
})

test('과거 연도와 전체 기간은 숨긴 방문까지 반영하고 여러 해 방문한 장소·지역을 중복 집계하지 않는다', async ({
	context,
	page,
}, testInfo) => {
	await freezeToday(page)
	await seed(context, [
		{
			...places[0],
			visits: [
				...(places[0].visits || []),
				visit('stats-year-prior', '2025-01-01', false),
				visit('stats-first-visit', '2022-02-04', false),
				visit('stats-next-year', '2027-01-01'),
			],
		},
		...places.slice(1),
	])
	await travel(page)
	const raw = await sourceRaw(page)
	const { dialog, period } = await openStats(page)
	const placeCount = dialog.getByTestId('travel-stats-places')
	const districtCount = dialog.getByTestId('travel-stats-districts')
	const busanRate = dialog.getByRole('meter', { name: '부산광역시 방문 비율' })
	await expect(period).toHaveValue('current')
	await expect(period.getByRole('option')).toHaveText([
		'전체 기간',
		'2026년 (올해)',
		'2025년',
		'2022년',
	])
	await expect(busanRate).toHaveJSProperty('value', 0)

	await period.selectOption('2025')
	await expect(dialog).toContainText('2025.01.01')
	await expect(dialog).toContainText('2025.12.31')
	await expect(placeCount).toHaveText('2')
	await expect(districtCount).toHaveText('2')
	await expect(busanRate).toHaveJSProperty('value', 6.25)
	await expect(dialog).not.toContainText('지역을 확인하지 못해')

	await period.selectOption('2022')
	await expect(placeCount).toHaveText('1')
	await expect(districtCount).toHaveText('1')
	await expect(busanRate).toHaveJSProperty('value', 0)

	await period.selectOption('all')
	await expect(dialog).toContainText('2022.02.04')
	await expect(dialog).toContainText('2026.12.14')
	await expect(placeCount).toHaveText('5')
	await expect(districtCount).toHaveText('3')
	await expect(busanRate).toHaveJSProperty('value', 6.25)
	await expect(dialog).toContainText('1곳은 지역을 확인하지 못해')
	await expect(dialog).toContainText('방문 날짜가 없는 장소 1곳')
	await page.screenshot({
		path: `/tmp/baro-stats-period-${testInfo.project.name}.png`,
	})

	await period.selectOption('current')
	await expect(placeCount).toHaveText('4')
	await expect(districtCount).toHaveText('2')
	await expect(busanRate).toHaveJSProperty('value', 0)
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()
	expect(await sourceRaw(page)).toEqual(raw)
})

test('다른 탭에서 선택 연도의 마지막 방문을 옮기면 올해로 돌아가고 이전 연도를 다시 선택하지 않는다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	await seed(context, [places[3]])
	await page.setViewportSize({ width: 320, height: 640 })
	await travel(page)
	const { dialog, period } = await openStats(page)
	const count = dialog.getByTestId('travel-stats-places')
	await expect(count).toHaveText('0')
	await expect(dialog).toContainText('다른 연도나 전체 기간')
	await period.selectOption('2025')
	await expect(count).toHaveText('1')
	await expect(dialog.getByRole('meter')).toHaveCount(17)
	await dialog.getByRole('meter').last().scrollIntoViewIfNeeded()
	await expect(period).toBeInViewport()
	expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(
		true,
	)

	const other = await context.newPage()
	await travel(other)
	const changeVisitDate = (date: string) =>
		other.evaluate(
			({ key, date }) => {
				const stored = JSON.parse(localStorage.getItem(key)!)
				stored.items[0].visits[0].date = date
				localStorage.setItem(key, JSON.stringify(stored))
			},
			{ key: placeKey, date },
		)
	await changeVisitDate(today)
	await expect(period).toHaveValue('current')
	await expect(period.getByRole('option')).toHaveCount(2)
	await changeVisitDate('2025-12-31')
	await expect(period.getByRole('option')).toHaveCount(3)
	await expect(period).toHaveValue('current')
	await expect(count).toHaveText('0')
})

test('여행 묶음·검색·선택 지역을 바꿔도 지도와 타임라인 통계는 전체 기록 기준이다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	await seed(context, places)
	await seedValue(context, groupsKey, {
		version: 1,
		items: [
			{
				id: groupId,
				name: '서울 한 장소 여행',
				startDate: '2026-12-10',
				endDate: today,
				placeIds: ['stats-seoul-a'],
			},
		],
	})
	await travel(page)
	await page
		.getByRole('region', { name: '대한민국 여행 지도', exact: true })
		.getByRole('button', { name: '여행 묶음 관리', exact: true })
		.click()
	const manager = page.getByRole('dialog', { name: '여행 묶음', exact: true })
	await manager
		.getByRole('combobox', { name: '여행 묶음 선택', exact: true })
		.selectOption(groupId)
	// Selecting a group closes this picker; do not wait for a second close.
	await expect(manager).toBeHidden()
	await selectDistrict(page, '강원특별자치도', '속초시')
	const mapStats = await openStats(page)
	await expect(mapStats.dialog.getByTestId('travel-stats-places')).toHaveText(
		'4',
	)
	await mapStats.period.selectOption('2025')
	await expect(mapStats.dialog.getByTestId('travel-stats-places')).toHaveText(
		'1',
	)
	await mapStats.dialog.getByRole('button', { name: '여행 통계 닫기' }).click()
	await page.getByRole('button', { name: '타임라인', exact: true }).click()
	const filters = page.getByRole('region', {
		name: '방문 타임라인',
		exact: true,
	})
	const query = filters.getByRole('searchbox', {
		name: '저장한 장소 검색',
		exact: true,
	})
	if (!(await query.isVisible()))
		await filters.getByRole('button', { name: /검색·지역 필터/ }).click()
	await query.fill('올해 서울 첫 장소')
	const timelineStats = await openStats(page)
	await expect(timelineStats.period).toHaveValue('current')
	await expect(
		timelineStats.dialog.getByTestId('travel-stats-places'),
	).toHaveText('4')
	await expect(
		timelineStats.dialog.getByTestId('travel-stats-districts'),
	).toHaveText('2')
	await timelineStats.period.selectOption('all')
	await expect(
		timelineStats.dialog.getByTestId('travel-stats-places'),
	).toHaveText('5')
	await page.keyboard.press('Escape')
	await expect(query).toHaveValue('올해 서울 첫 장소')
})

test('빈 통계와 320px 화면에서 기준 안내·시도별 비율을 읽고 키보드로 닫을 수 있다', async ({
	context,
	page,
}, testInfo) => {
	await freezeToday(page)
	await seed(context, [])
	await page.setViewportSize({ width: 320, height: 640 })
	await travel(page)
	const { dialog, period } = await openStats(page)
	await expect(dialog.getByTestId('travel-stats-places')).toHaveText('0')
	await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('0')
	await expect(dialog.getByRole('meter')).toHaveCount(17)
	await expect(dialog).toContainText('올해')
	await expect(dialog).toContainText('방문 날짜')
	await expect(period.getByRole('option')).toHaveCount(2)
	await expect(period).toBeInViewport()
	await period.selectOption('all')
	await expect(dialog.getByTestId('travel-stats-places')).toHaveText('0')
	await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('0')
	await expect(dialog.getByRole('meter')).toHaveCount(17)
	await expect(dialog).not.toContainText('2026.01.01')
	expect(
		await dialog.evaluate(
			element => element.scrollWidth <= element.clientWidth + 1,
		),
	).toBe(true)
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true)
	await page.screenshot({
		path: `/tmp/baro-stats-320-${testInfo.project.name}.png`,
	})
	await dialog
		.getByRole('meter', { name: '제주특별자치도 방문 비율' })
		.scrollIntoViewIfNeeded()
	await expect(
		dialog.getByRole('meter', { name: '제주특별자치도 방문 비율' }),
	).toBeInViewport()
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()
})

test('계정 두 번째 페이지를 기다린 뒤 전체 통계를 표시하고 추가 API나 쓰기를 요청하지 않는다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	await seed(context, [])
	await seedAccount(context)
	const cloudPlaces: TravelPlace[] = Array.from({ length: 51 }, (_, i) => ({
		id: `stats-cloud-${i}`,
		name: `일괄 통계 장소 ${i}`,
		...sokcho,
		note: '',
		visits: i === 50 ? [visit('stats-second-page', today, false)] : [],
	}))
	cloudPlaces[0].visits = [visit('stats-first-page', '2024-02-29')]
	let release = () => {}
	const gate = new Promise<void>(resolve => {
		release = resolve
	})
	const offsets: number[] = []
	const unexpected = await accountRoutes(context, async route => {
		const offset = Number(
			new URL(route.request().url()).searchParams.get('offset'),
		)
		offsets.push(offset)
		if (offset === 50) await gate
		await json(route, {
			data: { places: cloudPlaces.slice(offset, offset + 50), regions: [] },
			pagination: { total: cloudPlaces.length, offset, limit: 50 },
		})
	})
	try {
		// The ordinary helper waits for writable places. Here the second page is
		// deliberately pending so statistics must remain openable while loading.
		await page.goto('/?mode=travel')
		await expect.poll(() => offsets).toEqual([0, 50])
		const { dialog, period } = await openStats(page)
		await expect(dialog).toContainText('불러오')
		await expect(dialog.getByTestId('travel-stats-places')).toHaveCount(0)
		await expect(period).toHaveCount(0)
		release()
		await expect(dialog.getByTestId('travel-stats-places')).toHaveText('1')
		await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('1')
		await period.selectOption('2024')
		await expect(dialog.getByTestId('travel-stats-places')).toHaveText('1')
		await period.selectOption('all')
		await expect(dialog.getByTestId('travel-stats-places')).toHaveText('2')
		await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('1')
		expect(offsets).toEqual([0, 50])
		expect(unexpected).toEqual([])
		const other = await context.newPage()
		await other.goto('/')
		await other
			.getByRole('button', {
				name: '내 계정과 즐겨찾기·저장 위치 동기화',
				exact: true,
			})
			.click()
		await other
			.getByRole('button', { name: '이 기기에서 로그아웃', exact: true })
			.click()
		await expect(dialog).toBeHidden()
		await travel(page)
		const guestStats = await openStats(page)
		await expect(guestStats.period).toHaveValue('current')
		await expect(guestStats.period.getByRole('option')).toHaveCount(2)
		await expect(
			guestStats.dialog.getByTestId('travel-stats-places'),
		).toHaveText('0')
		await expect(
			guestStats.dialog.getByTestId('travel-stats-districts'),
		).toHaveText('0')
		expect(unexpected).toEqual([])
	} finally {
		release()
	}
})

test('계정 조회 실패 시 캐시임을 알리고 원본 기록과 계정을 수정하지 않는다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	await seed(context, places)
	const owner = await seedAccount(context)
	const cache = {
		version: 1,
		owner,
		items: [places[0], places[2], places[3]],
		record: manualRecord,
		fetchedAt: new Date('2026-12-13T12:00:00+09:00').getTime(),
	}
	const cacheKey = `baro.travel-account.v1.${owner}`
	await seedValue(context, cacheKey, cache)
	const unexpected = await accountRoutes(context, route =>
		json(
			route,
			{
				error: { message: '검증용 조회 실패' },
			},
			500,
		),
	)
	await travel(page)
	const original = await sourceRaw(page)
	const { dialog, period } = await openStats(page)
	await expect(dialog).toContainText('마지막으로 저장된 기록으로 계산했어요.')
	await expect(dialog.getByTestId('travel-stats-places')).toHaveText('2')
	await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('2')
	await period.selectOption('all')
	await expect(dialog).toContainText('마지막으로 저장된 기록으로 계산했어요.')
	await expect(dialog.getByTestId('travel-stats-places')).toHaveText('3')
	await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('3')
	expect(await sourceRaw(page)).toEqual(original)
	expect(
		await page.evaluate(key => localStorage.getItem(key), cacheKey),
	).toEqual(JSON.stringify(cache))
	expect(unexpected).toEqual([])
})

test('전국 경계가 늦게 도착해도 먼저 선택한 지역과 전체 기간 통계가 유지된다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	await seed(context, places)
	let release = () => {}
	const gate = new Promise<void>(resolve => {
		release = resolve
	})
	let requests = 0
	await context.route('**/travel/geometry/korea.json?*', async route => {
		requests++
		await gate
		await route.continue()
	})
	try {
		await page.goto('/?mode=travel')
		await expect.poll(() => requests).toBe(1)
		await selectDistrict(page, '강원특별자치도', '속초시')
		const { dialog, period } = await openStats(page)
		await period.selectOption('all')
		await expect(dialog.getByTestId('travel-stats-places')).toHaveText('5')
		await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('—')
		release()
		await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('3')
		await expect(dialog.getByRole('meter')).toHaveCount(17)
		await expect(period).toHaveValue('all')
		await dialog.getByRole('button', { name: '여행 통계 닫기' }).click()
		await expect(
			page.getByRole('navigation', { name: '지도 지역 경로' }),
		).toContainText('속초시')
		expect(requests).toBe(1)
	} finally {
		release()
	}
})

test('시군구 선택 후에도 통계에서 실패한 전국 경계를 다시 불러올 수 있다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	await seed(context, places)
	let requests = 0
	await context.route('**/travel/geometry/korea.json?*', async route => {
		if (++requests === 1)
			return json(route, { error: '전국 경계 조회 실패' }, 500)
		await route.continue()
	})
	await page.goto('/?mode=travel')
	await expect.poll(() => requests).toBe(1)
	await selectDistrict(page, '강원특별자치도', '속초시')
	const { dialog, period } = await openStats(page)
	await period.selectOption('2025')
	await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('—')
	await dialog
		.getByRole('button', { name: '지역 다시 불러오기', exact: true })
		.click()
	await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('1')
	await expect(dialog.getByRole('meter')).toHaveCount(17)
	await expect(period).toHaveValue('2025')
	expect(requests).toBe(2)
})

test('일부 경계 조회가 실패하면 지역 통계를 숨기고 다시 불러온 뒤 완전한 비율을 표시한다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	await seed(context, places)
	let failing = true
	await context.route('**/travel/geometry/32.json?*', async route => {
		if (failing)
			return json(route, { error: '검증용 강원 경계 조회 실패' }, 500)
		await route.continue()
	})
	await travel(page)
	const { dialog, period } = await openStats(page)
	await expect(dialog).toContainText('지역 경계를 모두 불러오지 못했어요.')
	await expect(dialog.getByTestId('travel-stats-places')).toHaveText('4')
	await period.selectOption('2025')
	await expect(dialog.getByTestId('travel-stats-places')).toHaveText('1')
	await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('—')
	await expect(dialog.getByRole('meter')).toHaveCount(0)
	failing = false
	await dialog
		.getByRole('button', { name: '지역 다시 불러오기', exact: true })
		.click()
	await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('1')
	await expect(period).toHaveValue('2025')
	await expect(dialog.getByRole('meter')).toHaveCount(17)
})

test('계정 캐시 없이 조회가 실패하면 가짜 0개 대신 실패 상태와 재시도를 제공한다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	await seed(context, places)
	await seedAccount(context)
	const unexpected = await accountRoutes(context, route =>
		json(
			route,
			{
				error: { message: '검증용 최초 조회 실패' },
			},
			500,
		),
	)
	await travel(page)
	const original = await sourceRaw(page)
	const { dialog, period } = await openStats(page)
	await expect(dialog).toContainText('여행 기록을 불러오지 못했어요.')
	await expect(period).toHaveCount(0)
	await expect(dialog.getByTestId('travel-stats-places')).toHaveCount(0)
	await expect(dialog.getByTestId('travel-stats-districts')).toHaveCount(0)
	await expect(dialog.getByRole('meter')).toHaveCount(0)
	await expect(
		dialog.getByRole('button', { name: '기록 다시 불러오기', exact: true }),
	).toBeVisible()
	expect(await sourceRaw(page)).toEqual(original)
	expect(unexpected).toEqual([])
})
