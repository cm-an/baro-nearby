'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
	createSearchFavorite,
	createPlaceFavorite,
	isPlaceFavorite,
	refreshFavorites,
} from '../model/favorites'
import {
	createGuestFavoritesStore,
	FAVORITES_STORAGE_KEY,
	FAVORITES_LEGACY_KEYS,
	moveGuestFavorite,
	saveGuestFavoriteNotes,
	setGuestFavorite,
} from '../model/guestNearbyStorage'
import {
	browserGuestStorageLock,
	type GuestStorageSnapshot,
} from '../model/guestTravelStorage'
import type { Brand, Favorite, Place, PlaceFavorite } from '../model/types'

type Store = ReturnType<typeof createGuestFavoritesStore>

export function useFavorites(
	notify: (message: string) => void,
	brands: Brand[],
	legacyBrands: Brand[],
	persistRefresh = true,
) {
	const [snapshot, setSnapshot] = useState<GuestStorageSnapshot<Favorite[]>>({
		value: [],
		ready: false,
		readOnly: false,
		warning: '',
	})
	const store = useRef<Store | null>(null)
	const configuration = useRef({
		brands,
		legacyBrands,
		persistRefresh,
		active: false,
	})
	const previousCatalog = useRef({ brands, legacyBrands, persistRefresh })
	configuration.current = {
		brands,
		legacyBrands,
		persistRefresh,
		active: configuration.current.active,
	}
	useEffect(() => {
		configuration.current.active = true
		const active = createGuestFavoritesStore({
			readRaw: key => localStorage.getItem(key),
			writeRaw: (key, raw) => {
				if (
					!configuration.current.active ||
					!configuration.current.persistRefresh
				)
					throw new Error('기기 저장 작업이 종료됐어요.')
				localStorage.setItem(key, raw)
			},
			withLock: browserGuestStorageLock(),
			brands: () => configuration.current.brands,
			legacyBrands: () => configuration.current.legacyBrands,
			allowMigration: () => configuration.current.persistRefresh,
		})
		store.current = active
		let previous = active.getSnapshot()
		const update = () => {
			const next = active.getSnapshot()
			setSnapshot(next)
			if (next.warning && next.warning !== previous.warning)
				notify(next.warning)
			previous = next
		}
		const unsubscribe = active.subscribe(update)
		active.refresh()
		update()
		const onStorage = (event: StorageEvent) => {
			if (event.storageArea && event.storageArea !== localStorage) return
			if (
				event.key === null ||
				event.key === FAVORITES_STORAGE_KEY ||
				FAVORITES_LEGACY_KEYS.some(key => event.key === key)
			)
				active.refresh()
		}
		window.addEventListener('storage', onStorage)
		return () => {
			configuration.current.active = false
			unsubscribe()
			window.removeEventListener('storage', onStorage)
		}
	}, [notify])
	useEffect(() => {
		const previous = previousCatalog.current
		previousCatalog.current = { brands, legacyBrands, persistRefresh }
		if (
			previous.brands === brands &&
			previous.legacyBrands === legacyBrands &&
			previous.persistRefresh === persistRefresh
		)
			return
		store.current?.refresh()
	}, [brands, legacyBrands, persistRefresh])
	const favorites = useMemo(
		() => refreshFavorites(snapshot.value, brands),
		[snapshot.value, brands],
	)
	async function change(
		mutation: (latest: Favorite[]) => Favorite[],
		message?: string,
	) {
		const active = store.current
		if (!active) return '저장한 브랜드 목록을 불러온 후 다시 시도해주세요.'
		const error = await active.update(mutation)
		if (error) notify(error)
		else if (!active.getSnapshot().warning && message) notify(message)
		return error
	}
	async function toggle(favorite: Favorite) {
		const enabled = !favorites.some(item => item.id === favorite.id)
		return change(
			setGuestFavorite(favorite, enabled),
			`${favorite.name} ${enabled ? '즐겨찾기에 추가했어요' : '즐겨찾기를 해제했어요'}`,
		)
	}
	return {
		ready: snapshot.ready,
		favorites,
		storageAvailable: !snapshot.memoryOnly,
		migrationPending: snapshot.readOnly,
		toggle,
		async savePlaceNotes(
			id: string,
			note: string,
			tags: string[],
			original?: PlaceFavorite,
		) {
			const baseline =
				original ||
				favorites.find(item => isPlaceFavorite(item) && item.id === id)
			if (!baseline || !isPlaceFavorite(baseline))
				return '저장한 개별 매장을 확인해주세요.'
			try {
				return await change(
					saveGuestFavoriteNotes(baseline, note, tags),
					'메모와 태그를 저장했어요',
				)
			} catch (error) {
				return error instanceof Error
					? error.message
					: '메모와 태그를 확인해주세요.'
			}
		},
		async togglePlace(place: Place, brand: Brand) {
			const favorite = createPlaceFavorite(place, brand, brands)
			if (favorite) return toggle(favorite)
			notify('실제 검색 결과의 매장만 저장할 수 있어요.')
			return '실제 매장을 선택해주세요.'
		},
		async saveQuery(query: string) {
			const favorite = createSearchFavorite(query, brands)
			if (!favorite) {
				notify('1~60글자의 가게 이름이나 검색어를 입력해 주세요.')
				return null
			}
			const error = await change(
				setGuestFavorite(favorite, true),
				`${favorite.name} 검색을 저장했어요`,
			)
			return error ? null : favorite
		},
		async move(id: string, delta: number) {
			const index = favorites.findIndex(item => item.id === id)
			const neighbor = favorites[index + delta]
			if (index < 0 || !neighbor) return null
			return change(
				moveGuestFavorite(id, neighbor.id, delta < 0 ? 'before' : 'after'),
			)
		},
	}
}
