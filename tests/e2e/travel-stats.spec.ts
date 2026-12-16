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
	stored,
} from './fixtures'
import type { BrowserContext, Locator, Page } from '@playwright/test'
import type { TravelRecord } from '../../src/features/nearby/model/travel'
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

async function openVisitDate(page: Page, district: string, touch = false) {
	const trigger = page.getByRole('button', {
		name: `${district} 방문 날짜 선택`,
		exact: true,
	})
	await expect(trigger).toBeInViewport()
	if (touch) await trigger.tap()
	else await trigger.click()
	const dialog = page.getByRole('dialog', {
		name: `${district} 방문 날짜`,
		exact: true,
	})
	await expect(dialog).toBeVisible()
	const date = dialog.getByLabel('방문 날짜', { exact: true })
	const save = dialog.getByRole('button', { name: '저장', exact: true })
	const cancel = dialog.getByRole('button', { name: '취소', exact: true })
	return { trigger, dialog, date, save, cancel }
}

function districtPanel(dialog: Locator, province: string) {
	const toggle = dialog.getByRole('button', {
		name: `${province} 시군구 보기`,
		exact: true,
	})
	const panel = dialog.getByRole('region', {
		name: `${province} 시군구`,
		exact: true,
	})
	const visited = panel.getByRole('list', {
		name: '방문한 시군구',
		exact: true,
	})
	const unvisited = panel.getByRole('list', {
		name: '미방문 시군구',
		exact: true,
	})
	return { toggle, panel, visited, unvisited }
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

test('장소 없이 지도에서 방문을 표시하면 올해와 전체 통계에 반영되고 새로고침 후에도 해제할 수 있다', async ({
	context,
	page,
	isMobile,
}) => {
	await freezeToday(page)
	await seed(context, [])
	await travel(page)
	await selectDistrict(page, '강원특별자치도', '속초시')
	const mark = page.getByRole('button', {
		name: '속초시 기본 색상으로 방문 기록',
	})
	const unmark = page.getByRole('button', { name: '속초시 방문 표시 해제' })
	if (isMobile) await mark.tap()
	else await mark.click()
	await expect(unmark).toHaveAttribute('aria-pressed', 'true')

	const { dialog, period } = await openStats(page)
	const regions = dialog.getByTestId('travel-stats-districts')
	const places = dialog.getByTestId('travel-stats-places')
	await expect(regions).toHaveText('1')
	await expect(places).toHaveText('0')
	await expect(dialog.locator('.travel-stats-empty')).toHaveCount(0)
	const record = () => stored<TravelRecord>(page, recordKey)
	expect((await record()).visitedDistrictDates).toEqual({ '32060': today })
	const gangwon = districtPanel(dialog, '강원특별자치도')
	await gangwon.toggle.click()
	await expect(gangwon.visited.getByRole('listitem')).toHaveText(['속초시'])
	await expect(gangwon.unvisited.getByRole('listitem')).toHaveCount(17)
	await expect(
		dialog.getByRole('meter', { name: '강원특별자치도 방문 비율' }),
	).toHaveJSProperty('value', (1 / 18) * 100)
	await period.selectOption('all')
	await expect(regions).toHaveText('1')
	await expect(places).toHaveText('0')
	await expect(gangwon.visited.getByRole('listitem')).toHaveText(['속초시'])

	await page.reload()
	await openStats(page)
	await expect(regions).toHaveText('1')
	await gangwon.toggle.click()
	await gangwon.visited
		.getByRole('button', { name: '강원특별자치도 속초시 지도에서 보기' })
		.click()
	if (isMobile) await unmark.tap()
	else await unmark.click()
	await expect(mark).toHaveAttribute('aria-pressed', 'false')
	expect((await record()).visitedDistrictDates?.['32060']).toBeUndefined()
	await openStats(page)
	await expect(regions).toHaveText('0')
	await period.selectOption('all')
	await expect(regions).toHaveText('0')
	await gangwon.toggle.click()
	await expect(gangwon.unvisited.getByRole('listitem')).toHaveCount(18)
})

test('미방문 지역의 방문 날짜를 과거로 고르면 해당 연도와 전체 통계에만 반영된다', async ({
	context,
	page,
	isMobile,
}) => {
	await freezeToday(page)
	await seed(context, [])
	await travel(page)
	await selectDistrict(page, '강원특별자치도', '속초시')
	const editor = await openVisitDate(page, '속초시', isMobile)
	await expect(editor.date).toHaveValue(today)
	await editor.date.fill('2024-02-29')
	await editor.save.click()
	await expect(editor.dialog).toBeHidden()
	await expect(
		page.getByRole('button', { name: '속초시 방문 표시 해제' }),
	).toHaveAttribute('aria-pressed', 'true')
	expect(await stored(page, recordKey)).toMatchObject({
		visitedDistrictIds: ['32060'],
		visitedDistrictDates: { '32060': '2024-02-29' },
	})
	const { dialog, period } = await openStats(page)
	const count = dialog.getByTestId('travel-stats-districts')
	await expect(count).toHaveText('0')
	await period.selectOption('2024')
	await expect(count).toHaveText('1')
	const panel = districtPanel(dialog, '강원특별자치도')
	await panel.toggle.click()
	await expect(panel.visited.getByRole('listitem')).toHaveText(['속초시'])
	await period.selectOption('all')
	await expect(count).toHaveText('1')
	await expect(dialog.getByTestId('travel-stats-places')).toHaveText('0')
})

test('날짜 없는 기존 방문에 날짜를 추가하고 연도를 바꿔도 지정색과 장소 기록이 유지된다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	await seed(context, [places[5]])
	await seedValue(context, recordKey, manualRecord)
	await travel(page)
	const originalPlaces = await stored(page, placeKey)
	await selectDistrict(page, '부산광역시', '중구')
	const editor = await openVisitDate(page, '중구')
	await expect(editor.date).toHaveValue('')
	await editor.date.fill('2025-12-31')
	await editor.save.click()
	await expect(editor.dialog).toBeHidden()
	await page.reload()
	await selectDistrict(page, '부산광역시', '중구')
	await editor.trigger.click()
	await expect(editor.date).toHaveValue('2025-12-31')
	await editor.date.fill(today)
	await editor.save.click()
	await expect(editor.dialog).toBeHidden()
	expect(await stored(page, recordKey)).toEqual({
		...manualRecord,
		visitedDistrictDates: { '21010': today },
	})
	expect(await stored(page, placeKey)).toEqual(originalPlaces)
	const { dialog, period } = await openStats(page)
	await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('1')
	await expect(dialog.getByTestId('travel-stats-places')).toHaveText('0')
	await expect(period.getByRole('option')).toHaveText([
		'전체 기간',
		'2026년 (올해)',
	])
})

test('재방문 날짜를 추가하면 새로고침 뒤에도 같은 해와 전체 기간에 지역을 한 번씩만 센다', async ({
	context,
	page,
	isMobile,
}) => {
	await freezeToday(page)
	// This district already has both a single manual date and a place visit in 2025.
	await seed(context, [places[3]])
	await seedValue(context, recordKey, {
		...manualRecord,
		visitedDistrictDates: { '21010': '2025-12-31' },
	})
	await travel(page)
	const originalPlaces = await stored(page, placeKey)
	await selectDistrict(page, '부산광역시', '중구')
	const editor = await openVisitDate(page, '중구', isMobile)
	const add = editor.dialog.getByRole('button', {
		name: '날짜 추가',
		exact: true,
	})
	for (const [i, day] of [today, '2026-01-01', '2024-02-29'].entries()) {
		if (i) await editor.trigger.click()
		if (isMobile) await add.tap()
		else await add.click()
		if (i === 0) {
			await editor.date.fill('2025-12-31')
			await editor.save.click()
			await expect(editor.dialog.getByRole('alert')).toContainText('이미')
		}
		await editor.date.fill(day)
		await editor.save.click()
		await expect(editor.dialog).toBeHidden()
		await expect(editor.trigger).toContainText('2026.12.14')
		await expect(editor.trigger).toContainText(`+${i + 1}`)
	}
	await page.reload()
	const beforeStats = await sourceRaw(page)
	const { dialog, period } = await openStats(page)
	const panel = districtPanel(dialog, '부산광역시')
	await panel.toggle.click()
	for (const key of ['current', '2025', '2024', 'all']) {
		await period.selectOption(key)
		await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('1')
		await expect(dialog.getByTestId('travel-stats-places')).toHaveText(
			key === '2025' || key === 'all' ? '1' : '0',
		)
		await expect(panel.visited.getByRole('listitem')).toHaveText(['중구'])
		await expect(
			dialog.getByRole('meter', { name: '부산광역시 방문 비율' }),
		).toHaveJSProperty('value', 6.25)
	}
	await expect(dialog).toContainText('2024.02.29')
	expect(await stored(page, recordKey)).toEqual({
		...manualRecord,
		visitedDistrictDates: {
			'21010': ['2024-02-29', '2025-12-31', '2026-01-01', today],
		},
	})
	expect(await stored(page, placeKey)).toEqual(originalPlaces)
	expect(await sourceRaw(page)).toEqual(beforeStats)
})

test('재방문 중 과거 날짜를 수정·삭제해도 다른 날짜는 유지되고 사라진 연도만 통계에서 빠진다', async ({
	context,
	page,
	isMobile,
}) => {
	await freezeToday(page)
	await seed(context, [])
	await seedValue(context, recordKey, {
		...manualRecord,
		visitedDistrictDates: { '21010': ['2024-02-29', '2025-12-31', today] },
	})
	if (isMobile) await page.setViewportSize({ width: 320, height: 640 })
	await travel(page)
	await selectDistrict(page, '부산광역시', '중구')
	const before = await sourceRaw(page)
	const { trigger, dialog, date, save } = await openVisitDate(
		page,
		'중구',
		isMobile,
	)
	const button = (name: string) =>
		dialog.getByRole('button', { name, exact: true })
	await expect(date).toHaveValue(today)
	expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(
		true,
	)
	await button('2024.02.29 수정').click()
	await expect(date).toHaveValue('2024-02-29')
	await date.fill('2025-12-31')
	await save.click()
	await expect(dialog.getByRole('alert')).toContainText('이미')
	expect(await sourceRaw(page)).toEqual(before)
	await date.fill('2023-09-01')
	await save.click()
	await expect(dialog).toBeHidden()
	expect(await stored(page, recordKey)).toEqual({
		...manualRecord,
		visitedDistrictDates: { '21010': ['2023-09-01', '2025-12-31', today] },
	})
	for (const day of ['2025.12.31', '2023.09.01']) {
		await trigger.click()
		await button(day + ' 삭제').click()
		await button('삭제').click()
		await expect(dialog).toBeHidden()
		const stats = await openStats(page)
		await expect(stats.period.getByRole('option')).toHaveText(
			day === '2025.12.31'
				? ['전체 기간', '2026년 (올해)', '2023년']
				: ['전체 기간', '2026년 (올해)'],
		)
		await expect(stats.dialog.getByTestId('travel-stats-districts')).toHaveText(
			'1',
		)
		await page.keyboard.press('Escape')
		await expect(stats.dialog).toBeHidden()
	}
	expect(await stored(page, recordKey)).toEqual({
		...manualRecord,
		visitedDistrictDates: { '21010': today },
	})
})

test('재방문 지역의 방문 표시 해제는 확인 후에만 모든 날짜를 지운다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	await seed(context, [])
	await seedValue(context, recordKey, {
		...manualRecord,
		visitedDistrictDates: { '21010': ['2025-12-31', today] },
	})
	await travel(page)
	await selectDistrict(page, '부산광역시', '중구')
	const original = await sourceRaw(page)
	const unmark = page.getByRole('button', {
		name: '중구 방문 표시 해제',
		exact: true,
	})
	await unmark.click()
	const dialog = page.getByRole('dialog', { name: '중구 방문 표시 해제' })
	const cancel = dialog.getByRole('button', { name: '취소', exact: true })
	const confirm = dialog.getByRole('button', {
		name: '방문 표시 해제',
		exact: true,
	})
	await cancel.click()
	await expect(dialog).toBeHidden()
	expect(await sourceRaw(page)).toEqual(original)
	await unmark.click()
	await expect(confirm).toBeEnabled()
	// Another tab adds a historical date while confirmation is pending.
	const other = await context.newPage()
	await travel(other)
	const updated = {
		...manualRecord,
		visitedDistrictDates: { '21010': ['2024-02-29', '2025-12-31', today] },
	}
	await other.evaluate(
		({ key, record }) => localStorage.setItem(key, JSON.stringify(record)),
		{ key: recordKey, record: updated },
	)
	await expect(dialog.getByRole('alert')).toBeVisible()
	await expect(confirm).toBeDisabled()
	await cancel.click()
	await expect(dialog).toBeHidden()
	expect(await stored(page, recordKey)).toEqual(updated)
	await unmark.click()
	await expect(dialog).toContainText('3개')
	await confirm.click()
	await expect(dialog).toBeHidden()
	await expect(
		page.getByRole('button', { name: '중구 기본 색상으로 방문 기록' }),
	).toHaveAttribute('aria-pressed', 'false')
	expect(await stored(page, recordKey)).toEqual({
		...manualRecord,
		visitedDistrictIds: [],
	})
})

test('미래 방문 날짜를 저장할 수 없고 취소·Escape로 닫으면 기록이 바뀌지 않는다', async ({
	context,
	page,
	isMobile,
}) => {
	await freezeToday(page)
	await seed(context, [])
	if (isMobile) await page.setViewportSize({ width: 320, height: 640 })
	await travel(page)
	await selectDistrict(page, '강원특별자치도', '속초시')
	const original = await sourceRaw(page)
	const editor = await openVisitDate(page, '속초시', isMobile)
	await expect(editor.date).toHaveAttribute('max', today)
	await expect(editor.save).toBeInViewport()
	expect(
		await editor.dialog.evaluate(el => el.scrollWidth <= el.clientWidth),
	).toBe(true)
	await editor.date.fill('2026-12-15')
	expect(
		await editor.date.evaluate(
			(el: HTMLInputElement) => el.validity.rangeOverflow,
		),
	).toBe(true)
	await editor.save.click()
	await expect(editor.dialog.getByRole('alert')).toContainText('오늘 또는 이전')
	await expect(editor.dialog).toBeVisible()
	await editor.cancel.click()
	await expect(editor.dialog).toBeHidden()
	expect(await sourceRaw(page)).toEqual(original)
	await editor.trigger.click()
	await expect(editor.date).toHaveValue(today)
	await editor.date.fill('2025-03-01')
	await page.keyboard.press('Escape')
	await expect(editor.dialog).toBeHidden()
	await expect(editor.trigger).toBeFocused()
	expect(await sourceRaw(page)).toEqual(original)
})

test('기기에 방문 날짜를 저장하지 못하면 임시 보관을 알리고 기존 저장본을 지킨다', async ({
	context,
	page,
}) => {
	await seed(context, [])
	await seedValue(context, recordKey, manualRecord)
	await travel(page)
	await selectDistrict(page, '부산광역시', '중구')
	const editor = await openVisitDate(page, '중구')
	await page.evaluate(key => {
		const write = Storage.prototype.setItem
		Storage.prototype.setItem = function (name, value) {
			if (name === key) throw new DOMException('Quota', 'QuotaExceededError')
			return write.call(this, name, value)
		}
	}, recordKey)
	await editor.date.fill('2024-02-29')
	await editor.save.click()
	await expect(editor.dialog.getByRole('alert')).toContainText(
		'이번 방문에서만',
	)
	await expect(editor.date).toHaveValue('2024-02-29')
	await expect(editor.save).toBeDisabled()
	expect(await stored(page, recordKey)).toEqual(manualRecord)
	await editor.dialog.getByRole('button', { name: '닫기', exact: true }).click()
	await expect(editor.trigger).toContainText('2024.02.29')
	await page.reload()
	await selectDistrict(page, '부산광역시', '중구')
	await editor.trigger.click()
	await expect(editor.date).toHaveValue('')
})

for (const multiple of [false, true]) {
	test(`두 탭에서 ${multiple ? '재방문의 이전 날짜만' : '같은 지역의 방문 날짜를'} 편집하면 먼저 저장한 날짜를 보호하고 다른 탭의 초안을 보존한다`, async ({
		context,
		page,
	}) => {
		await freezeToday(page)
		await seed(context, [])
		await seedValue(context, recordKey, {
			...manualRecord,
			visitedDistrictDates: {
				'21010': multiple ? ['2024-01-01', today] : '2024-01-01',
			},
		})
		const other = await context.newPage()
		const [first, second] = await Promise.all(
			[page, other].map(async tab => {
				await travel(tab)
				await selectDistrict(tab, '부산광역시', '중구')
				const editor = await openVisitDate(tab, '중구')
				if (multiple)
					await editor.dialog
						.getByRole('button', { name: '2024.01.01 수정' })
						.click()
				return editor
			}),
		)
		await first.date.fill('2025-08-02')
		await second.date.fill('2026-07-01')
		await first.save.click()
		await expect(first.dialog).toBeHidden()
		await expect(second.dialog.getByRole('alert')).toBeVisible()
		await expect(second.date).toHaveValue('2026-07-01')
		await expect(second.save).toBeDisabled()
		await second.cancel.click()
		await second.trigger.click()
		if (multiple) {
			await expect(second.date).toHaveValue(today)
			await second.dialog
				.getByRole('button', { name: '2025.08.02 수정' })
				.click()
		}
		await expect(second.date).toHaveValue('2025-08-02')
		expect(await stored(page, recordKey)).toEqual({
			...manualRecord,
			visitedDistrictDates: {
				'21010': multiple ? ['2025-08-02', today] : '2025-08-02',
			},
		})
		await other.close()
	})
}

test('날짜 없는 예전 방문은 전체 기간에만 포함하고 주소만 저장된 장소의 자동 색칠은 제외한다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	await seed(context, [{ ...places[5], ...sokcho }])
	await seedValue(context, recordKey, manualRecord)
	await travel(page)
	const original = await sourceRaw(page)
	const { dialog, period } = await openStats(page)
	const busan = districtPanel(dialog, '부산광역시')
	const regions = dialog.getByTestId('travel-stats-districts')
	await expect(regions).toHaveText('0')
	await expect(dialog).toContainText(
		'날짜 없는 방문 표시는 ‘전체 기간’에만 반영돼요.',
	)
	await busan.toggle.click()
	await expect(busan.unvisited.getByRole('listitem')).toHaveCount(16)
	await period.selectOption('all')
	await expect(regions).toHaveText('1')
	await expect(dialog.getByTestId('travel-stats-places')).toHaveText('0')
	await expect(dialog.locator('.travel-stats-empty')).toHaveCount(0)
	await expect(dialog).toContainText('날짜 없이 방문 표시한 지역도 포함했어요.')
	await expect(dialog).toContainText('2026.12.14까지')
	await expect(busan.visited.getByRole('listitem')).toHaveText(['중구'])
	await expect(
		dialog.getByRole('meter', { name: '부산광역시 방문 비율' }),
	).toHaveJSProperty('value', 6.25)
	await expect(
		dialog.getByRole('meter', { name: '강원특별자치도 방문 비율' }),
	).toHaveJSProperty('value', 0)
	await period.selectOption('current')
	await expect(regions).toHaveText('0')
	expect(await sourceRaw(page)).toEqual(original)
})

test('계정에서 직접 표시한 지역은 기기에 저장된 방문과 섞이지 않고 같은 지역의 장소와 중복되지 않는다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	await seed(context, [])
	await seedValue(context, recordKey, manualRecord)
	await seedAccount(context)
	const regions = [
		{ regionId: '32060', visited: true, visitedOn: '2024-02-29', color: null },
		{ regionId: '11020', visited: true, visitedOn: today, color: null },
	]
	const unexpected = await accountRoutes(context, route =>
		json(route, {
			data: { places: [places[0]], regions },
			pagination: { total: 1, limit: 50, offset: 0 },
		}),
	)
	await travel(page)
	const raw = await sourceRaw(page)
	const { dialog, period } = await openStats(page)
	const regionCount = dialog.getByTestId('travel-stats-districts')
	const placeCount = dialog.getByTestId('travel-stats-places')
	await expect(regionCount).toHaveText('1')
	await expect(placeCount).toHaveText('1')
	await expect(period.getByRole('option')).toHaveText([
		'전체 기간',
		'2026년 (올해)',
		'2024년',
	])
	await period.selectOption('2024')
	await expect(regionCount).toHaveText('1')
	await expect(placeCount).toHaveText('0')
	const gangwon = districtPanel(dialog, '강원특별자치도')
	await gangwon.toggle.click()
	await expect(gangwon.visited.getByRole('listitem')).toHaveText(['속초시'])
	await period.selectOption('all')
	await expect(regionCount).toHaveText('2')
	await expect(placeCount).toHaveText('1')
	await expect(dialog).toContainText('2024.02.29')
	expect(await sourceRaw(page)).toEqual(raw)
	expect(unexpected).toEqual([])
})

for (const [name, key] of [
	['직접 방문', recordKey],
	['장소', placeKey],
]) {
	test(`손상된 ${name} 기록이 있으면 부분 통계를 숨기고 기기 원본을 보존한다`, async ({
		context,
		page,
	}) => {
		await freezeToday(page)
		const damaged =
			key === recordKey
				? { ...manualRecord, visitedDistrictDates: { '21010': '2026-02-29' } }
				: { version: 1, items: [places[0], { id: 'broken' }] }
		await seedValue(
			context,
			recordKey,
			key === recordKey ? damaged : manualRecord,
		)
		await seedValue(
			context,
			placeKey,
			key === placeKey ? damaged : { version: 1, items: [places[0]] },
		)
		await page.goto('/?mode=travel')
		const { dialog, period } = await openStats(page)
		await expect(dialog).toContainText('여행 기록을 불러오지 못했어요.')
		await expect(period).toHaveCount(0)
		await expect(dialog.getByTestId('travel-stats-places')).toHaveCount(0)
		await expect(dialog.getByTestId('travel-stats-districts')).toHaveCount(0)
		await expect(dialog.getByRole('meter')).toHaveCount(0)
		expect(await stored(page, key)).toEqual(damaged)
	})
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

test('시도 행을 펼쳐 방문·미방문 시군구를 보고 기간을 바꿔도 선택한 시도가 유지된다', async ({
	context,
	page,
}, testInfo) => {
	await freezeToday(page)
	const history: TravelPlace[] = [
		...places,
		{
			id: 'stats-gangnam',
			name: '지난해 강남구',
			address: '서울 강남구 학동로 426',
			lat: 37.5172,
			lng: 127.0473,
			note: '',
			visits: [visit('gangnam-hidden', '2025-01-01', false)],
		},
	]
	await seed(context, history)
	await seedValue(context, recordKey, manualRecord)
	await travel(page)
	const raw = await sourceRaw(page)
	const { dialog, period } = await openStats(page)
	const seoulPanel = districtPanel(dialog, '서울특별시')
	const busanPanel = districtPanel(dialog, '부산광역시')
	const seoulRate = dialog.getByRole('meter', { name: '서울특별시 방문 비율' })
	const visited = seoulPanel.visited.getByRole('listitem')
	const unvisited = seoulPanel.unvisited.getByRole('listitem')
	await expect(
		dialog.getByRole('button', { name: / 시군구 보기$/ }),
	).toHaveCount(17)
	await expect(seoulPanel.toggle).toHaveAttribute('aria-expanded', 'false')
	await expect(seoulPanel.panel).toBeHidden()
	// Tap the visible percentage bar itself, away from the province name.
	await seoulRate.scrollIntoViewIfNeeded()
	const bar = (await seoulRate.boundingBox())!
	const x = bar.x + bar.width / 2
	const y = bar.y + bar.height / 2
	if (testInfo.project.use.hasTouch) await page.touchscreen.tap(x, y)
	else await page.mouse.click(x, y)
	await expect(seoulPanel.toggle).toHaveAttribute('aria-expanded', 'true')
	await expect(seoulPanel.panel).toBeVisible()
	await expect(seoulPanel.toggle).toHaveAttribute('aria-controls', /\S+/)
	await expect(seoulPanel.panel).toHaveId(
		(await seoulPanel.toggle.getAttribute('aria-controls'))!,
	)
	await expect(visited).toHaveText(['중구'])
	await expect(unvisited).toHaveCount(24)
	await expect(unvisited.first()).toHaveText('강남구')
	await expect(
		seoulPanel.unvisited.getByText('중구', { exact: true }),
	).toHaveCount(0)

	await period.selectOption('2025')
	await expect(seoulPanel.toggle).toHaveAttribute('aria-expanded', 'true')
	await expect(visited).toHaveText(['강남구'])
	await expect(unvisited).toHaveCount(24)
	await expect(
		seoulPanel.unvisited.getByText('중구', { exact: true }),
	).toHaveCount(1)
	await period.selectOption('all')
	await expect(visited).toHaveText(['강남구', '중구'])
	await expect(unvisited).toHaveCount(23)
	const names = await unvisited.allTextContents()
	expect(names).toEqual(
		[...new Set(names)].sort((a, b) => a.localeCompare(b, 'ko')),
	)
	expect(names).not.toContain('중구')
	expect(names).not.toContain('강남구')
	await expect(seoulRate).toHaveJSProperty('value', 8)
	await seoulPanel.toggle.evaluate(el => el.scrollIntoView({ block: 'start' }))
	await page.screenshot({
		path: `/tmp/baro-stats-districts-${testInfo.project.name}.png`,
	})

	await busanPanel.toggle.click()
	await expect(seoulPanel.toggle).toHaveAttribute('aria-expanded', 'false')
	await expect(seoulPanel.panel).toBeHidden()
	await expect(busanPanel.visited.getByRole('listitem')).toHaveText(['중구'])
	await period.selectOption('current')
	await expect(busanPanel.panel).toContainText('방문한 시군구가 없어요.')
	await expect(busanPanel.visited).toHaveCount(0)
	await expect(busanPanel.unvisited.getByRole('listitem')).toHaveCount(16)
	await expect(
		busanPanel.unvisited.getByText('중구', { exact: true }),
	).toHaveCount(1)
	await busanPanel.toggle.click()
	await expect(busanPanel.toggle).toHaveAttribute('aria-expanded', 'false')
	await expect(busanPanel.panel).toBeHidden()
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()
	expect(await sourceRaw(page)).toEqual(raw)
})

test('방문한 서울 중구와 미방문 부산 중구를 통계에서 선택하면 각 지역으로 지도가 이동한다', async ({
	context,
	page,
	isMobile,
}) => {
	await freezeToday(page)
	await seed(context, [places[0]])
	await travel(page)
	const raw = await sourceRaw(page)
	const map = page.locator('#travel-map')
	const path = page.getByRole('navigation', { name: '지도 지역 경로' })
	const selected = map.locator('[data-region-order="selected"] path')

	async function checkMap(province: string, id: string) {
		await expect(
			page.getByRole('button', { name: '여행 지도', exact: true }),
		).toHaveAttribute('aria-pressed', 'true')
		await expect(
			path.getByRole('button', { name: `${province} 지도·지역 선택` }),
		).toBeVisible()
		await expect(
			path.getByRole('button', { name: '중구 지도·시군구 선택', exact: true }),
		).toHaveAttribute('aria-current', 'location')
		await expect(map).toHaveAttribute('aria-busy', 'false')
		await expect(map).toBeFocused()
		await expect(selected).toHaveAttribute('data-region-id', id)
		await expect(selected).toBeInViewport({ ratio: 0.8 })
		// A highlighted district on the nationwide map is still visible, but tiny.
		const area = (await map.boundingBox())!
		const region = (await selected.boundingBox())!
		expect(Math.max(region.width, region.height)).toBeGreaterThan(
			Math.min(area.width, area.height) / 4,
		)
		expect(await sourceRaw(page)).toEqual(raw)
	}

	const fromMap = await openStats(page)
	const seoulPanel = districtPanel(fromMap.dialog, '서울특별시')
	await seoulPanel.toggle.click()
	const visited = seoulPanel.visited.getByRole('button', {
		name: '서울특별시 중구 지도에서 보기',
		exact: true,
	})
	if (isMobile) await visited.tap()
	else await visited.press('Enter')
	await expect(fromMap.dialog).toBeHidden()
	await checkMap('서울특별시', '11020')

	await page.getByRole('button', { name: '타임라인', exact: true }).click()
	const fromTimeline = await openStats(page)
	const busanPanel = districtPanel(fromTimeline.dialog, '부산광역시')
	await busanPanel.toggle.click()
	const unvisited = busanPanel.unvisited.getByRole('button', {
		name: '부산광역시 중구 지도에서 보기',
		exact: true,
	})
	if (isMobile) await unvisited.tap()
	else await unvisited.press('Space')
	await expect(fromTimeline.dialog).toBeHidden()
	await expect(page.getByRole('region', { name: '방문 타임라인' })).toBeHidden()
	await checkMap('부산광역시', '21010')
})

test('통계에서 같은 시군구를 다시 선택하면 지도를 맞추고 마커 숨김을 유지한다', async ({
	context,
	page,
}) => {
	// Leaflet uses Date.now() to finish the animated flight, so keep time moving.
	await page.clock.install({ time: new Date(`${today}T12:00:00+09:00`) })
	await page.emulateMedia({ reducedMotion: 'no-preference' })
	await seed(context, [places[2]])
	await travel(page)
	const map = page.locator('#travel-map')
	const markerToggle = page.getByRole('button', { name: '여행 장소 마커 표시' })
	await markerToggle.click()
	const boundary = map.locator('[data-region-order="selected"] path')
	async function goToSokcho() {
		const { dialog } = await openStats(page)
		const gangwon = districtPanel(dialog, '강원특별자치도')
		await gangwon.toggle.click()
		await gangwon.visited
			.getByRole('button', { name: '강원특별자치도 속초시 지도에서 보기' })
			.click()
		await expect(dialog).toBeHidden()
		await expect(map).toHaveAttribute('aria-busy', 'false')
		await expect(boundary).toHaveAttribute('data-region-id', '32060')
		await expect(markerToggle).toHaveAttribute('aria-pressed', 'false')
	}
	await goToSokcho()
	const fitted = (await boundary.boundingBox())!
	await page
		.getByRole('button', { name: '여행 지도 확대', exact: true })
		.click()
	await expect
		.poll(async () => (await boundary.boundingBox())!.width)
		.toBeGreaterThan(fitted.width * 1.1)
	await goToSokcho()
	const restored = (await boundary.boundingBox())!
	expect(Math.abs(restored.width - fitted.width)).toBeLessThan(3)
	expect(Math.abs(restored.x - fitted.x)).toBeLessThan(3)
	expect(Math.abs(restored.y - fitted.y)).toBeLessThan(3)
})

test('320px에서 키보드로 방문을 마친 세종과 긴 경기 미방문 목록을 열고 닫는다', async ({
	context,
	page,
}) => {
	await freezeToday(page)
	const place: TravelPlace = {
		id: 'stats-sejong',
		name: '세종시 방문',
		address: '세종특별자치시 한누리대로 2130',
		lat: 36.4801,
		lng: 127.289,
		note: '',
		visits: [visit('sejong', today)],
	}
	await seed(context, [place])
	await page.setViewportSize({ width: 320, height: 640 })
	await travel(page)
	const { dialog, period } = await openStats(page)
	const sejong = districtPanel(dialog, '세종특별자치시')
	const gyeonggi = districtPanel(dialog, '경기도')
	await sejong.toggle.press('Enter')
	await expect(sejong.toggle).toBeFocused()
	await expect(sejong.visited.getByRole('listitem')).toHaveText(['세종시'])
	await expect(sejong.unvisited).toHaveCount(0)
	await expect(sejong.panel).toContainText('모든 시군구를 방문했어요.')
	await gyeonggi.toggle.press('Space')
	await expect(sejong.panel).toBeHidden()
	await expect(gyeonggi.unvisited.getByRole('listitem')).toHaveCount(44)
	await expect(gyeonggi.unvisited).toContainText('고양시 일산동구')
	const last = gyeonggi.unvisited.getByRole('listitem').last()
	await last.scrollIntoViewIfNeeded()
	await expect(last).toBeInViewport()
	await expect(period).toBeInViewport()
	expect(
		await gyeonggi.panel.evaluate(el => el.scrollWidth <= el.clientWidth),
	).toBe(true)
	expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(
		true,
	)
	await gyeonggi.toggle.press('Enter')
	await expect(gyeonggi.panel).toBeHidden()
	await expect(gyeonggi.toggle).toBeFocused()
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
		await expect(
			dialog.getByRole('button', { name: / 시군구 보기$/ }),
		).toHaveCount(0)
		release()
		await expect(dialog.getByTestId('travel-stats-places')).toHaveText('1')
		await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('1')
		await period.selectOption('2024')
		await expect(dialog.getByTestId('travel-stats-places')).toHaveText('1')
		await period.selectOption('all')
		await expect(dialog.getByTestId('travel-stats-places')).toHaveText('2')
		await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('1')
		const gangwon = districtPanel(dialog, '강원특별자치도')
		await gangwon.toggle.click()
		await expect(gangwon.visited.getByRole('listitem')).toHaveText(['속초시'])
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
	await expect(
		dialog.getByRole('button', { name: / 시군구 보기$/ }),
	).toHaveCount(0)
	failing = false
	await dialog
		.getByRole('button', { name: '지역 다시 불러오기', exact: true })
		.click()
	await expect(dialog.getByTestId('travel-stats-districts')).toHaveText('1')
	await expect(period).toHaveValue('2025')
	await expect(dialog.getByRole('meter')).toHaveCount(17)
	const restored = districtPanel(dialog, '부산광역시')
	await restored.toggle.click()
	await expect(restored.visited.getByRole('listitem')).toHaveText(['중구'])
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

test('좁은 화면에서 긴 지역명과 여러 방문일이 있어도 저장 버튼이 보이고 개별 삭제를 취소해도 초안을 유지한다', async ({
	context,
	page,
	isMobile,
}) => {
	await freezeToday(page)
	await seed(context, [])
	const dates = Array.from(
		{ length: 12 },
		(_, i) => `2024-${String(i + 1).padStart(2, '0')}-15`,
	)
	await seedValue(context, recordKey, {
		version: 2,
		boundaryVersion: manualRecord.boundaryVersion,
		visitedDistrictIds: ['38113'],
		visitedDistrictDates: { '38113': dates },
	})
	if (isMobile) await page.setViewportSize({ width: 320, height: 568 })
	await travel(page)
	await selectDistrict(page, '경상남도', '창원시 마산합포구')
	const original = await sourceRaw(page)
	const { dialog, save, date, cancel } = await openVisitDate(
		page,
		'창원시 마산합포구',
		isMobile,
	)
	await expect(save).toBeInViewport({ ratio: 1 })
	const list = dialog.getByRole('list', { name: '기록한 방문일' })
	expect(await list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(
		true,
	)
	await list.getByRole('button', { name: '2024.01.15 수정' }).click()
	await expect(date).toHaveValue('2024-01-15')
	await date.fill('2024-01-16')
	const remove = list.getByRole('button', { name: '2024.02.15 삭제' })
	await remove.click()
	await expect(
		dialog.getByRole('button', { name: '삭제', exact: true }),
	).toBeVisible()
	await expect(cancel).toBeFocused()
	await cancel.click()
	await expect(remove).toBeFocused()
	await expect(remove).toBeInViewport()
	await expect(date).toHaveValue('2024-01-16')
	await expect(save).toBeInViewport({ ratio: 1 })
	await cancel.click()
	await expect(dialog).toBeHidden()
	expect(await sourceRaw(page)).toEqual(original)
})
