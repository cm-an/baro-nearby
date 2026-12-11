import { test, expect } from './fixtures'
import type { Locator, Page } from '@playwright/test'

type Motion = 'no-preference' | 'reduce'
type Sample = { heights: number[]; immediate: number }

const sheet = (page: Page) => page.locator('.results-panel')
const height = (page: Page) =>
	sheet(page).evaluate(el => el.getBoundingClientRect().height)
async function settled(page: Page) {
	await clean(page)
	await expect
		.poll(() =>
			sheet(page).evaluate(el =>
				el.getAnimations().every(a => a.playState !== 'running' && !a.pending),
			),
		)
		.toBe(true)
}
async function clean(page: Page) {
	await expect(sheet(page)).not.toHaveAttribute('data-dragging', 'true')
	await expect
		.poll(() =>
			sheet(page).evaluate(el =>
				el.style.getPropertyValue('--sheet-drag-height'),
			),
		)
		.toBe('')
}
async function ready(page: Page) {
	await page.goto('/')
	await expect(sheet(page)).toBeVisible()
	await expect(page.locator('.place-list')).toHaveAttribute(
		'aria-busy',
		'false',
	)
}
async function buttonFrames(button: Locator): Promise<Sample> {
	return button.evaluate(
		button =>
			new Promise<Sample>(resolve => {
				const panel = document.querySelector<HTMLElement>('.results-panel')!
				const heights = [panel.getBoundingClientRect().height]
				;(button as HTMLButtonElement).click()
				let immediate = panel.getBoundingClientRect().height
				const duration = Math.max(
					...getComputedStyle(panel)
						.transitionDuration.split(',')
						.map(v => parseFloat(v) * (v.trim().endsWith('ms') ? 1 : 1000)),
				)
				const started = performance.now()
				function frame() {
					if (heights.length === 1)
						immediate = panel.getBoundingClientRect().height
					heights.push(panel.getBoundingClientRect().height)
					if (performance.now() - started < duration + 40)
						requestAnimationFrame(frame)
					else resolve({ heights, immediate })
				}
				requestAnimationFrame(frame)
			}),
	)
}
function changedGradually(sample: Sample, motion: Motion) {
	const start = sample.heights[0],
		end = sample.heights.at(-1)!
	expect(Math.abs(end - start)).toBeGreaterThan(40)
	if (motion === 'reduce')
		expect(Math.abs(sample.immediate - end)).toBeLessThan(1)
	else {
		const low = Math.min(start, end),
			high = Math.max(start, end)
		expect(
			sample.heights.some(v => v > low + 2 && v < high - 2),
			'실제 중간 높이 프레임이 있어야 한다',
		).toBe(true)
	}
}
async function beginDrag(
	page: Page,
	target: Locator,
	delta: number,
	blank = false,
) {
	const box = (await target.boundingBox())!
	const x = blank ? box.x + 4 : box.x + box.width / 2
	const y = box.y + box.height / 2
	await page.mouse.move(x, y)
	await page.mouse.down()
	const before = await height(page)
	await page.mouse.move(x, y - delta, { steps: 4 })
	return { before, during: await height(page) }
}
async function releaseFrames(page: Page): Promise<number[]> {
	await sheet(page).evaluate(el => {
		delete (el as HTMLElement).dataset.releaseFrames
		window.addEventListener(
			'pointerup',
			() => {
				const panel = el as HTMLElement
				const values = [panel.getBoundingClientRect().height]
				const duration = Math.max(
					...getComputedStyle(panel)
						.transitionDuration.split(',')
						.map(v => parseFloat(v) * (v.trim().endsWith('ms') ? 1 : 1000)),
				)
				const start = performance.now()
				function tick() {
					values.push(panel.getBoundingClientRect().height)
					if (performance.now() - start < duration + 60)
						requestAnimationFrame(tick)
					else panel.dataset.releaseFrames = JSON.stringify(values)
				}
				requestAnimationFrame(tick)
			},
			{ once: true },
		)
	})
	await page.mouse.up()
	await expect(sheet(page)).toHaveAttribute('data-release-frames', /^\[/)
	return JSON.parse((await sheet(page).getAttribute('data-release-frames'))!)
}
async function touchSwipe(page: Page, x: number, y: number, delta: number) {
	const cdp = await page.context().newCDPSession(page)
	try {
		await cdp.send('Input.dispatchTouchEvent', {
			type: 'touchStart',
			touchPoints: [{ x, y }],
		})
		for (let i = 1; i <= 8; i++) {
			await cdp.send('Input.dispatchTouchEvent', {
				type: 'touchMove',
				touchPoints: [{ x, y: y - (delta * i) / 8 }],
			})
			await page.evaluate(
				() =>
					new Promise<void>(resolve => requestAnimationFrame(() => resolve())),
			)
		}
		return await sheet(page).evaluate(el => ({
			height: el.getBoundingClientRect().height,
			dragging: el.getAttribute('data-dragging'),
			transition: getComputedStyle(el).transitionProperty,
		}))
	} finally {
		await cdp.send('Input.dispatchTouchEvent', {
			type: 'touchEnd',
			touchPoints: [],
		})
		await cdp.detach()
	}
}
async function close(page: Page) {
	await page.locator('.sheet-handle').press('Home')
	await expect(sheet(page)).toHaveAttribute('data-state', 'collapsed')
	await settled(page)
}
async function bounds(page: Page) {
	const result = await sheet(page).evaluate(el => {
		const r = el.getBoundingClientRect(),
			app = el.closest<HTMLElement>('.app')!
		return {
			height: r.height,
			max: app.clientHeight * 0.88,
			bottom: r.bottom,
			viewport: innerHeight,
			overflow: document.documentElement.scrollWidth > innerWidth,
		}
	})
	expect(result.height).toBeLessThanOrEqual(result.max + 1)
	expect(result.bottom).toBeLessThanOrEqual(result.viewport + 1)
	expect(result.overflow).toBe(false)
}

test.describe('주변 매장 모바일 목록', () => {
	test.skip(
		({ isMobile }) => !isMobile,
		'모바일 프로젝트에서 제스처와 높이 전환을 검증한다',
	)
	for (const width of [320, 390, 700])
		for (const motion of ['no-preference', 'reduce'] as const) {
			test(`${width}px ${motion} 버튼·제목·빈 헤더·손잡이가 같은 시트를 안전하게 조작한다`, async ({
				page,
			}) => {
				await page.setViewportSize({ width, height: width === 320 ? 740 : 844 })
				await page.emulateMedia({ reducedMotion: motion })
				await ready(page)
				const opening = await buttonFrames(page.locator('.sheet-toggle'))
				changedGradually(opening, motion)
				const peekHeight = opening.heights.at(-1)!
				await expect(sheet(page)).toHaveAttribute('data-state', 'peek')
				changedGradually(
					await buttonFrames(page.locator('.sheet-toggle')),
					motion,
				)
				await expect(sheet(page)).toHaveAttribute('data-state', 'collapsed')
				const dragDistance = (peekHeight - (await height(page))) * 0.65

				// The title and empty header padding are grips; a simple title tap is not.
				await page.locator('.result-name').click()
				await expect(sheet(page)).toHaveAttribute('data-state', 'collapsed')
				for (const [target, blank] of [
					[page.locator('.result-name'), false],
					[page.locator('.results-header'), true],
					[page.locator('.sheet-handle'), false],
				] as const) {
					const drag = await beginDrag(page, target, dragDistance, blank)
					expect(drag.during).toBeGreaterThan(drag.before + 70)
					await expect(sheet(page)).toHaveAttribute('data-dragging', 'true')
					expect(
						await sheet(page).evaluate(
							el => getComputedStyle(el).transitionProperty,
						),
					).toBe('none')
					const release = await releaseFrames(page)
					if (motion === 'no-preference') {
						expect(
							Math.abs(release[0] - drag.during),
							'놓은 높이에서 스냅을 시작해야 한다',
						).toBeLessThan(2)
						const end = release.at(-1)!
						if (Math.abs(end - drag.during) > 20)
							expect(
								release.some(
									v =>
										v > Math.min(end, drag.during) + 2 &&
										v < Math.max(end, drag.during) - 2,
								),
							).toBe(true)
					}
					await expect(sheet(page)).toHaveAttribute('data-state', 'peek')
					await clean(page)
					const down = await beginDrag(
						page,
						blank
							? page.locator('.results-header')
							: page.locator('.result-name'),
						-dragDistance,
						blank,
					)
					expect(down.during).toBeLessThan(down.before - 60)
					await page.mouse.up()
					await settled(page)
					await clean(page)
					await expect(sheet(page)).toHaveAttribute('data-state', 'collapsed')
					await close(page)
				}

				if (width === 390 && motion === 'no-preference') {
					const title = (await page.locator('.result-name').boundingBox())!
					const before = await height(page)
					const up = await touchSwipe(
						page,
						title.x + title.width / 2,
						title.y + title.height / 2,
						180,
					)
					expect(up.height).toBeGreaterThan(before + 100)
					expect(up.dragging).toBe('true')
					expect(up.transition).toBe('none')
					await settled(page)
					const opened = await height(page),
						header = (await page.locator('.results-header').boundingBox())!
					const down = await touchSwipe(
						page,
						header.x + 4,
						header.y + header.height / 2,
						-200,
					)
					expect(down.height).toBeLessThan(opened - 100)
					expect(down.dragging).toBe('true')
					await settled(page)
					await clean(page)
					await close(page)
				}
				await page.locator('.sheet-toggle').click()
				await settled(page)
				for (const control of [
					page.locator('.result-save'),
					page.locator('.sheet-toggle'),
					page.locator('.radius-label'),
				]) {
					const drag = await beginDrag(page, control, 30)
					expect(Math.abs(drag.during - drag.before)).toBeLessThan(1)
					await clean(page)
					await page.mouse.up()
					await expect(sheet(page)).toHaveAttribute('data-state', 'peek')
				}
				const save = page.locator('.result-save'),
					before = await save.getAttribute('aria-pressed')
				await save.click()
				await expect(save).toHaveAttribute(
					'aria-pressed',
					before === 'true' ? 'false' : 'true',
				)
				await expect(sheet(page)).toHaveAttribute('data-state', 'peek')
				await page
					.getByRole('combobox', { name: '검색 반경', exact: true })
					.selectOption('5000')
				await expect(
					page.getByRole('combobox', { name: '검색 반경', exact: true }),
				).toHaveValue('5000')
				await clean(page)
				// Native touch scrolling belongs to the list, not to the sheet grip.
				const list = page.locator('.place-list')
				await list.evaluate(el => (el.scrollTop = 0))
				const listBox = (await list.boundingBox())!
				await touchSwipe(
					page,
					listBox.x + listBox.width / 2,
					listBox.y + listBox.height - 12,
					50,
				)
				await expect
					.poll(() => list.evaluate(el => el.scrollTop))
					.toBeGreaterThan(0)
				await expect(sheet(page)).toHaveAttribute('data-state', 'peek')
				await clean(page)
				await page.locator('.sheet-expand').click()
				await settled(page)
				await expect(sheet(page)).toHaveAttribute('data-state', 'expanded')
				expect(
					await page
						.locator('.map-panel')
						.evaluate(el => (el as HTMLElement).inert),
				).toBe(true)
				await bounds(page)

				await page.locator('.sheet-toggle').focus()
				await page.keyboard.press('Escape')
				await expect(sheet(page)).toHaveAttribute('data-state', 'collapsed')
				await expect(page.locator('.sheet-toggle')).toBeFocused()
				expect(
					await page
						.locator('.map-panel')
						.evaluate(el => (el as HTMLElement).inert),
				).toBe(false)
				await settled(page)

				if (motion === 'no-preference') {
					await page.locator('.sheet-toggle').click()
					await settled(page)
					await page.locator('.place-select').first().click()
					await expect(sheet(page)).toHaveAttribute('data-state', 'collapsed')
					await settled(page)
					const summary = page.locator('.map-place-summary')
					await expect(summary).toBeVisible()
					await expect
						.poll(() =>
							summary.evaluate(
								el =>
									el.getAnimations().filter(a => a.playState === 'running')
										.length,
							),
						)
						.toBe(0)
					const aligned = await summary.evaluate(el => {
						const r = el.getBoundingClientRect(),
							anchor = el
								.closest('.map-summary-anchor')!
								.getBoundingClientRect(),
							map = document.querySelector('#map')!.getBoundingClientRect(),
							button = el.querySelector('.map-summary-details')!,
							b = button.getBoundingClientRect()
						return {
							delta: r.x + r.width / 2 - anchor.x,
							inside:
								r.x >= map.x - 1 &&
								r.right <= map.right + 1 &&
								r.y >= map.y - 1 &&
								r.bottom <= map.bottom + 1,
							hit: button.contains(
								document.elementFromPoint(
									b.x + b.width / 2,
									b.y + b.height / 2,
								),
							),
						}
					})
					expect(Math.abs(aligned.delta)).toBeLessThan(1)
					expect(aligned.inside).toBe(true)
					expect(aligned.hit).toBe(true)
					await expect(page.locator('.map-summary-details')).toBeFocused()
				}
			})
		}
	for (const motion of ['no-preference', 'reduce'] as const) {
		test(`${motion} 놓은 높이가 경계를 넘을 때만 다음 단계로 맞춘다`, async ({
			page,
		}) => {
			await page.emulateMedia({ reducedMotion: motion })
			await ready(page)
			const collapsed = await height(page)
			await page.locator('.sheet-toggle').click()
			await settled(page)
			const peek = await height(page)
			await page.locator('.sheet-expand').click()
			await settled(page)
			const expanded = await height(page)
			await close(page)
			const lowerBoundary = (collapsed + peek) / 2
			const upperBoundary = (peek + expanded) / 2
			// A fast drag must not override which side of the boundary was released.
			for (const [releaseHeight, expected] of [
				[lowerBoundary - 12, 'collapsed'],
				[lowerBoundary + 12, 'peek'],
				[upperBoundary - 12, 'peek'],
				[upperBoundary + 12, 'expanded'],
				[upperBoundary + 12, 'expanded'],
				[upperBoundary - 12, 'peek'],
				[lowerBoundary + 12, 'peek'],
				[lowerBoundary - 12, 'collapsed'],
			] as const) {
				await beginDrag(
					page,
					page.locator('.results-header'),
					releaseHeight - (await height(page)),
					true,
				)
				await page.mouse.up()
				await settled(page)
				await expect(sheet(page)).toHaveAttribute('data-state', expected)
			}
			expect(
				await sheet(page).evaluate(
					el => getComputedStyle(el).transitionDuration,
				),
			).toBe(motion === 'reduce' ? '0s' : '0.36s')
			await bounds(page)
		})
		test(`${motion} 제스처 취소·capture 상실·화면 크기 변경이 임시 높이를 남기지 않는다`, async ({
			page,
		}) => {
			await page.emulateMedia({ reducedMotion: motion })
			await ready(page)
			const original = await height(page)
			for (const cancel of ['pointercancel', 'lostpointercapture'] as const) {
				await beginDrag(page, page.locator('.results-header'), 90, true)
				await expect(sheet(page)).toHaveAttribute('data-dragging', 'true')
				if (cancel === 'pointercancel')
					await page.locator('.results-header').dispatchEvent('pointercancel', {
						pointerId: 1,
						isPrimary: true,
						pointerType: 'mouse',
						bubbles: true,
					})
				else
					await page
						.locator('.results-header')
						.evaluate(el => el.releasePointerCapture(1))
				await page.mouse.up()
				await clean(page)
				await settled(page)
				await expect(sheet(page)).toHaveAttribute('data-state', 'collapsed')
				expect(Math.abs((await height(page)) - original)).toBeLessThan(1)
				// The first ordinary click after cancellation must not inherit suppression.
				await page.locator('.sheet-toggle').click()
				await expect(sheet(page)).toHaveAttribute('data-state', 'peek')
				await close(page)
			}
			await beginDrag(page, page.locator('.results-header'), 110, true)
			await page.setViewportSize({ width: 1440, height: 900 })
			await page.mouse.up()
			await clean(page)
			expect(
				await page
					.locator('.map-panel')
					.evaluate(el => (el as HTMLElement).inert),
			).toBe(false)
			await page.setViewportSize({ width: 320, height: 600 })
			await page.locator('.sheet-handle').press('End')
			await settled(page)
			await bounds(page)
			expect(
				await page
					.locator('.map-panel')
					.evaluate(el => (el as HTMLElement).inert),
			).toBe(true)
			await close(page)
			await clean(page)
		})
	}
})

test('데스크톱 목록 확대와 선택은 모바일 드래그 상태에 영향받지 않는다', async ({
	page,
	isMobile,
}) => {
	test.skip(isMobile, '데스크톱 프로젝트 전용')
	await ready(page)
	const panel = sheet(page),
		before = await panel.boundingBox()
	await page.locator('.desktop-list-toggle').click()
	await expect(page.locator('.desktop-list-toggle')).toHaveAttribute(
		'aria-expanded',
		'true',
	)
	expect((await panel.boundingBox())!.height).toBeGreaterThan(before!.height)
	await beginDrag(page, page.locator('.results-header'), 80, true)
	await page.mouse.up()
	await clean(page)
	await expect(page.locator('.desktop-list-toggle')).toHaveAttribute(
		'aria-expanded',
		'true',
	)
	await page.locator('.place-select').first().click()
	await expect(page.locator('.map-place-summary')).toBeVisible()
	await page.locator('.desktop-list-toggle').click()
	await expect(page.locator('.desktop-list-toggle')).toHaveAttribute(
		'aria-expanded',
		'false',
	)
	expect(
		await page.locator('.map-panel').evaluate(el => (el as HTMLElement).inert),
	).toBe(false)
})
