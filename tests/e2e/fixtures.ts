import {
	test as base,
	expect,
	type BrowserContext,
	type Page,
	type Route,
} from '@playwright/test'

export const origin = 'http://127.0.0.1:4173'
export const authOrigin = 'https://baro-e2e.invalid'
export const apiPrefix = authOrigin + '/functions/v1/travel-api'
export const placeKey = 'baro.travel-places.v1'
export const recordKey = 'baro.travel.v2'
export const locationsKey = 'baro.locations.v1'
export const favoritesKey = 'baro.favorites.v4'
export const fixturePlaces = [
	{
		id: 'browser-a',
		name: '회귀 장소 A',
		address: '서울 중구 세종대로 110',
		lat: 37.5663,
		lng: 126.9779,
		note: '원본 A',
	},
	{
		id: 'browser-b',
		name: '회귀 장소 B',
		address: '강원 속초시 중앙로 183',
		lat: 38.207,
		lng: 128.5918,
		note: '원본 B',
	},
]

export async function json(route: Route, body: unknown, status = 200) {
	await route.fulfill({
		status,
		contentType: 'application/json',
		headers: {
			'access-control-allow-origin': '*',
			'access-control-allow-headers': '*',
			'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
		},
		body: JSON.stringify(body),
	})
}

export const test = base.extend<{ offlineApp: void }>({
	offlineApp: [
		async ({ context }, use) => {
			const unexpected: string[] = []
			const errors: string[] = []
			context.on('page', p =>
				p.on('pageerror', error => errors.push(error.message)),
			)
			await context.route('**/*', async route => {
				const request = route.request(),
					url = new URL(request.url())
				if (url.origin === origin) {
					if (url.pathname === '/__e2e/overpass')
						return json(route, { elements: [] })
					return route.continue()
				}
				if (url.origin === authOrigin) {
					if (request.method() === 'OPTIONS') return json(route, {})
					if (url.pathname === '/auth/v1/logout')
						return route.fulfill({
							status: 204,
							headers: { 'access-control-allow-origin': '*' },
						})
					if (url.pathname === '/auth/v1/settings')
						return json(route, { external: { kakao: true } })
					return json(
						route,
						{ error: { message: 'Unconfigured browser fixture route' } },
						404,
					)
				}
				// The map's OSM tiles and remote brand images are UI-only fixtures.
				if (request.resourceType() === 'image')
					return route.fulfill({
						contentType: 'image/svg+xml',
						body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
					})
				unexpected.push(url.origin + url.pathname)
				return route.abort('blockedbyclient')
			})
			await use()
			expect(
				unexpected,
				'No request may reach a real API, SDK or catalog',
			).toEqual([])
			expect(errors, 'No uncaught application errors').toEqual([])
		},
		{ auto: true },
	],
})
export { expect }

export async function seed(context: BrowserContext, places = fixturePlaces) {
	await context.addInitScript(
		({ base, key, items }) => {
			if (
				location.origin !== base ||
				localStorage.getItem('baro.browser-fixture.v1')
			)
				return
			localStorage.setItem(key, JSON.stringify({ version: 1, items }))
			localStorage.setItem('baro.browser-fixture.v1', '1')
		},
		{ base: origin, key: placeKey, items: places },
	)
}

export async function travel(page: Page) {
	await page.goto('/?mode=travel')
	await expect(
		page.getByRole('button', { name: '여행 장소 기록 열기', exact: true }),
	).toBeEnabled()
	await expect(
		page.getByText('지역 경계를 불러오고 있어요…', { exact: true }),
	).toBeHidden()
}

export async function selectDistrict(
	page: Page,
	province: string,
	district: string,
) {
	await page
		.getByRole('button', { name: '전국 지도·시도 선택', exact: true })
		.click()
	const chooser = page.getByRole('dialog', {
		name: '여행 지역 선택',
		exact: true,
	})
	await chooser.getByRole('button', { name: province, exact: true }).click()
	await chooser.getByRole('button', { name: district, exact: true }).click()
	await expect(chooser).toBeHidden()
	await expect(
		page.getByRole('navigation', { name: '지도 지역 경로' }),
	).toContainText(district)
}

export async function editPlace(page: Page, name: string) {
	await page
		.getByRole('button', { name: '여행 장소 기록 열기', exact: true })
		.click()
	await page
		.getByRole('button', { name: `${name} 여행 장소 상세 보기`, exact: true })
		.click()
	await page
		.getByRole('button', { name: '주소·메모 수정', exact: true })
		.click()
	await expect(page.getByLabel('내 메모 (선택)', { exact: true })).toBeVisible()
}

export async function stored<T>(page: Page, key: string): Promise<T> {
	return page.evaluate(
		key => JSON.parse(localStorage.getItem(key) || 'null'),
		key,
	)
}

export async function holdWrites(page: Page, key: string) {
	const name = `baro:guest-write:${key}`
	await page.evaluate(name => {
		void navigator.locks.request(
			name,
			() =>
				new Promise<void>(resolve => {
					window.addEventListener('baro-e2e-release-lock', () => resolve(), {
						once: true,
					})
				}),
		)
	}, name)
	await expect
		.poll(() =>
			page.evaluate(
				async name =>
					(await navigator.locks.query()).held?.some(
						lock => lock.name === name,
					),
				name,
			),
		)
		.toBe(true)
	return {
		async pending(count: number) {
			await expect
				.poll(() =>
					page.evaluate(
						async name =>
							(await navigator.locks.query()).pending?.filter(
								lock => lock.name === name,
							).length,
						name,
					),
				)
				.toBe(count)
		},
		async release() {
			await page.evaluate(() =>
				window.dispatchEvent(new Event('baro-e2e-release-lock')),
			)
		},
	}
}

export async function seedAccount(context: BrowserContext) {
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
	return owner
}
