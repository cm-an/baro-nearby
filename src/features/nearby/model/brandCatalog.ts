import { BRANDS, CATEGORIES } from './catalog.ts'
import type { Brand, Category } from './types.ts'

export const CATALOG_URL =
	'https://raw.githubusercontent.com/cm-an/baro-nearby/refs/heads/brand-catalog/brands.json'
export const CATALOG_CACHE_KEY = 'baro.catalog.v1'
export type BrandCatalog = {
	version: 1
	brands: Brand[]
	categories: Category[]
}
export const BASIC_CATALOG: BrandCatalog = {
	version: 1,
	brands: BRANDS,
	categories: CATEGORIES,
}

function record(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value)
}
function text(value: unknown, max: number): value is string {
	return (
		typeof value === 'string' &&
		!!value.trim() &&
		value.length <= max &&
		!/[\u0000-\u001f\u007f]/.test(value)
	)
}
const validId = (value: unknown): value is string =>
	typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(value)

export function readBrand(value: unknown, baseUrl?: string): Brand | null {
	if (
		!record(value) ||
		!validId(value.id) ||
		!text(value.name, 60) ||
		!text(value.query, 60) ||
		!text(value.mark, 8)
	)
		return null
	if (
		typeof value.color !== 'string' ||
		!/^#[\da-f]{6}$/i.test(value.color) ||
		typeof value.bg !== 'string' ||
		!/^#[\da-f]{6}$/i.test(value.bg)
	)
		return null
	if (value.category !== undefined && !validId(value.category)) return null
	let logoSrc: string | undefined
	if (value.logoSrc !== undefined) {
		if (!text(value.logoSrc, 2048)) return null
		try {
			if (value.logoSrc.startsWith('/brands/')) logoSrc = value.logoSrc
			else {
				const url = new URL(value.logoSrc, baseUrl)
				if (url.protocol !== 'https:' || url.username || url.password)
					return null
				logoSrc = url.href
			}
		} catch {
			return null
		}
	}
	for (const pattern of [value.pattern, value.categoryPattern]) {
		if (pattern === undefined) continue
		if (!text(pattern, 200)) return null
		try {
			new RegExp(pattern)
		} catch {
			return null
		}
	}
	return {
		id: value.id,
		name: value.name.trim(),
		query: value.query.trim(),
		mark: value.mark,
		color: value.color,
		bg: value.bg,
		...(logoSrc ? { logoSrc } : {}),
		...(typeof value.category === 'string' ? { category: value.category } : {}),
		...(typeof value.pattern === 'string' ? { pattern: value.pattern } : {}),
		...(typeof value.categoryPattern === 'string'
			? { categoryPattern: value.categoryPattern }
			: {}),
		...(text(value.description, 160) ? { description: value.description } : {}),
		...(value.fuel === true ? { fuel: true } : {}),
		...(value.food === true ? { food: true } : {}),
	}
}

export function parseBrandCatalog(
	value: unknown,
	baseUrl = CATALOG_URL,
): BrandCatalog {
	if (
		!record(value) ||
		value.version !== 1 ||
		!Array.isArray(value.categories) ||
		!Array.isArray(value.brands) ||
		!value.brands.length ||
		value.brands.length > 5000
	)
		throw new Error('브랜드 목록 형식이 올바르지 않아요.')
	const categories = new Map<string, Category>([
		['all', { id: 'all', name: '전체' }],
	])
	for (const c of value.categories) {
		if (!record(c) || !validId(c.id) || !text(c.name, 30))
			throw new Error('브랜드 분류를 확인해주세요.')
		if (c.id !== 'all' && categories.has(c.id))
			throw new Error('중복된 브랜드 분류예요.')
		categories.set(c.id, { id: c.id, name: c.name })
	}
	const brands: Brand[] = [],
		ids = new Set<string>()
	for (const item of value.brands) {
		const brand = readBrand(item, baseUrl)
		if (
			!brand ||
			ids.has(brand.id) ||
			(brand.category && !categories.has(brand.category))
		)
			throw new Error('브랜드 정보를 확인해주세요.')
		brands.push(brand)
		ids.add(brand.id)
	}
	return { version: 1, brands, categories: [...categories.values()] }
}

export function mergeBrands(base: Brand[], updates: Brand[]) {
	return [
		...new Map([...base, ...updates].map(brand => [brand.id, brand])).values(),
	]
}

export async function requestBrandCatalog(
	url: string,
	signal: AbortSignal,
	fetcher = fetch,
) {
	const controller = new AbortController()
	const abort = () => controller.abort()
	if (signal.aborted) controller.abort()
	signal.addEventListener('abort', abort, { once: true })
	const timeout = setTimeout(abort, 5000)
	try {
		const response = await fetcher(url, {
			signal: controller.signal,
			cache: 'no-cache',
		})
		if (!response.ok) throw new Error('브랜드 목록을 불러오지 못했어요.')
		return parseBrandCatalog(await response.json(), url)
	} finally {
		clearTimeout(timeout)
		signal.removeEventListener('abort', abort)
	}
}
