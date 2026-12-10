'use client'

import { useEffect, useRef, useState } from 'react'
import { BRAND_GROUPS_KEY, type BrandGroup } from '../model/brandGroups'
import {
	createGuestBrandGroupsStore,
	saveGuestBrandGroup,
	removeGuestBrandGroup,
} from '../model/guestSearchStorage'
import {
	browserGuestStorageLock,
	type GuestStorageSnapshot,
} from '../model/guestTravelStorage'

type Store = ReturnType<typeof createGuestBrandGroupsStore>
export function useBrandGroups() {
	const [snapshot, setSnapshot] = useState<GuestStorageSnapshot<BrandGroup[]>>({
		value: [],
		ready: false,
		readOnly: false,
		warning: '',
	})
	const store = useRef<Store | null>(null)
	useEffect(() => {
		const active = createGuestBrandGroupsStore({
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
			if (event.key === BRAND_GROUPS_KEY || event.key === null) active.refresh()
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
			value: BrandGroup,
			original?: BrandGroup | null,
		): Promise<
			| { group: BrandGroup; persisted: boolean; message: string }
			| { error: string }
		> {
			const active = store.current
			if (!active)
				return { error: '브랜드 묶음을 불러온 후 다시 시도해주세요.' }
			const baseline =
				original === undefined
					? snapshot.value.find(item => item.id === value.id) || null
					: original
			try {
				const error = await active.update(saveGuestBrandGroup(value, baseline))
				if (error) return { error }
				const state = active.getSnapshot()
				return {
					group: state.value.find(item => item.id === value.id)!,
					persisted: !state.memoryOnly,
					message: state.warning,
				}
			} catch (error) {
				return {
					error:
						error instanceof Error
							? error.message
							: '브랜드와 이름을 확인해주세요.',
				}
			}
		},
		async remove(
			id: string,
		): Promise<{ persisted: boolean; message: string } | { error: string }> {
			const active = store.current
			if (!active)
				return { error: '브랜드 묶음을 불러온 후 다시 시도해주세요.' }
			const error = await active.update(removeGuestBrandGroup(id))
			if (error) return { error }
			const state = active.getSnapshot()
			return { persisted: !state.memoryOnly, message: state.warning }
		},
	}
}
