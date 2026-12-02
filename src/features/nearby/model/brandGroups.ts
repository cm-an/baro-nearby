import { readBrand } from './brandCatalog.ts'
import type { Brand } from './types.ts'

export const BRAND_GROUPS_KEY = 'baro.groups.v1'
export const MAX_GROUP_BRANDS = 10
export type BrandGroup = { id: string; name: string; brands: Brand[] }

export function readBrandGroup(value: unknown): BrandGroup | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null
	const v = value as Record<string, unknown>
	if (
		typeof v.id !== 'string' ||
		!/^[a-z0-9][a-z0-9-]{0,79}$/i.test(v.id) ||
		typeof v.name !== 'string' ||
		v.name.length > 20 ||
		/[\u0000-\u001f\u007f]/.test(v.name) ||
		!Array.isArray(v.brands) ||
		!v.brands.length ||
		v.brands.length > MAX_GROUP_BRANDS
	)
		return null
	const name = v.name.normalize('NFC').trim().replace(/\s+/g, ' ')
	if (!name) return null
	const brands: Brand[] = []
	for (const candidate of v.brands) {
		const brand = readBrand(candidate)
		if (!brand || (candidate as Brand).custom) return null
		if (!brands.some(saved => saved.id === brand.id)) brands.push(brand)
	}
	return { id: v.id, name, brands }
}

export function resolveBrandGroup(
	group: BrandGroup,
	catalog: Brand[],
): BrandGroup {
	return {
		...group,
		brands: group.brands.map(
			saved => catalog.find(brand => brand.id === saved.id) || saved,
		),
	}
}

export function restoreBrandGroups(raw: string | null): BrandGroup[] {
	try {
		const data = JSON.parse(raw || 'null')
		if (data?.version !== 1 || !Array.isArray(data.items)) return []
		const items: BrandGroup[] = []
		for (const value of data.items.slice(0, 100)) {
			const item = readBrandGroup(value)
			if (
				item &&
				!items.some(
					saved =>
						saved.id === item.id ||
						saved.name.toLowerCase() === item.name.toLowerCase(),
				)
			)
				items.push(item)
			if (items.length === 20) break
		}
		return items
	} catch {
		return []
	}
}

export function serializeBrandGroups(items: BrandGroup[]) {
	return JSON.stringify({
		version: 1,
		items: items.map(readBrandGroup).filter(Boolean),
	})
}

export function upsertBrandGroup(items: BrandGroup[], value: BrandGroup) {
	const item = readBrandGroup(value)
	if (!item)
		throw new Error(
			`이름은 1~20글자, 브랜드는 1~${MAX_GROUP_BRANDS}개를 선택해주세요.`,
		)
	if (
		items.some(
			saved =>
				saved.id !== item.id &&
				saved.name.toLowerCase() === item.name.toLowerCase(),
		)
	)
		throw new Error(
			'같은 이름의 브랜드 묶음이 있어요. 다른 이름을 입력해주세요.',
		)
	const exists = items.some(saved => saved.id === item.id)
	if (!exists && items.length >= 20)
		throw new Error('브랜드 묶음은 최대 20개까지 저장할 수 있어요.')
	return exists
		? items.map(saved => (saved.id === item.id ? item : saved))
		: [...items, item]
}
