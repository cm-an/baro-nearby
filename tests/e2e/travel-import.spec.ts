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
	placeKey,
} from './fixtures'
import type { BrowserContext, Page } from '@playwright/test'
import type { TravelPlace } from '../../src/features/nearby/model/travelPlaces'

const firstVisit = {
	id: 'import-browser-visit-a',
	date: '2026-12-01',
	note: '기기의 첫 방문 메모',
	inTimeline: false,
}
const guestPlace: TravelPlace = {
	id: 'import-browser-place',
	name: '가져오기 회귀 장소',
	address: '서울 중구 세종대로 110',
	lat: 37.5663,
	lng: 126.9779,
	note: '기기의 장소 메모',
	visits: [firstVisit],
}

// The real React account/import UI talks only to this in-memory API.
// The shared fixture rejects any request that could reach a real account.
async function account(context: BrowserContext, guest = guestPlace) {
	await seed(context, [guest])
	const owner = await seedAccount(context)
	const places = new Map<string, TravelPlace>()
	const writes: { path: string; method: string; body: unknown }[] = []
	const unexpected: string[] = []
	let visitPosts = 0
	let failVisitAt: number | null = 1
	await context.route(apiPrefix + '/**', async route => {
		const request = route.request()
		const path = new URL(request.url()).pathname.replace(
			'/functions/v1/travel-api',
			'',
		)
		const method = request.method()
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
					places: [...places.values()].map(p => ({
						...p,
						visits: p.visits || [],
					})),
					regions: [],
				},
				pagination: { total: places.size, offset: 0, limit: 50 },
			})
		const body = method === 'GET' ? null : request.postDataJSON()
		if (method !== 'GET') writes.push({ path, method, body })
		const missing = () =>
			json(route, { error: { code: 'NOT_FOUND', message: '삭제된 기록' } }, 404)
		const duplicate = () =>
			json(
				route,
				{ error: { code: 'ALREADY_EXISTS', message: '같은 ID가 있어요.' } },
				409,
			)
		if (path === '/places' && method === 'POST') {
			if (places.has(body.id)) return duplicate()
			const item = { ...body } as TravelPlace
			places.set(item.id, item)
			return json(route, { data: item })
		}
		const parts = path.split('/').filter(Boolean)
		const place = places.get(parts[1])
		if (parts[0] === 'places' && parts.length === 2) {
			if (!place) return missing()
			if (method === 'PATCH') {
				const { expected, ...patch } = body
				expect(expected).toBeTruthy()
				expect(Object.keys(expected).sort()).toEqual(Object.keys(patch).sort())
				const current = place as unknown as Record<string, unknown>
				if (
					Object.keys(patch).some(
						key =>
							current[key] !== expected[key] && current[key] !== patch[key],
					)
				)
					return json(
						route,
						{ error: { code: 'WRITE_CONFLICT', message: '같은 내용 충돌' } },
						409,
					)
				Object.assign(place, patch)
			}
			if (method === 'GET' || method === 'PATCH')
				return json(route, { data: { ...place, visits: undefined } })
		}
		if (parts[0] === 'places' && parts[2] === 'visits') {
			if (!place) return missing()
			const visits = place.visits || []
			const existing = visits.find(v => v.id === (parts[3] || body?.id))
			if (method === 'GET')
				return parts[3]
					? existing
						? json(route, { data: existing })
						: missing()
					: json(route, { data: visits })
			if (method === 'POST') {
				visitPosts++
				if (visitPosts === failVisitAt)
					return json(
						route,
						{
							error: {
								code: 'TEST_VISIT_FAILURE',
								message: '방문 저장 중단 (모의 오류)',
							},
						},
						503,
					)
				if (existing) return duplicate()
				place.visits = [...visits, body]
				return json(route, { data: body })
			}
		}
		unexpected.push(method + ' ' + path)
		return json(route, { error: { code: 'UNEXPECTED_TEST_ROUTE' } }, 500)
	})
	return {
		owner,
		places,
		writes,
		unexpected,
		failAt: (value: number | null) => {
			failVisitAt = value
		},
	}
}
async function openAccount(page: Page) {
	await page
		.getByRole('button', { name: '내 계정과 여행 기록 동기화', exact: true })
		.click()
	const dialog = page.getByRole('dialog', {
		name: '내 계정과 여행 기록',
		exact: true,
	})
	await expect(
		dialog.getByRole('button', { name: '기록 가져오기 선택', exact: true }),
	).toBeEnabled()
	return dialog
}
async function importFromAccount(page: Page) {
	const dialog = page.getByRole('dialog', {
		name: '내 계정과 여행 기록',
		exact: true,
	})
	await dialog
		.getByRole('button', { name: '기록 가져오기 선택', exact: true })
		.click()
	await dialog
		.getByRole('button', { name: '계정에 가져오기', exact: true })
		.click()
	return dialog
}
async function synchronize(page: Page) {
	const dialog = page.getByRole('dialog', {
		name: '내 계정과 여행 기록',
		exact: true,
	})
	await dialog.getByRole('button', { name: '지금 동기화', exact: true }).click()
	await expect(
		dialog.getByRole('button', { name: '기록 가져오기 선택', exact: true }),
	).toBeEnabled()
}
const guestRaw = (page: Page) =>
	page.evaluate(key => localStorage.getItem(key), placeKey)

test('여행 가져오기 부분 실패 뒤 다른 탭에서 편집해도 재시도는 같은 장소와 방문을 보존한다', async ({
	context,
	page,
}) => {
	const f = await account(context)
	await travel(page)
	const original = await guestRaw(page)
	await openAccount(page)
	expect(f.writes).toHaveLength(0)
	const dialog = await importFromAccount(page)
	await expect(dialog.locator('.account-message')).toContainText(
		'방문 저장 중단',
	)
	expect(f.places.size).toBe(1)
	const other = await context.newPage()
	await travel(other)
	await editPlace(other, guestPlace.name)
	await other
		.getByLabel('내 메모 (선택)', { exact: true })
		.fill('다른 탭이 바꾼 계정 메모')
	await other
		.getByRole('button', { name: '저장하고 지도에서 보기', exact: true })
		.click()
	await expect
		.poll(() => f.places.get(guestPlace.id)?.note)
		.toBe('다른 탭이 바꾼 계정 메모')
	f.failAt(null)
	await synchronize(page)
	await importFromAccount(page)
	await expect(dialog).toContainText('이 계정으로 가져오기를 완료했어요.')
	expect(f.places.size).toBe(1)
	expect(f.places.get(guestPlace.id)?.note).toBe('다른 탭이 바꾼 계정 메모')
	expect(f.places.get(guestPlace.id)?.visits).toEqual([firstVisit])
	expect(
		f.writes.filter(w => w.path === '/places' && w.method === 'POST'),
	).toHaveLength(1)
	expect(await guestRaw(page)).toBe(original)
	await page.reload()
	await page
		.getByRole('button', { name: '내 계정과 여행 기록 동기화', exact: true })
		.click()
	await expect(
		page.getByRole('dialog', { name: '내 계정과 여행 기록', exact: true }),
	).toContainText('이 계정으로 가져오기를 완료했어요.')
	expect(f.unexpected).toEqual([])
})

test('여행 가져오기 부분 성공 후 원격 삭제된 장소는 재시도로 부활하지 않는다', async ({
	context,
	page,
}) => {
	const f = await account(context)
	await travel(page)
	const original = await guestRaw(page)
	await openAccount(page)
	const dialog = await importFromAccount(page)
	await expect(dialog.locator('.account-message')).toContainText(
		'방문 저장 중단',
	)
	f.places.delete(guestPlace.id)
	f.failAt(null)
	await synchronize(page)
	const writes = f.writes.length
	await importFromAccount(page)
	await expect(dialog.locator('.account-message')).toContainText(/삭제|없어/)
	expect(f.writes).toHaveLength(writes)
	expect(f.places.size).toBe(0)
	expect(
		(
			await stored<{ completed: boolean }>(
				page,
				`baro.travel-import.v1.${f.owner}`,
			)
		).completed,
	).toBe(false)
	expect(await guestRaw(page)).toBe(original)
	expect(f.unexpected).toEqual([])
})

test('여행 가져오기 재시도의 방문 충돌은 계정 편집과 기기 원본을 보존한다', async ({
	context,
	page,
}) => {
	const guest = {
		...guestPlace,
		visits: [
			firstVisit,
			{ ...firstVisit, id: 'import-browser-visit-b', note: '다음 방문' },
		],
	}
	const f = await account(context, guest)
	f.failAt(2)
	await travel(page)
	const original = await guestRaw(page)
	await openAccount(page)
	const dialog = await importFromAccount(page)
	await expect(dialog.locator('.account-message')).toContainText(
		'방문 저장 중단',
	)
	f.places.get(guestPlace.id)!.visits![0].note = '다른 기기의 방문 수정'
	f.failAt(null)
	await synchronize(page)
	const writes = f.writes.length
	await importFromAccount(page)
	await expect(dialog.locator('.account-message')).toContainText(
		/방문|충돌|변경/,
	)
	expect(f.places.size).toBe(1)
	expect(f.places.get(guestPlace.id)?.visits).toEqual([
		{ ...firstVisit, note: '다른 기기의 방문 수정' },
	])
	expect(f.writes).toHaveLength(writes)
	expect(
		(
			await stored<{ completed: boolean }>(
				page,
				`baro.travel-import.v1.${f.owner}`,
			)
		).completed,
	).toBe(false)
	expect(await guestRaw(page)).toBe(original)
	expect(f.unexpected).toEqual([])
})
