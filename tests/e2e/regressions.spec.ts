import {
	test,
	expect,
	apiPrefix,
	origin,
	seed,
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
import type { Request } from '@playwright/test'

type Places = { items: { id: string; name: string; note: string }[] }
type Record = { visitedDistrictIds: string[] }

test('두 탭의 방문 등록·해제를 실제 Web Locks 경합에서도 모두 보존한다', async ({
	context,
	page,
	isMobile,
}) => {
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
				(await stored<Record>(page, recordKey)).visitedDistrictIds.sort(),
			)
			.toEqual(expected)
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
		.filter({ hasText: '이번 방문에서만 유지' })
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
	const owner = '11111111-1111-4111-8111-111111111111'
	const session = {
		access_token: [
			Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
				'base64url',
			),
			Buffer.from(
				JSON.stringify({
					sub: owner,
					exp: Math.floor(Date.now() / 1000) + 3600,
					aud: 'authenticated',
					role: 'authenticated',
				}),
			).toString('base64url'),
			'fixture-signature',
		].join('.'),
		refresh_token: 'browser-fixture-refresh-only',
		expires_in: 3600,
		expires_at: Math.floor(Date.now() / 1000) + 3600,
		token_type: 'bearer',
		user: {
			id: owner,
			aud: 'authenticated',
			role: 'authenticated',
			created_at: '2026-01-01T00:00:00.000Z',
			app_metadata: { provider: 'kakao', providers: ['kakao'] },
			user_metadata: { nickname: '브라우저 테스트 계정' },
		},
	}
	await context.addInitScript(
		({ base, session }) => {
			if (
				location.origin !== base ||
				localStorage.getItem('baro.browser-auth-fixture.v1')
			)
				return
			localStorage.setItem('baro.auth.v1', JSON.stringify(session))
			localStorage.setItem('baro.browser-auth-fixture.v1', '1')
		},
		{ base: origin, session },
	)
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
		completed = false
	let heldRequest: Request | undefined
	let terminal: 'finished' | 'aborted' | 'failed' | undefined
	let deliveryError: unknown
	page.on('requestfinished', request => {
		if (request === heldRequest) terminal = 'finished'
	})
	page.on('requestfailed', request => {
		if (request === heldRequest)
			terminal = request.failure()?.errorText.includes('ERR_ABORTED')
				? 'aborted'
				: 'failed'
	})
	await context.route(apiPrefix + '/nearby-profile', async route => {
		if (route.request().method() === 'OPTIONS') return json(route, {})
		if (route.request().frame().page() !== page) return json(route, profile)
		heldRequest = route.request()
		waiting = true
		await held
		try {
			await json(route, profile)
		} catch (error) {
			deliveryError = error
		} finally {
			completed = true
		}
	})
	try {
		await page.goto('/')
		await expect.poll(() => waiting).toBe(true)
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
		await expect(
			page.getByRole('button', {
				name: '주변 매장 카카오 로그인 열기',
				exact: true,
			}),
		).toBeVisible()
		await expect.poll(() => terminal).toBe('aborted')
		release()
		await expect.poll(() => completed).toBe(true)
		expect(
			deliveryError,
			'Unexpected error while releasing the held response',
		).toBeUndefined()
		expect(heldRequest?.failure()?.errorText).toContain('ERR_ABORTED')
		// Network termination, pending promise continuations and React rendering
		// must all settle before checking that the old account cannot repopulate.
		await page.evaluate(
			() =>
				new Promise<void>(resolve =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				),
		)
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
