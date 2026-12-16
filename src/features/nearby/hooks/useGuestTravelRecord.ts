'use client'

import { useEffect, useRef, useState } from 'react'
import {
	TRAVEL_KEY,
	LEGACY_TRAVEL_KEY,
	restoreTravelRecord,
	type TravelIndex,
	type TravelRecord,
} from '../model/travel'
import {
	browserGuestStorageLock,
	changeGuestTravelRecord,
	createGuestStorage,
	type GuestStorageSnapshot,
} from '../model/guestTravelStorage'

type RecordStore = ReturnType<typeof createGuestStorage<TravelRecord>>
const stores = new Map<string, RecordStore>()
const emptyRecord = (index: TravelIndex): TravelRecord => ({
	version: 2,
	boundaryVersion: index.boundaryVersion,
	visitedDistrictIds: [],
})

function getGuestRecordStore(index: TravelIndex) {
	let store = stores.get(index.boundaryVersion)
	if (!store) {
		store = createGuestStorage<TravelRecord>({
			key: TRAVEL_KEY,
			initial: emptyRecord(index),
			read() {
				const saved = localStorage.getItem(TRAVEL_KEY)
				const restored = restoreTravelRecord(
					saved,
					index,
					saved === null ? localStorage.getItem(LEGACY_TRAVEL_KEY) : null,
				)
				return {
					...restored,
					value: restored.record,
					needsWrite: restored.migrated,
				}
			},
			write: value => localStorage.setItem(TRAVEL_KEY, JSON.stringify(value)),
			withLock: browserGuestStorageLock(),
		})
		stores.set(index.boundaryVersion, store)
	}
	return store
}

export function useGuestTravelRecord(index: TravelIndex) {
	const [snapshot, setSnapshot] = useState<GuestStorageSnapshot<TravelRecord>>({
		value: emptyRecord(index),
		ready: false,
		readOnly: false,
		warning: '',
	})
	const store = useRef<RecordStore | null>(null)
	useEffect(() => {
		const active = getGuestRecordStore(index)
		store.current = active
		const update = () => setSnapshot(active.getSnapshot())
		const unsubscribe = active.subscribe(update)
		active.refresh()
		update()
		const onStorage = (event: StorageEvent) => {
			if (event.storageArea && event.storageArea !== localStorage) return
			if (
				event.key === TRAVEL_KEY ||
				event.key === LEGACY_TRAVEL_KEY ||
				event.key === null
			)
				active.refresh()
		}
		window.addEventListener('storage', onStorage)
		return () => {
			unsubscribe()
			window.removeEventListener('storage', onStorage)
		}
	}, [index])
	return {
		record: snapshot.value,
		ready: snapshot.ready,
		readOnly: snapshot.readOnly,
		warning: snapshot.warning,
		async save(next: TravelRecord) {
			const active = store.current
			if (!active) return '방문 기록을 불러온 후 다시 시도해주세요.'
			const error = await active.update(
				changeGuestTravelRecord(snapshot.value, next),
			)
			const saved = active.getSnapshot()
			return error || (saved.memoryOnly ? saved.warning : null)
		},
	}
}
