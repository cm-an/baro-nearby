'use client'

import { useEffect, useRef, useState } from 'react'
import {
	SEARCH_SHORTCUTS_KEY,
	type SearchShortcut,
} from '../model/searchShortcuts'
import {
	createGuestSearchShortcutsStore,
	saveGuestSearchShortcut,
	removeGuestSearchShortcut,
} from '../model/guestSearchStorage'
import {
	browserGuestStorageLock,
	type GuestStorageSnapshot,
} from '../model/guestTravelStorage'

type Store = ReturnType<typeof createGuestSearchShortcutsStore>
export function useSearchShortcuts(notify: (message: string) => void) {
	const [snapshot, setSnapshot] = useState<
		GuestStorageSnapshot<SearchShortcut[]>
	>({ value: [], ready: false, readOnly: false, warning: '' })
	const store = useRef<Store | null>(null)
	useEffect(() => {
		const active = createGuestSearchShortcutsStore({
			readRaw: key => localStorage.getItem(key),
			writeRaw: (key, raw) => localStorage.setItem(key, raw),
			withLock: browserGuestStorageLock(),
		})
		store.current = active
		const update = () => setSnapshot(active.getSnapshot())
		const unsubscribe = active.subscribe(update)
		active.refresh()
		update()
		const onStorage = (event: StorageEvent) => {
			if (event.storageArea && event.storageArea !== localStorage) return
			if (event.key === SEARCH_SHORTCUTS_KEY || event.key === null)
				active.refresh()
		}
		window.addEventListener('storage', onStorage)
		return () => {
			unsubscribe()
			window.removeEventListener('storage', onStorage)
		}
	}, [])
	return {
		items: snapshot.value,
		ready: snapshot.ready,
		readOnly: snapshot.readOnly,
		warning: snapshot.warning,
		storageAvailable: !snapshot.memoryOnly,
		async save(
			item: SearchShortcut,
			original?: SearchShortcut | null,
		): Promise<string | null> {
			const active = store.current
			if (!active) return '검색 조합을 불러온 후 다시 시도해주세요.'
			const baseline =
				original === undefined
					? snapshot.value.find(value => value.id === item.id) || null
					: original
			try {
				const error = await active.update(
					saveGuestSearchShortcut(item, baseline),
				)
				if (error) return error
				const state = active.getSnapshot()
				const saved = state.value.find(value => value.id === item.id)!
				notify(
					state.memoryOnly
						? state.warning
						: `${saved.name} 검색 조합을 저장했어요`,
				)
				return null
			} catch (error) {
				return error instanceof Error
					? error.message
					: '검색 조건을 확인해주세요.'
			}
		},
		async remove(id: string): Promise<string | null> {
			const active = store.current
			if (!active) return '검색 조합을 불러온 후 다시 시도해주세요.'
			const error = await active.update(removeGuestSearchShortcut(id))
			if (error) return error
			const state = active.getSnapshot()
			notify(state.memoryOnly ? state.warning : '검색 조합을 삭제했어요')
			return null
		},
	}
}
