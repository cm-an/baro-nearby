'use client'
import { useMemo } from 'react'
import { useFavorites } from './useFavorites'
import type { useAccountNearby } from './useAccountNearby'
import type { useSavedLocations } from './useSavedLocations'
import {
	createPlaceFavorite,
	createSearchFavorite,
	refreshFavorites,
} from '../model/favorites'
import { upsertSavedLocation } from '../model/locations'
import type {
	Brand,
	Favorite,
	Place,
	PlaceFavorite,
	SavedLocation,
} from '../model/types'

export function useNearbyPersonalization(
	account: ReturnType<typeof useAccountNearby>,
	guestLocations: ReturnType<typeof useSavedLocations>,
	brands: Brand[],
	legacyBrands: Brand[],
	notify: (message: string) => void,
) {
	const guest = useFavorites(notify, brands, legacyBrands, !account.auth.user)
	const server = !!account.auth.user
	const favorites = useMemo(
		() =>
			server
				? refreshFavorites(account.state.profile.favorites, brands)
				: guest.favorites,
		[server, account.state.profile.favorites, brands, guest.favorites],
	)
	const locations = server
		? account.state.profile.locations
		: guestLocations.locations
	const readOnly = server ? account.readOnly : guest.migrationPending
	async function run(work: () => Promise<string | null>, message?: string) {
		const error = await work()
		if (error) notify(error)
		else if (message) notify(message)
		return error
	}
	async function toggle(item: Favorite) {
		if (!server) {
			return guest.toggle(item)
		}
		const enabled = !favorites.some(v => v.id === item.id)
		return run(
			() => account.store!.setFavorite(item, enabled),
			`${item.name} ${enabled ? '즐겨찾기에 추가했어요' : '즐겨찾기를 해제했어요'}`,
		)
	}
	return {
		favorites,
		locations,
		readOnly,
		guest: { favorites: guest.favorites, locations: guestLocations.locations },
		guestReady:
			guest.ready &&
			!guest.migrationPending &&
			guestLocations.ready &&
			!guestLocations.readOnly,
		storageAvailable: server ? account.state.connected : guest.storageAvailable,
		migrationPending: !server && guest.migrationPending,
		storageLabel: server
			? account.state.connected
				? '로그인한 계정에 저장돼요. 다른 기기에서도 동기화할 수 있어요.'
				: '계정 연결을 확인하고 있어요. 저장된 기록은 읽기 전용이에요.'
			: undefined,
		toggle,
		async togglePlace(place: Place, brand: Brand) {
			const favorite = createPlaceFavorite(place, brand, brands)
			if (!favorite) {
				notify('실제 검색 결과의 매장만 저장할 수 있어요.')
				return '실제 매장을 선택해주세요.'
			}
			return toggle(favorite)
		},
		async saveQuery(query: string) {
			if (!server) return guest.saveQuery(query)
			const favorite = createSearchFavorite(query, brands)
			if (!favorite) {
				notify('1~60글자의 가게 이름이나 검색어를 입력해주세요.')
				return null
			}
			if (favorites.some(item => item.id === favorite.id)) return favorite
			const error = await run(
				() => account.store!.setFavorite(favorite, true),
				`${favorite.name} 검색을 저장했어요`,
			)
			return error ? null : favorite
		},
		async savePlaceNotes(
			id: string,
			note: string,
			tags: string[],
			original?: PlaceFavorite,
		) {
			return server
				? run(
						() => account.store!.saveNotes(id, note, tags),
						'메모와 태그를 저장했어요',
					)
				: guest.savePlaceNotes(id, note, tags, original)
		},
		async move(id: string, delta: number) {
			if (server) return run(() => account.store!.moveFavorite(id, delta))
			return guest.move(id, delta)
		},
		async saveLocation(
			value: SavedLocation,
			original?: SavedLocation | null,
		): Promise<{ location: SavedLocation } | { error: string }> {
			if (!server) {
				const result = await guestLocations.save(value, original)
				if ('location' in result) notify(result.message)
				return result
			}
			try {
				const location = upsertSavedLocation(locations, value).find(
					v => v.id === value.id,
				)!
				const error = await run(
					() =>
						account.store!.saveLocation(
							location,
							locations.some(v => v.id === value.id),
						),
					`${location.name} 위치를 저장했어요`,
				)
				return error ? { error } : { location }
			} catch (error) {
				return {
					error:
						error instanceof Error ? error.message : '위치를 확인해주세요.',
				}
			}
		},
		async removeLocation(id: string) {
			if (server)
				return run(
					() => account.store!.removeLocation(id),
					'저장한 위치를 삭제했어요',
				)
			const result = await guestLocations.remove(id)
			if ('error' in result) return result.error
			notify(result.message)
			return null
		},
	}
}
