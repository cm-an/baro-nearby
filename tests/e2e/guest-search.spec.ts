import { test, expect, origin, stored, holdWrites } from './fixtures'
import type { BrowserContext, Page } from '@playwright/test'
import { BRANDS } from '../../src/features/nearby/model/catalog'
import { defaultSearchPreferences } from '../../src/features/nearby/model/searchPreferences'
import {
	serializeSearchShortcuts,
	type SearchShortcut,
} from '../../src/features/nearby/model/searchShortcuts'
import {
	serializeBrandGroups,
	type BrandGroup,
} from '../../src/features/nearby/model/brandGroups'

const shortcutKey = 'baro.shortcuts.v1'
const groupKey = 'baro.groups.v1'
const daiso = BRANDS.find(item => item.id === 'daiso')!
const kinds = [
	{
		tab: '검색 조합',
		key: shortcutKey,
		add: '현재 검색 조건으로 조합 저장',
		name: '검색 조합 이름',
		save: '검색 조합 저장',
		editSave: '변경 내용 저장',
	},
	{
		tab: '브랜드 묶음',
		key: groupKey,
		add: '새 브랜드 묶음 만들기',
		name: '묶음 이름',
		save: '저장하고 검색',
		editSave: '저장하고 검색',
	},
] as const
type Kind = (typeof kinds)[number]
type File = {
	version: number
	items: {
		id: string
		name: string
		preferences?: { radius: number }
		brands?: { id: string }[]
	}[]
}
const shortcut: SearchShortcut = {
	id: 'guest-shortcut',
	name: '원본 검색 조합',
	preferences: { ...defaultSearchPreferences(), radius: 1000 },
}
const group: BrandGroup = {
	id: 'guest-group',
	name: '원본 브랜드 묶음',
	brands: [daiso],
}

async function seed(
	context: BrowserContext,
	shortcuts: SearchShortcut[] = [],
	groups: BrandGroup[] = [],
	version = 1,
) {
	const values: Record<string, string> = {
		[shortcutKey]: serializeSearchShortcuts(shortcuts),
		[groupKey]: serializeBrandGroups(groups),
	}
	if (version !== 1)
		for (const key of [shortcutKey, groupKey])
			values[key] = JSON.stringify({ ...JSON.parse(values[key]), version })
	await context.addInitScript(
		({ base, values }) => {
			if (
				location.origin !== base ||
				localStorage.getItem('baro.browser-search-fixture.v1')
			)
				return
			for (const [key, value] of Object.entries(values))
				localStorage.setItem(key, value)
			localStorage.setItem('baro.browser-search-fixture.v1', '1')
		},
		{ base: origin, values },
	)
	return values
}
async function nearby(page: Page) {
	await page.goto('/')
	await expect(
		page.getByRole('button', { name: '서울 시청 주변', exact: true }),
	).toBeEnabled()
}
async function tab(page: Page, kind: Kind) {
	await page.getByRole('tab', { name: kind.tab, exact: true }).click()
}
async function newForm(page: Page, kind: Kind, name: string) {
	await tab(page, kind)
	await page.getByRole('button', { name: kind.add, exact: true }).click()
	await page.getByLabel(kind.name, { exact: true }).fill(name)
	if (kind.key === groupKey) await selectBrand(page, '다이소')
}
async function selectBrand(page: Page, name: string) {
	const checkbox = page.getByRole('checkbox', {
		name: `${name} 선택`,
		exact: true,
	})
	await page.locator('label').filter({ has: checkbox }).click()
	await expect(checkbox).toBeChecked()
}
async function edit(page: Page, kind: Kind, name: string) {
	await tab(page, kind)
	await page.getByRole('button', { name: '관리', exact: true }).click()
	await page
		.getByRole('button', { name: `${name} ${kind.tab} 수정`, exact: true })
		.click()
}
const save = (page: Page, kind: Kind, editing = false) =>
	page
		.getByRole('button', {
			name: editing ? kind.editSave : kind.save,
			exact: true,
		})
		.click()
const tile = (page: Page, kind: Kind, name: string) =>
	page.getByRole('button', {
		name: `${name} ${kind.tab}으로 검색`,
		exact: true,
	})
async function watch(page: Page, key: string) {
	await page.evaluate(key => {
		document.documentElement.dataset.searchStorageEvents = '0'
		window.addEventListener('storage', event => {
			if (event.key === key)
				document.documentElement.dataset.searchStorageEvents = String(
					Number(document.documentElement.dataset.searchStorageEvents) + 1,
				)
		})
	}, key)
}
async function events(page: Page, count = 1) {
	await expect
		.poll(async () =>
			Number(
				await page.locator('html').getAttribute('data-search-storage-events'),
			),
		)
		.toBeGreaterThanOrEqual(count)
}

for (const kind of kinds) {
	test(`${kind.tab} 두 탭 동시 저장을 잠금 안에서 합치고 두 화면에 반영한다`, async ({
		context,
		page,
	}) => {
		await seed(context)
		const other = await context.newPage()
		await Promise.all([nearby(page), nearby(other)])
		await Promise.all([
			newForm(page, kind, '동시 저장 A'),
			newForm(other, kind, '동시 저장 B'),
		])
		await Promise.all([watch(page, kind.key), watch(other, kind.key)])
		const gate = await holdWrites(page, kind.key)
		try {
			await Promise.all([save(page, kind), save(other, kind)])
			await gate.pending(2)
		} finally {
			await gate.release()
		}
		await expect
			.poll(async () =>
				(await stored<File>(page, kind.key)).items.map(v => v.name).sort(),
			)
			.toEqual(['동시 저장 A', '동시 저장 B'])
		for (const p of [page, other]) {
			await events(p)
			await expect(tile(p, kind, '동시 저장 A')).toBeVisible()
			await expect(tile(p, kind, '동시 저장 B')).toBeVisible()
		}
		await page.reload()
		await tab(page, kind)
		await expect(tile(page, kind, '동시 저장 B')).toBeVisible()
		await other.close()
	})

	test(`${kind.tab} 오래된 편집은 다른 필드를 보존하고 삭제된 원본을 되살리지 않는다`, async ({
		context,
		page,
	}) => {
		await seed(context, [shortcut], [group])
		const other = await context.newPage()
		await Promise.all([nearby(page), nearby(other)])
		const originalName = kind.key === shortcutKey ? shortcut.name : group.name
		if (kind.key === shortcutKey) {
			const radius = other.getByRole('combobox', {
				name: '검색 반경',
				exact: true,
			})
			if (!(await radius.isVisible()))
				await other
					.getByRole('button', { name: '목록 보기', exact: true })
					.click()
			await radius.selectOption('5000')
			const collapse = other.getByRole('button', {
				name: '지도 보기',
				exact: true,
			})
			if (await collapse.isVisible()) await collapse.click()
		}
		await Promise.all([
			edit(page, kind, originalName),
			edit(other, kind, originalName),
		])
		await watch(other, kind.key)
		await page.getByLabel(kind.name, { exact: true }).fill('이름만 변경')
		if (kind.key === shortcutKey)
			await other
				.getByRole('button', { name: '현재 검색 조건으로 교체', exact: true })
				.click()
		else await selectBrand(other, 'CU')
		await save(page, kind, true)
		await events(other)
		await save(other, kind, true)
		await expect(other.getByRole('dialog')).toBeHidden()
		await expect
			.poll(async () => (await stored<File>(page, kind.key)).items[0].name)
			.toBe('이름만 변경')
		const item = (await stored<File>(page, kind.key)).items[0]
		if (kind.key === shortcutKey) expect(item.preferences?.radius).toBe(5000)
		else expect(item.brands?.map(brand => brand.id)).toEqual(['daiso', 'cu'])
		await Promise.all([
			edit(page, kind, '이름만 변경'),
			edit(other, kind, '이름만 변경'),
		])
		await other.getByLabel(kind.name, { exact: true }).fill('삭제 뒤 남은 입력')
		await page
			.getByRole('button', { name: `이 ${kind.tab} 삭제`, exact: true })
			.click()
		await page.getByRole('button', { name: '삭제하기', exact: true }).click()
		await expect
			.poll(async () => (await stored<File>(other, kind.key)).items)
			.toEqual([])
		await events(other, 2)
		await save(other, kind, true)
		await expect(other.getByRole('dialog').getByRole('alert')).toContainText(
			'다른 탭에서 삭제',
		)
		await expect(other.getByLabel(kind.name, { exact: true })).toHaveValue(
			'삭제 뒤 남은 입력',
		)
		expect((await stored<File>(page, kind.key)).items).toEqual([])
		await other.close()
	})
}

test('미지원 검색 조합·브랜드 묶음 원본은 읽기 전용으로 보존한다', async ({
	context,
	page,
}) => {
	const raw = await seed(context, [shortcut], [group], 99)
	await nearby(page)
	for (const kind of kinds) {
		await tab(page, kind)
		await expect(
			page.getByRole('button', { name: kind.add, exact: true }),
		).toBeDisabled()
		expect(
			await page.evaluate(key => localStorage.getItem(key), kind.key),
		).toBe(raw[kind.key])
	}
	await expect(page.locator('body')).toContainText('원본')
})

test('검색 조합·브랜드 묶음 Quota 실패는 원본을 지키고 사용자 저장에서만 복구한다', async ({
	context,
	page,
}) => {
	await seed(context)
	await context.addInitScript(
		keys => {
			const failing = new Set<string>()
			window.addEventListener('baro-e2e-search-write-state', event => {
				const { key, fail } = (
					event as CustomEvent<{ key: string; fail: boolean }>
				).detail
				if (fail) failing.add(key)
				else failing.delete(key)
			})
			const write = Storage.prototype.setItem
			Storage.prototype.setItem = function (key, value) {
				if (keys.includes(key) && failing.has(key))
					throw new DOMException('Browser fixture quota', 'QuotaExceededError')
				return write.call(this, key, value)
			}
		},
		[shortcutKey, groupKey],
	)
	await nearby(page)
	for (const kind of kinds) {
		await page.evaluate(
			key =>
				window.dispatchEvent(
					new CustomEvent('baro-e2e-search-write-state', {
						detail: { key, fail: true },
					}),
				),
			kind.key,
		)
		await newForm(page, kind, '임시 저장')
		await save(page, kind)
		const warning = page
			.locator('.toast')
			.filter({ hasText: '이번 방문에서만' })
		await expect(warning).toBeVisible()
		await expect(warning).not.toContainText('저장했어요')
		expect((await stored<File>(page, kind.key)).items).toEqual([])
		await expect(tile(page, kind, '임시 저장')).toBeVisible()
		await page.evaluate(
			key =>
				window.dispatchEvent(
					new CustomEvent('baro-e2e-search-write-state', {
						detail: { key, fail: false },
					}),
				),
			kind.key,
		)
		const other = await context.newPage()
		await nearby(other)
		await watch(page, kind.key)
		await newForm(other, kind, '다른 탭 저장')
		await save(other, kind)
		await events(page)
		// An external storage event must not retry the page's unsaved mutation.
		expect((await stored<File>(page, kind.key)).items.map(v => v.name)).toEqual(
			['다른 탭 저장'],
		)
		await newForm(page, kind, '명시적 재시도')
		await save(page, kind)
		await expect
			.poll(async () =>
				(await stored<File>(page, kind.key)).items.map(v => v.name).sort(),
			)
			.toEqual(['임시 저장', '다른 탭 저장', '명시적 재시도'].sort())
		await expect(tile(other, kind, '임시 저장')).toBeVisible()
		await expect(tile(other, kind, '명시적 재시도')).toBeVisible()
		await other.close()
	}
})
