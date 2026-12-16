import {
	test,
	expect,
	apiPrefix,
	fixturePlaces,
	seed,
	seedAccount,
	travel,
	selectDistrict,
	editPlace,
	stored,
	holdWrites,
	placeKey,
	recordKey,
	locationsKey,
	json,
} from './fixtures'
import type { Locator, Request } from '@playwright/test'
import type { TravelRecord } from '../../src/features/nearby/model/travel'

type Places = { items: { id: string; name: string; note: string }[] }

test('두 탭의 방문 등록·해제를 실제 Web Locks 경합에서도 모두 보존한다', async ({
	context,
	page,
	isMobile,
}) => {
	await page.clock.setFixedTime(new Date(2026, 11, 14, 12))
	await seed(context, [])
	const other = await context.newPage()
	await Promise.all([travel(page), travel(other)])
	await selectDistrict(page, '서울특별시', '노원구')
	await selectDistrict(other, '강원특별자치도', '속초시')
	const panel = { name: '여행 지역과 방문 기록', exact: true }
	if (isMobile)
		for (const p of [page, other])
			await p
				.getByRole('region', panel)
				.getByRole('button', { name: /방문 기록 펼치기$/ })
				.click()
	const a = page.getByRole('region', panel).getByRole('checkbox')
	const b = other.getByRole('region', panel).getByRole('checkbox')
	for (const expected of [['11110', '32060'], []]) {
		const gate = await holdWrites(page, recordKey)
		try {
			await Promise.all([a.click(), b.click()])
			await gate.pending(2)
		} finally {
			await gate.release()
		}
		await expect
			.poll(async () =>
				(await stored<TravelRecord>(page, recordKey)).visitedDistrictIds.sort(),
			)
			.toEqual(expected)
		expect(
			(await stored<TravelRecord>(page, recordKey)).visitedDistrictDates ?? {},
		).toEqual(Object.fromEntries(expected.map(id => [id, '2026-12-14'])))
		await expect(a).toBeChecked({ checked: expected.length > 0 })
		await expect(b).toBeChecked({ checked: expected.length > 0 })
	}
	await other.close()
})

test('두 탭이 서로 다른 장소를 동시에 수정해도 상대 변경을 덮어쓰지 않는다', async ({
	context,
	page,
}) => {
	await seed(context)
	const other = await context.newPage()
	await Promise.all([travel(page), travel(other)])
	await Promise.all([
		editPlace(page, '회귀 장소 A'),
		editPlace(other, '회귀 장소 B'),
	])
	await page.getByLabel('내 메모 (선택)', { exact: true }).fill('A 탭 수정')
	await other.getByLabel('내 메모 (선택)', { exact: true }).fill('B 탭 수정')
	const gate = await holdWrites(page, placeKey)
	try {
		await Promise.all(
			[page, other].map(p =>
				p
					.getByRole('button', { name: '저장하고 지도에서 보기', exact: true })
					.click(),
			),
		)
		await gate.pending(2)
	} finally {
		await gate.release()
	}
	await expect
		.poll(async () =>
			(await stored<Places>(page, placeKey)).items.map(p => p.note),
		)
		.toEqual(['A 탭 수정', 'B 탭 수정'])
	await page.reload()
	await page
		.getByRole('button', { name: '여행 장소 기록 열기', exact: true })
		.click()
	await expect(page.getByRole('dialog')).toContainText('A 탭 수정')
	await expect(page.getByRole('dialog')).toContainText('B 탭 수정')
	await other.close()
})

test('열린 편집 폼은 다른 탭의 필드 변경을 보존하고 삭제한 장소를 되살리지 않는다', async ({
	context,
	page,
}) => {
	await seed(context)
	const other = await context.newPage()
	await Promise.all([travel(page), travel(other)])
	await Promise.all([
		editPlace(page, '회귀 장소 A'),
		editPlace(other, '회귀 장소 A'),
	])
	await other.evaluate(key => {
		document.documentElement.dataset.e2eStorageEvents = '0'
		window.addEventListener('storage', event => {
			if (event.key === key)
				document.documentElement.dataset.e2eStorageEvents = String(
					Number(document.documentElement.dataset.e2eStorageEvents) + 1,
				)
		})
	}, placeKey)
	await page
		.getByLabel('장소 이름 (선택)', { exact: true })
		.fill('A 탭 이름 수정')
	await other
		.getByLabel('내 메모 (선택)', { exact: true })
		.fill('B 탭 메모 수정')
	await page
		.getByRole('button', { name: '저장하고 지도에서 보기', exact: true })
		.click()
	await expect
		.poll(() => other.locator('html').getAttribute('data-e2e-storage-events'))
		.toBe('1')
	await other
		.getByRole('button', { name: '저장하고 지도에서 보기', exact: true })
		.click()
	await expect
		.poll(async () => (await stored<Places>(page, placeKey)).items[0])
		.toMatchObject({ name: 'A 탭 이름 수정', note: 'B 탭 메모 수정' })
	await page
		.getByRole('button', { name: '여행 장소 기록 열기', exact: true })
		.click()
	await page
		.getByRole('button', {
			name: 'A 탭 이름 수정 여행 장소 상세 보기',
			exact: true,
		})
		.click()
	await editPlace(other, 'A 탭 이름 수정')
	await other
		.getByLabel('내 메모 (선택)', { exact: true })
		.fill('삭제 뒤 남은 입력')
	await page
		.getByRole('button', { name: '이 장소 기록 삭제', exact: true })
		.click()
	await page.getByRole('button', { name: '삭제하기', exact: true }).click()
	await expect
		.poll(async () =>
			(await stored<Places>(other, placeKey)).items.map(p => p.id),
		)
		.toEqual(['browser-b'])
	await expect
		.poll(() => other.locator('html').getAttribute('data-e2e-storage-events'))
		.toBe('2')
	// The dialog title derives from the React store's current item. Its change
	// proves the deletion reached React, not only the browser storage listener.
	await expect(
		other.getByRole('dialog', { name: '주소·메모 추가', exact: true }),
	).toBeVisible()
	await other
		.getByRole('button', { name: '저장하고 지도에서 보기', exact: true })
		.click()
	await expect(other.getByRole('dialog').getByRole('alert')).toHaveText(
		'다른 탭에서 삭제한 장소예요. 목록을 확인해주세요.',
	)
	await expect(other.getByLabel('내 메모 (선택)', { exact: true })).toHaveValue(
		'삭제 뒤 남은 입력',
	)
	expect((await stored<Places>(page, placeKey)).items.map(p => p.id)).toEqual([
		'browser-b',
	])
	await other.close()
})

test('위치 저장 Quota 실패는 성공으로 안내하지 않고 메모리에 보존하며 재시도할 수 있다', async ({
	context,
	page,
}) => {
	await seed(context, [])
	await context.addInitScript(key => {
		let fail = true
		window.addEventListener('baro-e2e-allow-location-writes', () => {
			fail = false
		})
		const write = Storage.prototype.setItem
		Storage.prototype.setItem = function (name, value) {
			if (name === key && fail)
				throw new DOMException('Browser fixture quota', 'QuotaExceededError')
			return write.call(this, name, value)
		}
	}, locationsKey)
	await page.goto('/')
	async function saveLocation(current: string, name: string) {
		await page
			.getByRole('button', { name: `${current} 주변`, exact: true })
			.click()
		await page
			.getByRole('button', { name: '새 위치 저장', exact: true })
			.click()
		await page.getByRole('button', { name: /^현재 검색 위치 사용/ }).click()
		await page
			.getByRole('textbox', { name: '위치 이름', exact: true })
			.fill(name)
		await page
			.getByRole('button', { name: '저장하고 이 위치에서 검색', exact: true })
			.click()
	}
	await saveLocation('서울 시청', '임시 위치')
	const warning = page
		.getByRole('status')
		.filter({ hasText: /이번 방문에서만 (?:기록이 )?유지/ })
	await expect(warning).toBeVisible()
	await expect(warning).not.toContainText('저장했어요')
	expect(await stored(page, locationsKey)).toBeNull()
	await expect(
		page.getByRole('button', { name: '임시 위치 주변', exact: true }),
	).toBeVisible()
	await page.evaluate(() =>
		window.dispatchEvent(new Event('baro-e2e-allow-location-writes')),
	)
	await saveLocation('임시 위치', '정상 위치')
	await expect(
		page.getByRole('status').filter({ hasText: '정상 위치 위치를 저장했어요' }),
	).toBeVisible()
	expect(
		(await stored<{ items: { name: string }[] }>(page, locationsKey)).items.map(
			p => p.name,
		),
	).toEqual(['임시 위치', '정상 위치'])
})

test('다른 탭 로그아웃이 진행 중 계정 요청을 취소하고 기기 화면·캐시를 유지한다', async ({
	context,
	page,
}) => {
	await seed(context, [])
	const owner = await seedAccount(context)
	const profile = {
		data: {
			version: 1,
			revision: 1,
			favorites: [{ type: 'query', query: '계정 전용 검색' }],
			locations: [],
			imports: [],
		},
	}
	let release!: () => void
	const held = new Promise<void>(resolve => {
		release = resolve
	})
	let waiting = false,
		completed = false,
		travelWaiting = false,
		travelCompleted = false
	let holdNearby = false,
		nearbyHeldAt = 0,
		travelHeldAt = 0
	let heldRequest: Request | undefined
	let heldTravelRequest: Request | undefined
	let terminal: 'finished' | 'aborted' | 'failed' | undefined
	let travelTerminal: 'finished' | 'aborted' | 'failed' | undefined
	let deliveryError: unknown
	page.on('requestfinished', request => {
		if (request === heldRequest) terminal = 'finished'
		if (request === heldTravelRequest) travelTerminal = 'finished'
	})
	page.on('requestfailed', request => {
		if (request === heldRequest)
			terminal = request.failure()?.errorText.includes('ERR_ABORTED')
				? 'aborted'
				: 'failed'
		if (request === heldTravelRequest)
			travelTerminal = request.failure()?.errorText.includes('ERR_ABORTED')
				? 'aborted'
				: 'failed'
	})
	await context.route(apiPrefix + '/nearby-profile', async route => {
		if (route.request().method() === 'OPTIONS') return json(route, {})
		// Finish initial account/profile hydration so the map and travel button
		// exist. Only a later manual refresh is held for the cancellation check.
		if (!holdNearby || route.request().frame().page() !== page)
			return json(route, profile)
		heldRequest = route.request()
		waiting = true
		nearbyHeldAt = Date.now()
		await held
		try {
			await json(route, profile)
		} catch (error) {
			deliveryError = error
		} finally {
			completed = true
		}
	})
	await context.route(apiPrefix + '/travel-snapshot?**', async route => {
		if (route.request().method() === 'OPTIONS') return json(route, {})
		heldTravelRequest = route.request()
		travelWaiting = true
		travelHeldAt = Date.now()
		await held
		try {
			await json(route, {
				data: { places: [], regions: [] },
				pagination: { total: 0, offset: 0, limit: 50 },
			})
		} catch (error) {
			deliveryError = error
		} finally {
			travelCompleted = true
		}
	})
	try {
		await page.goto('/')
		await expect(
			page.getByRole('button', {
				name: '주변 계정 전용 검색 검색',
				exact: true,
			}),
		).toBeVisible()
		const other = await context.newPage()
		await other.goto('/')
		await other
			.getByRole('button', {
				name: '내 계정과 즐겨찾기·저장 위치 동기화',
				exact: true,
			})
			.click()
		const logout = other.getByRole('button', {
			name: '이 기기에서 로그아웃',
			exact: true,
		})
		await expect(logout).toBeEnabled()
		await page
			.getByRole('button', {
				name: '내 계정과 즐겨찾기·저장 위치 동기화',
				exact: true,
			})
			.click()
		holdNearby = true
		await page.getByRole('button', { name: '지금 동기화', exact: true }).click()
		await expect.poll(() => waiting).toBe(true)
		await page
			.getByRole('button', { name: '계정과 동기화 닫기', exact: true })
			.click()
		await page.getByRole('button', { name: '여행', exact: true }).click()
		await expect.poll(() => travelWaiting).toBe(true)
		// Both requests must still be live before logout, well before the API's
		// 20s timeout. A request that timed out cannot satisfy this regression.
		expect(terminal).toBeUndefined()
		expect(travelTerminal).toBeUndefined()
		expect(heldRequest?.failure()).toBeNull()
		expect(heldTravelRequest?.failure()).toBeNull()
		expect(Date.now() - nearbyHeldAt).toBeLessThan(10_000)
		expect(Date.now() - travelHeldAt).toBeLessThan(10_000)
		await expect(logout).toBeEnabled({ timeout: 1_000 })
		await logout.click({ timeout: 2_000 })
		await expect.poll(() => terminal, { timeout: 3_000 }).toBe('aborted')
		await expect.poll(() => travelTerminal, { timeout: 3_000 }).toBe('aborted')
		await expect(
			page.getByRole('button', {
				name: '주변 매장 카카오 로그인 열기',
				exact: true,
			}),
		).toBeVisible()
		release()
		await expect.poll(() => completed).toBe(true)
		await expect.poll(() => travelCompleted).toBe(true)
		expect(
			deliveryError,
			'Unexpected error while releasing the held response',
		).toBeUndefined()
		expect(heldRequest?.failure()?.errorText).toContain('ERR_ABORTED')
		expect(heldTravelRequest?.failure()?.errorText).toContain('ERR_ABORTED')
		// Network termination, pending promise continuations and React rendering
		// must all settle before checking that the old account cannot repopulate.
		await page.evaluate(
			() =>
				new Promise<void>(resolve =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				),
		)
		expect(
			await page.evaluate(
				key => localStorage.getItem(key),
				`baro.travel-account.v1.${owner}`,
			),
		).toBeNull()
		await expect(
			page.getByRole('button', { name: '주변 다이소 검색', exact: true }),
		).toBeVisible()
		await expect(
			page.getByRole('button', {
				name: '주변 계정 전용 검색 검색',
				exact: true,
			}),
		).toHaveCount(0)
		expect(
			await page.evaluate(
				key => localStorage.getItem(key),
				`baro.nearby-account.v1.${owner}`,
			),
		).toBeNull()
		expect(
			await page.evaluate(() => localStorage.getItem('baro.auth.v1')),
		).toBeNull()
		await other.close()
	} finally {
		release()
	}
})

test('51곳을 두 번 일괄 조회하고 두 번째 페이지의 날짜·메모·타임라인 설정을 화면에 유지한다', async ({
	context,
	page,
}) => {
	await seed(context, [])
	const owner = await seedAccount(context)
	const places = Array.from({ length: 51 }, (_, i) => ({
		id: `bulk-${i}`,
		name: `일괄 장소 ${i}`,
		address: '강원특별자치도 속초시 중앙로 183',
		lat: 38.207,
		lng: 128.5918,
		note: i === 50 ? '두 번째 페이지의 장소 메모' : '',
		visits:
			i === 50
				? [
						{
							id: 'bulk-visible',
							date: '2026-12-08',
							note: '공개 방문 메모',
							inTimeline: true,
						},
						{
							id: 'bulk-hidden',
							date: '2026-12-07',
							note: '숨긴 방문 메모',
							inTimeline: false,
						},
					]
				: [],
	}))
	const offsets: number[] = [],
		unexpected: string[] = []
	await context.route(apiPrefix + '/**', async route => {
		const request = route.request(),
			url = new URL(request.url())
		if (request.method() === 'OPTIONS') return json(route, {})
		if (url.pathname.endsWith('/travel-groups') && request.method() === 'GET')
			return json(route, { data: { groups: [], revision: 0 } })
		if (url.pathname.endsWith('/nearby-profile'))
			return json(route, {
				data: {
					version: 1,
					revision: 0,
					favorites: [],
					locations: [],
					imports: [],
				},
			})
		if (
			url.pathname.endsWith('/travel-snapshot') &&
			request.method() === 'GET'
		) {
			const offset = Number(url.searchParams.get('offset'))
			expect(url.searchParams.get('limit')).toBe('50')
			offsets.push(offset)
			return json(route, {
				data: {
					places: places.slice(offset, offset + 50),
					regions: [{ regionId: '32060', visited: true, color: 'red' }],
				},
				pagination: { total: 51, offset, limit: 50 },
			})
		}
		unexpected.push(request.method() + ' ' + url.pathname)
		return json(route, { error: { code: 'UNEXPECTED_TEST_ROUTE' } }, 500)
	})
	await travel(page)
	const key = `baro.travel-account.v1.${owner}`
	await expect
		.poll(
			async () =>
				(await stored<{ items: unknown[] } | null>(page, key))?.items.length,
		)
		.toBe(51)
	await page
		.getByRole('button', { name: '여행 장소 기록 열기', exact: true })
		.click()
	await page
		.getByRole('button', {
			name: '일괄 장소 50 여행 장소 상세 보기',
			exact: true,
		})
		.click()
	await expect(
		page.getByRole('region', { name: '여행 장소 메모', exact: true }),
	).toHaveText('내 메모두 번째 페이지의 장소 메모')
	const visits = page.getByRole('region', { name: '방문 기록', exact: true })
	await expect(visits.locator('time[datetime="2026-12-08"]')).toBeVisible()
	await expect(visits.locator('time[datetime="2026-12-07"]')).toBeVisible()
	await expect(
		visits.getByText('공개 방문 메모', { exact: true }),
	).toBeVisible()
	await expect(
		visits.getByText('숨긴 방문 메모', { exact: true }),
	).toBeVisible()
	await expect(
		visits.getByText('타임라인에서 숨김', { exact: true }),
	).toBeVisible()
	await page
		.getByRole('button', { name: '일괄 장소 50 닫기', exact: true })
		.click()
	await page.getByRole('button', { name: '타임라인', exact: true }).click()
	const timeline = page.getByRole('region', {
		name: '방문 타임라인',
		exact: true,
	})
	await expect(
		timeline.getByRole('button', {
			name: '일괄 장소 50 2026-12-08 방문 지도에서 보기',
			exact: true,
		}),
	).toBeVisible()
	await expect(
		timeline.getByText('공개 방문 메모', { exact: true }),
	).toBeVisible()
	await expect(
		timeline.getByText('숨긴 방문 메모', { exact: true }),
	).toHaveCount(0)
	expect(offsets).toEqual([0, 50])
	expect(unexpected).toEqual([])
	expect(await stored(page, placeKey)).toEqual({ version: 1, items: [] })
})

test('지역 경로 선택과 모바일 드로어 키보드 조작을 유지한다', async ({
	context,
	page,
	isMobile,
}) => {
	await seed(context, [])
	await travel(page)
	await selectDistrict(page, '강원특별자치도', '속초시')
	if (isMobile) {
		const toggle = page.locator('.travel-drawer-toggle')
		await toggle.focus()
		await toggle.press('ArrowUp')
		await expect(toggle).toHaveAttribute('aria-expanded', 'true')
		await page
			.getByRole('button', { name: '속초시 방문 기록 접기', exact: true })
			.press('Escape')
		await expect(toggle).toHaveAttribute('aria-expanded', 'false')
		await expect(toggle).toBeFocused()
	}
	await page
		.getByRole('button', { name: '전국 지도·시도 선택', exact: true })
		.click()
	await page
		.getByRole('button', { name: '지역 선택 닫기', exact: true })
		.press('Escape')
	await expect(
		page.getByRole('dialog', { name: '여행 지역 선택' }),
	).toBeHidden()
	await expect(
		page.getByRole('navigation', { name: '지도 지역 경로' }),
	).toHaveText('전국')
	expect(await stored(page, recordKey)).toBeNull()
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth > innerWidth,
		),
	).toBe(false)
})

// 가운데를 누를 수 있어도 드로어나 인접 도구가 버튼 가장자리를 가릴 수 있다.
async function expectUncovered(buttons: Locator) {
	await expect(buttons.first()).toBeVisible()
	await expect
		.poll(() =>
			buttons.evaluateAll(elements => {
				const points = [
					[0.5, 0.5],
					[0.1, 0.5],
					[0.9, 0.5],
					[0.5, 0.1],
					[0.5, 0.9],
				]
				return elements.flatMap(button => {
					const { x, y, width, height } = button.getBoundingClientRect()
					const clear = points.every(([dx, dy]) =>
						button.contains(
							document.elementFromPoint(x + dx * width, y + dy * height),
						),
					)
					return clear
						? []
						: [button.getAttribute('aria-label') || button.textContent]
				})
			}),
		)
		.toEqual([])
}

test('작은 화면에서 여행 지도 도구와 긴 지역 경로가 보이고 가로로 돌려도 재방문 날짜를 추가할 수 있다', async ({
	context,
	page,
	isMobile,
}) => {
	await seed(context, [])
	await page.setViewportSize(
		isMobile ? { width: 320, height: 568 } : { width: 701, height: 480 },
	)
	await travel(page)
	await selectDistrict(page, '경상남도', '창원시 마산합포구')
	const tools = page.getByRole('group', { name: '여행 지도 도구' })
	const path = page.getByRole('navigation', { name: '지도 지역 경로' })
	const controls = tools.or(path).getByRole('button')
	await expect(
		tools.getByRole('button', { name: '여행 지도 축소' }),
	).toBeVisible()
	await expectUncovered(controls)
	await tools
		.getByRole('button', { name: '창원시 마산합포구 기본 색상으로 방문 기록' })
		.click()
	await page.setViewportSize(
		isMobile ? { width: 568, height: 320 } : { width: 844, height: 390 },
	)
	await expectUncovered(controls)
	const markers = tools.getByRole('button', { name: '여행 장소 마커 표시' })
	await markers.click()
	await expect(markers).toHaveAttribute('aria-pressed', 'false')
	await page
		.getByRole('button', { name: '창원시 마산합포구 방문 날짜 선택' })
		.click()
	const editor = page.getByRole('dialog', {
		name: '창원시 마산합포구 방문 날짜',
	})
	await editor.getByRole('button', { name: '날짜 추가' }).click()
	await editor.getByLabel('방문 날짜', { exact: true }).fill('2022-01-01')
	const save = editor.getByRole('button', { name: '저장', exact: true })
	const cancel = editor.getByRole('button', { name: '취소', exact: true })
	await expect(save).toBeInViewport({ ratio: 1 })
	await expect(cancel).toBeInViewport({ ratio: 1 })
	await expectUncovered(save.or(cancel))
	await save.click()
	await expect(editor).toBeHidden()
})

test('작은 화면에서 매장 선택 후 지도 요약을 열고 닫을 때 조작 영역이 겹치지 않는다', async ({
	page,
	isMobile,
}) => {
	await page.setViewportSize(
		isMobile ? { width: 320, height: 568 } : { width: 701, height: 500 },
	)
	await page.goto('/')
	await expect(page.locator('.place-list')).toHaveAttribute(
		'aria-busy',
		'false',
	)
	const tools = page.getByRole('button', { name: /^(여행|내 위치에서 검색)$/ })
	await expect(tools).toHaveCount(2)
	await expectUncovered(tools)
	if (isMobile)
		await page.getByRole('button', { name: '목록 보기', exact: true }).click()
	await page.locator('.place-select').first().click()
	const summary = page.getByRole('region', { name: / 요약$/ })
	await expect(summary).toBeVisible()
	await expectUncovered(summary.getByRole('button'))
	await summary.getByRole('button', { name: '매장 선택 해제' }).click()
	await expect(summary).toBeHidden()
	await page.setViewportSize(
		isMobile ? { width: 667, height: 375 } : { width: 844, height: 390 },
	)
	await expect(tools).toHaveCount(2)
	await expectUncovered(tools)
})

test('가로 타임라인에서 같은 날 장소를 묶고 첫 기록과 수정 버튼을 바로 누를 수 있다', async ({
	context,
	page,
	isMobile,
}) => {
	await page.setViewportSize(
		isMobile ? { width: 568, height: 320 } : { width: 844, height: 390 },
	)
	const places = fixturePlaces.map(place => ({
		...place,
		visits: [
			{
				id: 'visit-' + place.id,
				date: '2025-10-20',
				note: '',
				inTimeline: true,
			},
		],
	}))
	await seed(context, places)
	await travel(page)
	await page.getByRole('button', { name: '타임라인', exact: true }).click()
	const timeline = page.getByRole('region', { name: '방문 타임라인' })
	await expect(timeline.getByRole('heading', { level: 3 })).toHaveCount(1)
	const links = timeline.getByRole('button', { name: /방문 지도에서 보기$/ })
	const edits = timeline.getByRole('button', { name: /방문 기록 수정$/ })
	await expect(links).toHaveCount(2)
	await expect(edits).toHaveCount(2)
	await expectUncovered(links.first().or(edits.first()))
	if (isMobile) {
		const filters = timeline.getByRole('button', { name: '검색·지역 필터' })
		const add = timeline.getByRole('button', {
			name: '장소에서 방문 기록 추가',
		})
		await expectUncovered(filters.or(add))
		await filters.click()
		await expect(filters).toHaveAttribute('aria-expanded', 'true')
		await expectUncovered(links.first().or(edits.first()))
	}
})
