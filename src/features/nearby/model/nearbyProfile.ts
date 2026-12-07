import {
	isPlaceFavorite,
	restoreFavoritesList,
	serializeFavoritesList,
	updatePlaceFavoriteNotes,
} from './favorites.ts'
import { restoreSavedLocations, serializeSavedLocations } from './locations.ts'
import type { Favorite, SavedLocation } from './types.ts'

export type NearbyProfile = {
	revision: number
	favorites: Favorite[]
	locations: SavedLocation[]
	imports: string[]
}
export const emptyNearbyProfile = (): NearbyProfile => ({
	revision: 0,
	favorites: [],
	locations: [],
	imports: [],
})
export const NEARBY_FAVORITES_LIMIT = 1000
export function canonical(value: unknown): string {
	return JSON.stringify(value, (_key, v) =>
		v && typeof v === 'object' && !Array.isArray(v)
			? Object.fromEntries(
					Object.keys(v)
						.sort()
						.map(k => [k, v[k]]),
				)
			: v,
	)
}
export function readStoredFavorites(raw: string): Favorite[] {
	const value = JSON.parse(raw)
	if (
		value?.version !== 4 ||
		!Array.isArray(value.items) ||
		value.items.length > NEARBY_FAVORITES_LIMIT
	)
		throw new Error(
			'기기 즐겨찾기 형식이나 1,000개 한도를 확인해주세요. 원본은 유지돼요.',
		)
	const favorites = restoreFavoritesList(raw, null, null, [])
	if (
		canonical(JSON.parse(serializeFavoritesList(favorites))) !==
		canonical(value)
	)
		throw new Error('읽을 수 없는 즐겨찾기가 있어 원본을 유지했어요.')
	return favorites
}
export function readStoredLocations(raw: string): SavedLocation[] {
	const value = JSON.parse(raw)
	if (value?.version !== 1 || !Array.isArray(value.items))
		throw new Error('저장 위치 형식을 확인해주세요. 원본은 유지돼요.')
	const locations = restoreSavedLocations(raw)
	if (
		canonical(JSON.parse(serializeSavedLocations(locations))) !==
		canonical(value)
	)
		throw new Error('읽을 수 없는 저장 위치가 있어 원본을 유지했어요.')
	return locations
}
export function encodeNearbyProfile(profile: NearbyProfile) {
	return {
		version: 1,
		expectedRevision: profile.revision,
		favorites: JSON.parse(serializeFavoritesList(profile.favorites)).items,
		locations: profile.locations,
		imports: profile.imports,
	}
}
export function readNearbyProfile(raw: unknown): NearbyProfile {
	const value = raw as Record<string, unknown> | null
	if (
		!value ||
		value.version !== 1 ||
		!Number.isSafeInteger(value.revision) ||
		Number(value.revision) < 0 ||
		Number(value.revision) >= 2147483647 ||
		!Array.isArray(value.imports) ||
		value.imports.length > 1000 ||
		value.imports.some(
			v => typeof v !== 'string' || !/^[a-f0-9]{64}$/.test(v),
		) ||
		new Set(value.imports).size !== value.imports.length
	)
		throw new Error('계정 기록 형식을 확인할 수 없어 변경하지 않았어요.')
	return {
		revision: Number(value.revision),
		favorites: readStoredFavorites(
			JSON.stringify({ version: 4, items: value.favorites }),
		),
		locations: readStoredLocations(
			JSON.stringify({ version: 1, items: value.locations }),
		),
		imports: value.imports as string[],
	}
}
async function digest(value: unknown) {
	const bytes = await crypto.subtle.digest(
		'SHA-256',
		new TextEncoder().encode(canonical(value)),
	)
	return Array.from(new Uint8Array(bytes), v =>
		v.toString(16).padStart(2, '0'),
	).join('')
}
export async function nearbyImportId(
	guest: Pick<NearbyProfile, 'favorites' | 'locations'>,
) {
	return digest({
		favorites: guest.favorites.map(item =>
			isPlaceFavorite(item)
				? { id: item.id, note: item.note || '', tags: item.tags || [] }
				: { id: item.id },
		),
		locations: guest.locations,
	})
}
export async function mergeNearbyGuest(
	account: NearbyProfile,
	guest: Pick<NearbyProfile, 'favorites' | 'locations'>,
): Promise<NearbyProfile> {
	const receipt = await nearbyImportId(guest)
	if (account.imports.includes(receipt)) return account
	let favorites = [...account.favorites]
	for (const item of guest.favorites) {
		const prior = favorites.find(v => v.id === item.id)
		if (!prior) {
			favorites.push(item)
			continue
		}
		if (isPlaceFavorite(prior) && isPlaceFavorite(item)) {
			const note =
				!item.note || prior.note?.includes(item.note)
					? prior.note || ''
					: [prior.note, item.note].filter(Boolean).join('\n\n')
			favorites = updatePlaceFavoriteNotes(favorites, prior.id, note, [
				...new Map(
					[...(prior.tags || []), ...(item.tags || [])].map(tag => [
						tag.toLowerCase(),
						tag,
					]),
				).values(),
			])
		}
	}
	const locations = [...account.locations]
	for (const original of guest.locations) {
		if (
			locations.some(
				v =>
					v.name.toLowerCase() === original.name.toLowerCase() &&
					v.lat === original.lat &&
					v.lng === original.lng,
			)
		)
			continue
		let item = { ...original }
		if (locations.some(v => v.id === item.id))
			item.id = `import-${(await digest(original)).slice(0, 32)}`
		const sameId = locations.find(v => v.id === item.id)
		if (sameId) {
			if (sameId.lat === item.lat && sameId.lng === item.lng) continue
			throw new Error('가져올 위치 ID가 충돌해 원본을 유지했어요.')
		}
		let suffix = 1
		while (
			locations.some(v => v.name.toLowerCase() === item.name.toLowerCase())
		) {
			const tail = suffix === 1 ? ' (기기)' : ` (기기${suffix})`
			item.name = original.name.slice(0, 20 - tail.length) + tail
			suffix++
		}
		locations.push(item)
	}
	if (
		favorites.length > NEARBY_FAVORITES_LIMIT ||
		locations.length > 20 ||
		account.imports.length >= 1000
	)
		throw new Error(
			'계정 저장 한도를 초과해 가져오지 않았어요. 기기 기록은 그대로예요.',
		)
	const next = {
		...account,
		favorites,
		locations,
		imports: [...account.imports, receipt],
	}
	return readNearbyProfile({
		...encodeNearbyProfile(next),
		revision: next.revision,
	})
}
