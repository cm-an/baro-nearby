import {
	test,
	expect,
	seed,
	seedAccount,
	apiPrefix,
	json,
	travel,
	stored,
	holdWrites,
	origin,
	placeKey,
} from './fixtures'
import type { BrowserContext, Page } from '@playwright/test'
import type { TravelPlace } from '../../src/features/nearby/model/travelPlaces'

const groupsKey = 'baro.travel-groups.v1'
type Group = {
	id: string
	name: string
	startDate: string
	endDate: string
	placeIds: string[]
}
type GroupStorage = { version: number; items: Group[] }
const group: Group = {
	id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
	name: '겨울 여행',
	startDate: '2026-12-10',
	endDate: '2026-12-12',
	placeIds: ['group-place-a', 'group-place-b'],
}
const places: TravelPlace[] = [
	{
		id: 'group-place-a',
		name: '여행 회귀 장소 A',
		address: '서울 중구 세종대로 110',
		lat: 37.5663,
		lng: 126.9779,
		note: '유지할 장소 메모',
		visits: [
			{ id: 'visit-start', date: '2026-12-10', note: '기간 첫날' },
			{ id: 'visit-end', date: '2026-12-12', note: '기간 마지막 날' },
			{ id: 'visit-before', date: '2026-12-09', note: '기간 밖 방문' },
			{
				id: 'visit-hidden',
				date: '2026-12-11',
				note: '타임라인에서 숨긴 방문',
				inTimeline: false,
			},
		],
	},
	{
		id: 'group-place-b',
		name: '날짜 없는 여행 장소 B',
		address: '강원 속초시 중앙로 183',
		lat: 38.207,
		lng: 128.5918,
		note: '',
	},
	{
		id: 'group-place-c',
		name: '다른 여행 장소 C',
		address: '부산 중구 중앙대로 100',
		lat: 35.104,
		lng: 129.036,
		note: '',
		visits: [{ id: 'visit-other', date: '2026-12-11', note: '다른 여행' }],
	},
]

async function seedGroups(
	context: BrowserContext,
	items: Group[] = [],
	raw?: string,
) {
	await seed(context, places)
	await context.addInitScript(
		({ base, key, value }) => {
			if (
				location.origin !== base ||
				localStorage.getItem('baro.browser-groups-fixture.v1')
			)
				return
			localStorage.setItem(key, value)
			localStorage.setItem('baro.browser-groups-fixture.v1', '1')
		},
		{
			base: origin,
			key: groupsKey,
			value: raw ?? JSON.stringify({ version: 1, items }),
		},
	)
}

async function manager(page: Page) {
	await page
		.getByRole('region', { name: '대한민국 여행 지도', exact: true })
		.getByRole('button', { name: '여행 묶음 관리', exact: true })
		.click()
	const dialog = page.getByRole('dialog', { name: '여행 묶음', exact: true })
	await expect(dialog).toBeVisible()
	return dialog
}
async function closeManager(page: Page) {
	const dialog = page.getByRole('dialog', { name: '여행 묶음', exact: true })
	if (await dialog.isVisible())
		await dialog
			.getByRole('button', { name: '여행 묶음 닫기', exact: true })
			.click()
}
async function newGroup(page: Page, name: string) {
	const dialog = await manager(page)
	await dialog
		.getByRole('button', { name: '새 여행 만들기', exact: true })
		.click()
	await dialog.getByLabel('여행 이름', { exact: true }).fill(name)
	await dialog.getByLabel('시작일', { exact: true }).fill('2026-12-10')
	await dialog.getByLabel('종료일', { exact: true }).fill('2026-12-12')
	return dialog
}
async function selectGroup(page: Page, id: string) {
	const dialog = await manager(page)
	await dialog
		.getByRole('combobox', { name: '여행 묶음 선택', exact: true })
		.selectOption(id)
	await closeManager(page)
}
const marker = (page: Page, name: string) =>
	page.getByRole('button', { name: `${name} 여행 장소 요약 보기`, exact: true })
const sourceRaw = (page: Page) =>
	page.evaluate(key => localStorage.getItem(key), placeKey)

// Every browser context uses virtual records. The fixture blocks real account APIs.
test('여행을 만들어 장소를 묶으면 지도와 기간 내 타임라인에만 반영하고 원본 방문을 보존한다', async ({
	context,
	page,
}) => {
	await seedGroups(context)
	await travel(page)
	const original = await sourceRaw(page)
	const dialog = await newGroup(page, group.name)
	await dialog
		.getByRole('checkbox', {
			name: `${places[0].name} 여행에 포함`,
			exact: true,
		})
		.check()
	await dialog
		.getByRole('checkbox', {
			name: `${places[1].name} 여행에 포함`,
			exact: true,
		})
		.check()
	await page.screenshot({
		path: `/tmp/baro-travel-groups-editor-${test.info().project.name}.png`,
	})
	await dialog.getByRole('button', { name: '여행 만들기', exact: true }).click()
	await expect
		.poll(
			async () => (await stored<GroupStorage>(page, groupsKey)).items.length,
		)
		.toBe(1)
	const saved = (await stored<GroupStorage>(page, groupsKey)).items[0]
	expect(saved).toMatchObject({
		name: group.name,
		startDate: group.startDate,
		endDate: group.endDate,
		placeIds: group.placeIds,
	})
	await closeManager(page)
	await selectGroup(page, saved.id)
	await expect(marker(page, places[0].name)).toBeVisible()
	await expect(marker(page, places[1].name)).toBeVisible()
	await expect(marker(page, places[2].name)).toHaveCount(0)
	await page.getByRole('button', { name: '타임라인', exact: true }).click()
	const timeline = page.getByRole('region', {
		name: '방문 타임라인',
		exact: true,
	})
	await expect(
		timeline.getByRole('button', {
			name: `${places[0].name} 2026-12-10 방문 지도에서 보기`,
			exact: true,
		}),
	).toBeVisible()
	await expect(
		timeline.getByRole('button', {
			name: `${places[0].name} 2026-12-12 방문 지도에서 보기`,
			exact: true,
		}),
	).toBeVisible()
	await expect(timeline).not.toContainText('기간 밖 방문')
	await expect(timeline).not.toContainText('타임라인에서 숨긴 방문')
	await expect(
		timeline.getByRole('button', {
			name: `${places[2].name} 2026-12-11 방문 지도에서 보기`,
			exact: true,
		}),
	).toHaveCount(0)
	expect(await sourceRaw(page)).toBe(original)
	await page.getByRole('button', { name: '여행 지도', exact: true }).click()
	await selectGroup(page, '')
	await expect(marker(page, places[2].name)).toBeVisible()
	await page.reload()
	await expect(marker(page, places[0].name)).toBeVisible()
	expect(await sourceRaw(page)).toBe(original)
})

test('여행 선택 후 새 장소를 추가하면 선택 여행에 연결하고 입력한 방문 날짜를 유지한다', async ({
	context,
	page,
}) => {
	await seedGroups(context, [group])
	await page.goto('/e2e-travel-groups.html')
	await expect(
		page.getByRole('button', { name: '여행 장소 기록 열기', exact: true }),
	).toBeEnabled()
	await selectGroup(page, group.id)
	await page
		.getByRole('button', { name: '여행 장소 기록 열기', exact: true })
		.click()
	await page
		.getByRole('dialog')
		.getByRole('button', { name: '주소·메모 추가', exact: true })
		.click()
	await expect(
		page.getByRole('combobox', { name: '여행 묶음', exact: true }),
	).toHaveValue(group.id)
	await page
		.getByRole('searchbox', { name: '주소 검색', exact: true })
		.fill('새 회귀 숙소')
	await page
		.getByRole('dialog')
		.getByRole('button', { name: '검색', exact: true })
		.click()
	await page.locator('.location-candidates').getByRole('button').click()
	await page.getByLabel('방문 날짜 (선택)', { exact: true }).fill('2026-12-11')
	await page
		.getByRole('checkbox', { name: '타임라인에 추가', exact: true })
		.check()
	await page
		.getByRole('button', { name: '저장하고 지도에서 보기', exact: true })
		.click()
	await expect
		.poll(
			async () =>
				(await stored<{ items: TravelPlace[] }>(page, placeKey)).items.length,
		)
		.toBe(4)
	const added = (
		await stored<{ items: TravelPlace[] }>(page, placeKey)
	).items.find(p => p.name === '새 회귀 숙소')!
	expect(added.visits?.[0]).toMatchObject({
		date: '2026-12-11',
		inTimeline: true,
	})
	await expect
		.poll(async () =>
			(await stored<GroupStorage>(page, groupsKey)).items[0].placeIds.includes(
				added.id,
			),
		)
		.toBe(true)
	await expect(marker(page, '새 회귀 숙소')).toBeVisible()
})

test('두 탭에서 동시에 여행을 만들어도 Web Locks 아래 서로의 묶음과 장소를 보존한다', async ({
	context,
	page,
}) => {
	await seedGroups(context)
	const other = await context.newPage()
	await Promise.all([travel(page), travel(other)])
	const original = await sourceRaw(page)
	const [a, b] = await Promise.all([
		newGroup(page, '첫 번째 여행'),
		newGroup(other, '두 번째 여행'),
	])
	const gate = await holdWrites(page, groupsKey)
	try {
		await Promise.all(
			[a, b].map(dialog =>
				dialog
					.getByRole('button', { name: '여행 만들기', exact: true })
					.click(),
			),
		)
		await gate.pending(2)
	} finally {
		await gate.release()
	}
	await expect
		.poll(async () =>
			(await stored<GroupStorage>(page, groupsKey)).items
				.map(g => g.name)
				.sort(),
		)
		.toEqual(['두 번째 여행', '첫 번째 여행'])
	expect(await sourceRaw(page)).toBe(original)
	await closeManager(other)
	const chooser = await manager(other)
	await expect(
		chooser
			.getByRole('combobox', { name: '여행 묶음 선택', exact: true })
			.locator('option'),
	).toHaveCount(3)
	await other.close()
})

test('잘못된 여행 기간은 저장하지 않고 모바일 좁은 화면에서도 입력과 Escape 초점을 유지한다', async ({
	context,
	page,
	isMobile,
}) => {
	await seedGroups(context)
	if (isMobile) await page.setViewportSize({ width: 320, height: 568 })
	await travel(page)
	const dialog = await newGroup(page, '기간 확인 여행')
	await dialog.getByLabel('종료일', { exact: true }).fill('2026-12-09')
	await dialog.getByRole('button', { name: '여행 만들기', exact: true }).click()
	await expect(dialog.getByRole('alert')).toBeVisible()
	expect((await stored<GroupStorage>(page, groupsKey)).items).toEqual([])
	await expect(dialog.getByLabel('여행 이름', { exact: true })).toHaveValue(
		'기간 확인 여행',
	)
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true)
	await dialog.press('Escape')
	await expect(dialog).toBeHidden()
	await expect(
		page
			.getByRole('region', { name: '대한민국 여행 지도', exact: true })
			.getByRole('button', { name: '여행 묶음 관리', exact: true }),
	).toBeFocused()
})

test('여행에서 장소를 빼거나 묶음만 삭제해도 다른 여행과 장소·방문 원문을 보존한다', async ({
	context,
	page,
}) => {
	const second = {
		...group,
		id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
		name: '다음 여행',
	}
	await seedGroups(context, [group, second])
	await travel(page)
	const original = await sourceRaw(page)
	const dialog = await manager(page)
	await dialog
		.getByRole('button', { name: `${group.name} 수정`, exact: true })
		.click()
	await dialog
		.getByRole('checkbox', {
			name: `${places[0].name} 여행에 포함`,
			exact: true,
		})
		.uncheck()
	await dialog.getByRole('button', { name: '여행 수정', exact: true }).click()
	await expect
		.poll(
			async () =>
				(await stored<GroupStorage>(page, groupsKey)).items[0].placeIds,
		)
		.toEqual([places[1].id])
	await closeManager(page)
	await expect(marker(page, places[0].name)).toHaveCount(0)
	await expect(marker(page, places[1].name)).toBeVisible()
	const deletion = await manager(page)
	await deletion
		.getByRole('button', { name: `${group.name} 삭제`, exact: true })
		.click()
	await deletion
		.getByRole('region', { name: '여행 묶음 삭제 확인', exact: true })
		.getByRole('button', { name: '묶음만 삭제', exact: true })
		.click()
	await expect
		.poll(
			async () => (await stored<GroupStorage>(page, groupsKey)).items.length,
		)
		.toBe(1)
	expect((await stored<GroupStorage>(page, groupsKey)).items[0]).toEqual(second)
	expect(await sourceRaw(page)).toBe(original)
	await closeManager(page)
	await expect(marker(page, places[2].name)).toBeVisible()
	await selectGroup(page, second.id)
	await expect(marker(page, places[0].name)).toBeVisible()
	expect(await sourceRaw(page)).toBe(original)
})

test('여행 묶음 저장 공간이 부족하면 기기 원문을 보존하고 메모리 유지 안내를 표시한다', async ({
	context,
	page,
}) => {
	await seedGroups(context)
	await travel(page)
	const original = await page.evaluate(
		key => localStorage.getItem(key),
		groupsKey,
	)
	await page.evaluate(key => {
		const write = Storage.prototype.setItem
		Storage.prototype.setItem = function (name, value) {
			if (name === key)
				throw new DOMException('Browser fixture quota', 'QuotaExceededError')
			return write.call(this, name, value)
		}
	}, groupsKey)
	const dialog = await newGroup(page, '이번 방문의 여행')
	await dialog.getByRole('button', { name: '여행 만들기', exact: true }).click()
	await expect(
		page
			.getByRole('status')
			.filter({ hasText: '이번 방문에서만 기록이 유지돼요.' }),
	).toBeVisible()
	expect(await page.evaluate(key => localStorage.getItem(key), groupsKey)).toBe(
		original,
	)
	const again = await manager(page)
	await expect(
		again
			.getByRole('combobox', { name: '여행 묶음 선택', exact: true })
			.getByRole('option', { name: '이번 방문의 여행', exact: true }),
	).toHaveCount(1)
	expect(await page.evaluate(key => localStorage.getItem(key), groupsKey)).toBe(
		original,
	)
})

test('손상된 여행 묶음 원본은 읽기 전용으로 안내하고 새 기록으로 덮어쓰지 않는다', async ({
	context,
	page,
}) => {
	const damaged = '{broken-travel-groups-source'
	await seedGroups(context, [], damaged)
	await travel(page)
	const dialog = await manager(page)
	await expect(
		dialog.getByText(
			'여행 묶음 원본을 확인하지 못했어요. 원본을 보존하기 위해 읽기 전용으로 표시해요.',
			{ exact: true },
		),
	).toBeVisible()
	await expect(
		dialog.getByRole('button', { name: '새 여행 만들기', exact: true }),
	).toBeDisabled()
	expect(await page.evaluate(key => localStorage.getItem(key), groupsKey)).toBe(
		damaged,
	)
	await dialog.press('Escape')
	await page.reload()
	await manager(page)
	expect(await page.evaluate(key => localStorage.getItem(key), groupsKey)).toBe(
		damaged,
	)
})

async function accountGroups(
	context: BrowserContext,
	supported = true,
	initialGroups: Group[] = [],
) {
	const owner = await seedAccount(context)
	const state = { groups: structuredClone(initialGroups), revision: 0 }
	const accountPlaces = new Map<string, TravelPlace>()
	const placePosts: TravelPlace[] = []
	let failNextPut = false
	const writes: unknown[] = []
	await context.route(apiPrefix + '/nearby-profile', route =>
		json(route, {
			data: {
				version: 1,
				revision: 0,
				favorites: [],
				locations: [],
				imports: [],
			},
		}),
	)
	await context.route(apiPrefix + '/travel-snapshot?**', route =>
		json(route, {
			data: {
				places: [...accountPlaces.values()].map(p => ({
					...p,
					visits: p.visits || [],
				})),
				regions: [],
			},
			pagination: { total: accountPlaces.size, offset: 0, limit: 50 },
		}),
	)
	await context.route(apiPrefix + '/places', route => {
		expect(route.request().method()).toBe('POST')
		const place = route.request().postDataJSON() as TravelPlace
		placePosts.push(place)
		accountPlaces.set(place.id, place)
		return json(route, { data: place })
	})
	await context.route(apiPrefix + '/places/*/visits', route => {
		expect(route.request().method()).toBe('GET')
		return json(route, { data: [] })
	})
	await context.route(apiPrefix + '/travel-groups', route => {
		if (!supported)
			return json(
				route,
				{ error: { code: 'NOT_FOUND', message: '아직 지원하지 않는 API' } },
				404,
			)
		if (route.request().method() === 'PUT') {
			const body = route.request().postDataJSON()
			writes.push(body)
			if (failNextPut) {
				failNextPut = false
				return json(
					route,
					{
						error: {
							code: 'TEST_GROUP_FAILURE',
							message: '묶음 저장 중단 (모의 오류)',
						},
					},
					503,
				)
			}
			if (body.expectedRevision !== state.revision)
				return json(
					route,
					{
						error: {
							code: 'REVISION_CONFLICT',
							message: '다른 기기에서 수정했어요.',
						},
					},
					409,
				)
			state.groups = structuredClone(body.groups)
			state.revision++
		}
		return json(route, { data: state })
	})
	return {
		owner,
		state,
		writes,
		placePosts,
		accountPlaces,
		failNextGroupPut: () => {
			failNextPut = true
		},
	}
}

test('로그인한 여행 묶음은 계정 revision으로 저장하고 다른 탭에서 최신 조회로 이어 본다', async ({
	context,
	page,
}) => {
	const account = await accountGroups(context)
	const other = await context.newPage()
	await Promise.all([travel(page), travel(other)])
	const otherManager = await manager(other)
	await expect(
		otherManager.getByRole('button', { name: '새 여행 만들기', exact: true }),
	).toBeEnabled()
	const dialog = await newGroup(page, '계정에 보관한 여행')
	await dialog.getByRole('button', { name: '여행 만들기', exact: true }).click()
	await expect.poll(() => account.state.revision).toBe(1)
	expect(account.writes).toHaveLength(1)
	expect(account.state.groups[0].name).toBe('계정에 보관한 여행')
	await other.evaluate(() => window.dispatchEvent(new Event('focus')))
	await expect(
		otherManager
			.getByRole('combobox', { name: '여행 묶음 선택', exact: true })
			.getByRole('option', { name: '계정에 보관한 여행', exact: true }),
	).toHaveCount(1)
	expect(
		await page.evaluate(key => localStorage.getItem(key), groupsKey),
	).toBeNull()
	await page.reload()
	const reloaded = await manager(page)
	await expect(
		reloaded
			.getByRole('combobox', { name: '여행 묶음 선택', exact: true })
			.getByRole('option', { name: '계정에 보관한 여행', exact: true }),
	).toHaveCount(1)
	expect(
		await page.evaluate(() => !!localStorage.getItem('baro.auth.v1')),
	).toBe(true)
	expect(account.writes).toHaveLength(1)
	await other.close()
})

test('계정 서버가 여행 묶음을 지원하지 않으면 준비 안내와 읽기 잠금을 유지한다', async ({
	context,
	page,
}) => {
	const account = await accountGroups(context, false)
	await travel(page)
	const dialog = await manager(page)
	await expect(
		dialog.getByRole('button', { name: '새 여행 만들기', exact: true }),
	).toBeDisabled()
	await expect(dialog.getByRole('status')).toContainText(/준비|업데이트|지원/)
	expect(account.writes).toHaveLength(0)
	expect(
		await page.evaluate(key => localStorage.getItem(key), groupsKey),
	).toBeNull()
})

test('새 장소 저장 뒤 묶음 연결만 실패하면 현재 여행을 확인해 다시 연결하고 장소를 재생성하지 않는다', async ({
	context,
	page,
}) => {
	await seedGroups(context, [group])
	const account = await accountGroups(context, true, [
		{ ...group, placeIds: [] },
	])
	await page.goto('/e2e-travel-groups.html')
	await expect(
		page.getByRole('button', { name: '여행 장소 기록 열기', exact: true }),
	).toBeEnabled()
	const originalPlaces = await sourceRaw(page)
	const originalGroups = await page.evaluate(
		key => localStorage.getItem(key),
		groupsKey,
	)
	await selectGroup(page, group.id)
	await page
		.getByRole('button', { name: '여행 장소 기록 열기', exact: true })
		.click()
	await page
		.getByRole('dialog')
		.getByRole('button', { name: '주소·메모 추가', exact: true })
		.click()
	await page
		.getByRole('searchbox', { name: '주소 검색', exact: true })
		.fill('연결 재시도 숙소')
	await page
		.getByRole('dialog')
		.getByRole('button', { name: '검색', exact: true })
		.click()
	await page.locator('.location-candidates').getByRole('button').click()
	account.failNextGroupPut()
	await page
		.getByRole('button', { name: '저장하고 지도에서 보기', exact: true })
		.click()
	const warning = page
		.getByRole('status')
		.filter({ hasText: '장소는 저장했지만' })
	await expect(warning).toContainText('묶음 저장 중단')
	expect(account.placePosts).toHaveLength(1)
	expect(account.accountPlaces.size).toBe(1)
	const place = account.placePosts[0]
	expect(account.state.groups[0].placeIds).toEqual([])
	account.state.groups[0] = {
		...account.state.groups[0],
		name: '최신 이름의 겨울 여행',
		startDate: '2026-12-09',
	}
	account.state.revision++
	await warning
		.getByRole('button', { name: '여행 묶음 동기화', exact: true })
		.click()
	await expect(warning).toContainText(
		'연결할 여행: 최신 이름의 겨울 여행 (2026-12-09 ~ 2026-12-12)',
	)
	await expect(
		warning.getByRole('button', { name: '묶음 연결 다시 시도', exact: true }),
	).toBeEnabled()
	await warning
		.getByRole('button', { name: '묶음 연결 다시 시도', exact: true })
		.click()
	await expect(warning).toHaveCount(0)
	await expect.poll(() => account.state.groups[0].placeIds).toEqual([place.id])
	expect(account.placePosts).toHaveLength(1)
	expect(account.accountPlaces.size).toBe(1)
	expect(account.state.groups[0].name).toBe('최신 이름의 겨울 여행')
	expect(await sourceRaw(page)).toBe(originalPlaces)
	expect(await page.evaluate(key => localStorage.getItem(key), groupsKey)).toBe(
		originalGroups,
	)
	await expect(marker(page, '연결 재시도 숙소')).toBeVisible()
})
