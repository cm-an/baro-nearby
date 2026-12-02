'use client'

import { useEffect, useRef, useState } from 'react'
import {
	SEARCH_SHORTCUTS_KEY,
	restoreSearchShortcuts,
	serializeSearchShortcuts,
	upsertSearchShortcut,
	type SearchShortcut,
} from '../model/searchShortcuts'

export function useSearchShortcuts(notify: (message: string) => void) {
	const [items, setItems] = useState<SearchShortcut[]>([])
	const [ready, setReady] = useState(false)
	const [storageAvailable, setStorageAvailable] = useState(true)
	const current = useRef(items)
	useEffect(() => {
		try {
			current.current = restoreSearchShortcuts(
				localStorage.getItem(SEARCH_SHORTCUTS_KEY),
			)
			setItems(current.current)
		} catch {
			setStorageAvailable(false)
		}
		setReady(true)
	}, [])
	function persist(next: SearchShortcut[], message: string) {
		current.current = next
		setItems(next)
		try {
			localStorage.setItem(SEARCH_SHORTCUTS_KEY, serializeSearchShortcuts(next))
			setStorageAvailable(true)
			notify(message)
		} catch {
			setStorageAvailable(false)
			notify('검색 조합을 기기에 저장하지 못했어요. 이번 방문에서만 유지돼요.')
		}
	}
	return {
		items,
		ready,
		storageAvailable,
		save(item: SearchShortcut): string | null {
			if (!ready) return '검색 조합을 불러온 후 다시 시도해주세요.'
			try {
				persist(
					upsertSearchShortcut(current.current, item),
					`${item.name} 검색 조합을 저장했어요`,
				)
				return null
			} catch (error) {
				return error instanceof Error
					? error.message
					: '검색 조건을 확인해주세요.'
			}
		},
		remove(id: string) {
			if (!ready) return
			persist(
				current.current.filter(item => item.id !== id),
				'검색 조합을 삭제했어요',
			)
		},
	}
}
