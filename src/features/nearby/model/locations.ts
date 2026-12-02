import type { LocationPoint, SavedLocation } from './types.ts'

export const LOCATIONS_STORAGE_KEY = 'baro.locations.v1'
const cleanText = (
	value: unknown,
	max: number,
	empty = false,
): value is string =>
	typeof value === 'string' &&
	(empty || !!value.trim()) &&
	value.length <= max &&
	!/[\u0000-\u001f\u007f]/.test(value)
const normalizedName = (name: string) =>
	name.normalize('NFC').trim().replace(/\s+/g, ' ')

export function readLocationPoint(value: unknown): LocationPoint | null {
	if (!value || typeof value !== 'object') return null
	const v = value as Record<string, unknown>
	if (
		!cleanText(v.name, 200) ||
		!cleanText(v.address, 500, true) ||
		typeof v.lat !== 'number' ||
		!Number.isFinite(v.lat) ||
		Math.abs(v.lat) > 90 ||
		typeof v.lng !== 'number' ||
		!Number.isFinite(v.lng) ||
		Math.abs(v.lng) > 180
	)
		return null
	return {
		name: normalizedName(v.name),
		address: v.address.trim(),
		lat: v.lat,
		lng: v.lng,
	}
}

function readSavedLocation(value: unknown): SavedLocation | null {
	const point = readLocationPoint(value)
	const id = (value as { id?: unknown } | null)?.id
	if (
		!point ||
		point.name.length > 20 ||
		typeof id !== 'string' ||
		!/^[a-z0-9][a-z0-9-]{0,79}$/i.test(id)
	)
		return null
	return { id, ...point }
}

export function restoreSavedLocations(raw: string | null): SavedLocation[] {
	try {
		const data = JSON.parse(raw || 'null')
		if (data?.version !== 1 || !Array.isArray(data.items)) return []
		const items: SavedLocation[] = []
		for (const value of data.items.slice(0, 100)) {
			const item = readSavedLocation(value)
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

export function serializeSavedLocations(items: SavedLocation[]) {
	return JSON.stringify({
		version: 1,
		items: items.map(readSavedLocation).filter(Boolean),
	})
}

export function upsertSavedLocation(
	items: SavedLocation[],
	value: SavedLocation,
) {
	const item = readSavedLocation(value)
	if (!item) throw new Error('위치와 1~20글자의 이름을 확인해주세요.')
	if (
		items.some(
			saved =>
				saved.id !== item.id &&
				saved.name.toLowerCase() === item.name.toLowerCase(),
		)
	)
		throw new Error('같은 이름의 위치가 있어요. 다른 이름을 입력해주세요.')
	const exists = items.some(saved => saved.id === item.id)
	if (!exists && items.length >= 20)
		throw new Error('위치는 최대 20개까지 저장할 수 있어요.')
	return exists
		? items.map(saved => (saved.id === item.id ? item : saved))
		: [...items, item]
}
