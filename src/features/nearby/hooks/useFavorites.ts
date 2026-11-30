'use client'

import { useEffect, useState } from 'react'
import { DEFAULT_FAVORITES } from '../model/catalog'
import { restoreFavorites } from '../model/search'

const STORAGE_KEY = 'baro.favorites.v1'

export function useFavorites(notify: (message: string) => void) {
	const [favorites, setFavorites] = useState(DEFAULT_FAVORITES)
	useEffect(() => {
		try {
			setFavorites(restoreFavorites(localStorage.getItem(STORAGE_KEY)))
		} catch {
			notify('기기 저장 공간을 사용할 수 없어 이번 방문에서만 유지돼요.')
		}
	}, [notify])

	function save(next: string[]) {
		setFavorites(next)
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
		} catch {
			notify('기기 저장 공간을 사용할 수 없어 이번 방문에서만 유지돼요.')
		}
	}
	return {
		favorites,
		toggle(id: string) {
			save(
				favorites.includes(id)
					? favorites.filter(f => f !== id)
					: [...favorites, id],
			)
		},
		move(id: string, delta: number) {
			const next = [...favorites],
				index = next.indexOf(id),
				target = index + delta
			if (index < 0 || target < 0 || target >= next.length) return
			;[next[index], next[target]] = [next[target], next[index]]
			save(next)
		},
	}
}
