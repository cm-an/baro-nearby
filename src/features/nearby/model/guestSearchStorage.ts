import {
	BRAND_GROUPS_KEY,
	restoreBrandGroups,
	serializeBrandGroups,
	upsertBrandGroup,
	type BrandGroup,
} from './brandGroups.ts'
import {
	SEARCH_SHORTCUTS_KEY,
	restoreSearchShortcuts,
	serializeSearchShortcuts,
	upsertSearchShortcut,
	type SearchShortcut,
} from './searchShortcuts.ts'
import {
	createGuestStorage,
	type GuestStorageLock,
} from './guestTravelStorage.ts'

type Options = {
	readRaw: (key: string) => string | null
	writeRaw: (key: string, raw: string) => void
	withLock?: GuestStorageLock
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// The legacy display readers recover individual valid rows. Writes require an
// intact document so neither an unknown version nor a dropped row is erased.
function readList<T>(raw: string | null, restore: (raw: string | null) => T[]) {
	if (raw === null) return []
	const data = JSON.parse(raw)
	if (
		!data ||
		typeof data !== 'object' ||
		Array.isArray(data) ||
		data.version !== 1 ||
		!Array.isArray(data.items) ||
		data.items.length > 20
	)
		throw new Error('Unsupported search list')
	const items = restore(raw)
	if (items.length !== data.items.length) throw new Error('Invalid search list')
	return items
}
function createListStore<T>(
	options: Options,
	key: string,
	restore: (raw: string | null) => T[],
	serialize: (items: T[]) => string,
	label: string,
) {
	let last: T[] = []
	return createGuestStorage<T[]>({
		key,
		initial: [],
		withLock: options.withLock,
		retryMemoryOnUpdate: true,
		read() {
			const raw = options.readRaw(key)
			try {
				last = readList(raw, restore)
				return { value: last, readOnly: false, warning: '' }
			} catch {
				return {
					value: last,
					readOnly: true,
					warning: `기기 ${label} 형식을 확인할 수 없어 원본을 유지하고 편집을 잠갔어요.`,
				}
			}
		},
		write: items => options.writeRaw(key, serialize(items)),
	})
}
export const createGuestSearchShortcutsStore = (options: Options) =>
	createListStore(
		options,
		SEARCH_SHORTCUTS_KEY,
		restoreSearchShortcuts,
		serializeSearchShortcuts,
		'검색 조합',
	)
export const createGuestBrandGroupsStore = (options: Options) =>
	createListStore(
		options,
		BRAND_GROUPS_KEY,
		restoreBrandGroups,
		serializeBrandGroups,
		'브랜드 묶음',
	)

export function saveGuestSearchShortcut(
	value: SearchShortcut,
	original: SearchShortcut | null = null,
) {
	const desired = upsertSearchShortcut([], value)[0]
	const previous = original && upsertSearchShortcut([], original)[0]
	if (previous && previous.id !== desired.id)
		throw new Error('수정할 검색 조합을 확인해주세요.')
	const nameChanged = previous?.name !== desired.name
	const conditionsChanged =
		!previous ||
		!same(previous.preferences, desired.preferences) ||
		previous.categoryName !== desired.categoryName
	return (latest: SearchShortcut[]) => {
		const stored = latest.find(item => item.id === desired.id)
		if (!previous) {
			if (stored) {
				if (same(stored, desired)) return latest
				throw new Error(
					'다른 탭에서 이미 추가한 검색 조합이에요. 목록을 확인해주세요.',
				)
			}
			return upsertSearchShortcut(latest, desired)
		}
		if (!stored)
			throw new Error(
				'다른 탭에서 삭제한 검색 조합이에요. 목록을 확인해주세요.',
			)
		return upsertSearchShortcut(latest, {
			...stored,
			...(nameChanged ? { name: desired.name } : {}),
			...(conditionsChanged
				? {
						preferences: desired.preferences,
						categoryName: desired.categoryName,
					}
				: {}),
		})
	}
}
export function saveGuestBrandGroup(
	value: BrandGroup,
	original: BrandGroup | null = null,
) {
	const desired = upsertBrandGroup([], value)[0]
	const previous = original && upsertBrandGroup([], original)[0]
	if (previous && previous.id !== desired.id)
		throw new Error('수정할 브랜드 묶음을 확인해주세요.')
	const nameChanged = previous?.name !== desired.name
	// Catalog logo/name refreshes are display data, not a changed selection.
	const brandsChanged =
		!previous ||
		!same(
			previous.brands.map(b => b.id),
			desired.brands.map(b => b.id),
		)
	return (latest: BrandGroup[]) => {
		const stored = latest.find(item => item.id === desired.id)
		if (!previous) {
			if (stored) {
				if (same(stored, desired)) return latest
				throw new Error(
					'다른 탭에서 이미 추가한 브랜드 묶음이에요. 목록을 확인해주세요.',
				)
			}
			return upsertBrandGroup(latest, desired)
		}
		if (!stored)
			throw new Error(
				'다른 탭에서 삭제한 브랜드 묶음이에요. 목록을 확인해주세요.',
			)
		return upsertBrandGroup(latest, {
			...stored,
			...(nameChanged ? { name: desired.name } : {}),
			...(brandsChanged ? { brands: desired.brands } : {}),
		})
	}
}
export const removeGuestSearchShortcut =
	(id: string) => (latest: SearchShortcut[]) =>
		latest.filter(item => item.id !== id)
export const removeGuestBrandGroup = (id: string) => (latest: BrandGroup[]) =>
	latest.filter(item => item.id !== id)
