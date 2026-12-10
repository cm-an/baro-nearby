'use client'

import { useEffect, useRef, useState } from 'react'
import { LOCATIONS_STORAGE_KEY } from '../model/locations'
import {
	createGuestLocationsStore,
	removeGuestLocation,
	saveGuestLocation,
} from '../model/guestNearbyStorage'
import {
	browserGuestStorageLock,
	type GuestStorageSnapshot,
} from '../model/guestTravelStorage'
import type { SavedLocation } from '../model/types'
import type { SavedLocationPersistence } from '../model/locationStorage'

type Store = ReturnType<typeof createGuestLocationsStore>

export function useSavedLocations() {
	const [snapshot, setSnapshot] = useState<
		GuestStorageSnapshot<SavedLocation[]>
	>({
		value: [],
		ready: false,
		readOnly: false,
		warning: '',
	})
	const store = useRef<Store | null>(null)
	useEffect(() => {
		const active = createGuestLocationsStore({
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
			if (event.key === LOCATIONS_STORAGE_KEY || event.key === null)
				active.refresh()
		}
		window.addEventListener('storage', onStorage)
		return () => {
			unsubscribe()
			window.removeEventListener('storage', onStorage)
		}
	}, [])
	return {
		locations: snapshot.value,
		ready: snapshot.ready,
		readOnly: snapshot.readOnly,
		storageAvailable: !snapshot.memoryOnly,
		async save(
			value: SavedLocation,
			original?: SavedLocation | null,
		): Promise<
			| ({ location: SavedLocation } & SavedLocationPersistence)
			| { error: string }
		> {
			const active = store.current
			if (!active)
				return { error: '저장한 위치를 불러온 후 다시 시도해주세요.' }
			const baseline =
				original === undefined
					? snapshot.value.find(item => item.id === value.id) || null
					: original
			try {
				const error = await active.update(saveGuestLocation(value, baseline))
				if (error) return { error }
				const state = active.getSnapshot()
				const location = state.value.find(item => item.id === value.id)!
				return {
					location,
					persisted: !state.memoryOnly,
					message: state.warning || `${location.name} 위치를 저장했어요`,
				}
			} catch (error) {
				return {
					error:
						error instanceof Error
							? error.message
							: '위치 정보를 확인해주세요.',
				}
			}
		},
		async remove(
			id: string,
		): Promise<SavedLocationPersistence | { error: string }> {
			const active = store.current
			if (!active)
				return { error: '저장한 위치를 불러온 후 다시 시도해주세요.' }
			const location = snapshot.value.find(item => item.id === id)
			if (!location) return { error: '삭제할 위치를 찾지 못했어요.' }
			const error = await active.update(removeGuestLocation(id))
			if (error) return { error }
			const state = active.getSnapshot()
			return {
				persisted: !state.memoryOnly,
				message: state.warning || `${location.name} 위치를 삭제했어요`,
			}
		},
	}
}
