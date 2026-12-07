'use client'

import { useEffect, useRef, useState } from 'react'
import {
	createSearchFavorite,
	createPlaceFavorite,
	restoreFavoritesList,
	serializeFavoritesList,
	hasUnresolvedLegacyBrands,
	refreshFavorites,
	updatePlaceFavoriteNotes,
} from '../model/favorites'
import type { Brand, Favorite, Place } from '../model/types'
import { mergeBrands } from '../model/brandCatalog'
import { readStoredFavorites } from '../model/nearbyProfile'

const STORAGE_KEY = 'baro.favorites.v4'
const V3_KEY = 'baro.favorites.v3'
const PREVIOUS_KEY = 'baro.favorites.v2'
const LEGACY_KEY = 'baro.favorites.v1'

export function useFavorites(
	notify: (message: string) => void,
	brands: Brand[],
	legacyBrands: Brand[],
	persistRefresh = true,
) {
	const [favorites, setFavorites] = useState(() => restoreFavoritesList(null))
	const [storageAvailable, setStorageAvailable] = useState(true)
	const current = useRef(favorites)
	const initialized = useRef(false)
	const ready = useRef(false)
	const [migrationPending, setMigrationPending] = useState(false)
	useEffect(() => {
		try {
			if (initialized.current) {
				const next = refreshFavorites(current.current, brands)
				current.current = next
				setFavorites(next)
				if (persistRefresh)
					localStorage.setItem(STORAGE_KEY, serializeFavoritesList(next))
				return
			}
			const raw = localStorage.getItem(STORAGE_KEY)
			const v3 = localStorage.getItem(V3_KEY)
			const previous = localStorage.getItem(PREVIOUS_KEY)
			const legacy = localStorage.getItem(LEGACY_KEY)
			let validV4 = false
			try {
				const data = JSON.parse(raw || 'null')
				if (data && ![1, 2, 3, 4].includes(data.version))
					throw new Error('unsupported')
				validV4 = data?.version === 4 && Array.isArray(data.items)
				if (data?.version === 4) readStoredFavorites(raw!)
			} catch {
				if (raw) {
					setMigrationPending(true)
					notify(
						'기기 즐겨찾기 형식을 확인할 수 없어 원본을 유지하고 편집을 잠갔어요.',
					)
					return
				}
			}
			const migrationBrands = mergeBrands(legacyBrands, brands)
			if (
				!validV4 &&
				hasUnresolvedLegacyBrands(v3, previous, legacy, migrationBrands)
			) {
				setMigrationPending(true)
				return
			}
			const next = restoreFavoritesList(
				validV4 ? raw : v3,
				previous,
				legacy,
				validV4 ? brands : migrationBrands,
			)
			current.current = next
			setFavorites(next)
			initialized.current = true
			ready.current = true
			setMigrationPending(false)
			if (!validV4)
				localStorage.setItem(STORAGE_KEY, serializeFavoritesList(next))
		} catch {
			initialized.current = true
			ready.current = true
			setStorageAvailable(false)
			notify('기기 저장 공간을 사용할 수 없어 이번 방문에서만 유지돼요.')
		}
	}, [notify, brands, legacyBrands, persistRefresh])

	function save(next: Favorite[]) {
		if (!ready.current) {
			notify('저장한 브랜드 목록을 불러온 후 다시 시도해주세요.')
			return false
		}
		current.current = next
		setFavorites(next)
		try {
			localStorage.setItem(STORAGE_KEY, serializeFavoritesList(next))
			setStorageAvailable(true)
			return true
		} catch {
			setStorageAvailable(false)
			notify('기기 저장 공간을 사용할 수 없어 이번 방문에서만 유지돼요.')
			return false
		}
	}
	function toggle(favorite: Favorite) {
		const exists = current.current.some(item => item.id === favorite.id)
		if (
			save(
				exists
					? current.current.filter(item => item.id !== favorite.id)
					: [...current.current, favorite],
			)
		)
			notify(
				`${favorite.name} ${exists ? '즐겨찾기를 해제했어요' : '즐겨찾기에 추가했어요'}`,
			)
	}
	return {
		ready: ready.current,
		favorites,
		storageAvailable,
		migrationPending,
		toggle,
		savePlaceNotes(id: string, note: string, tags: string[]): string | null {
			if (!ready.current) return '즐겨찾기를 불러온 후 다시 시도해주세요.'
			try {
				const next = updatePlaceFavoriteNotes(current.current, id, note, tags)
				if (save(next)) notify('메모와 태그를 저장했어요')
				return null
			} catch (error) {
				return error instanceof Error
					? error.message
					: '메모와 태그를 확인해주세요.'
			}
		},
		togglePlace(place: Place, brand: Brand) {
			const favorite = createPlaceFavorite(place, brand, brands)
			if (favorite) toggle(favorite)
			else notify('실제 검색 결과의 매장만 저장할 수 있어요.')
		},
		saveQuery(query: string) {
			const favorite = createSearchFavorite(query, brands)
			if (!favorite) {
				notify('1~60글자의 가게 이름이나 검색어를 입력해 주세요.')
				return null
			}
			const existing = current.current.find(
				(item): item is Brand => !('kind' in item) && item.id === favorite.id,
			)
			if (existing) {
				notify('이미 저장한 검색어예요.')
				return existing
			}
			if (save([...current.current, favorite]))
				notify(`${favorite.name} 검색을 저장했어요`)
			return favorite
		},
		move(id: string, delta: number) {
			const next = [...current.current],
				index = next.findIndex(item => item.id === id),
				target = index + delta
			if (index < 0 || target < 0 || target >= next.length) return
			;[next[index], next[target]] = [next[target], next[index]]
			save(next)
		},
	}
}
