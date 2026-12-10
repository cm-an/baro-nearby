'use client'

import { useEffect, useRef, useState } from 'react'
import {
	restoreTravelPlaces,
	serializeTravelPlaces,
	TRAVEL_PLACES_KEY,
	TRAVEL_PLACE_PREFERENCES_KEY,
	restoreTravelTimelinePreference,
	serializeTravelTimelinePreference,
	type TravelPlace,
	type TravelVisit,
} from '../model/travelPlaces'
import {
	browserGuestStorageLock,
	createGuestStorage,
	removeGuestTravelPlace,
	removeGuestTravelVisit,
	saveGuestTravelPlace,
	saveGuestTravelVisit,
	type GuestStorageSnapshot,
} from '../model/guestTravelStorage'

type PlaceStore = ReturnType<typeof createGuestStorage<TravelPlace[]>>
let guestPlacesStore: PlaceStore | null = null
let volatileTimelinePreference: boolean | null = null

function getGuestPlacesStore() {
	return (guestPlacesStore ??= createGuestStorage<TravelPlace[]>({
		key: TRAVEL_PLACES_KEY,
		initial: [],
		read() {
			const restored = restoreTravelPlaces(
				localStorage.getItem(TRAVEL_PLACES_KEY),
			)
			return { ...restored, value: restored.items }
		},
		write: value =>
			localStorage.setItem(TRAVEL_PLACES_KEY, serializeTravelPlaces(value)),
		withLock: browserGuestStorageLock(),
	}))
}

export function useTravelPlaces() {
	const [snapshot, setSnapshot] = useState<GuestStorageSnapshot<TravelPlace[]>>(
		{
			value: [],
			ready: false,
			readOnly: false,
			warning: '',
		},
	)
	const [timelineDefault, setTimelineDefaultValue] = useState(false)
	const [preferenceWarning, setPreferenceWarning] = useState('')
	const store = useRef<PlaceStore | null>(null)
	useEffect(() => {
		const active = getGuestPlacesStore()
		store.current = active
		const update = () => setSnapshot(active.getSnapshot())
		const unsubscribe = active.subscribe(update)
		active.refresh()
		update()
		const refreshPreference = () => {
			try {
				setTimelineDefaultValue(
					volatileTimelinePreference ??
						restoreTravelTimelinePreference(
							localStorage.getItem(TRAVEL_PLACE_PREFERENCES_KEY),
						),
				)
			} catch {
				setTimelineDefaultValue(volatileTimelinePreference ?? false)
			}
		}
		refreshPreference()
		if (volatileTimelinePreference !== null)
			setPreferenceWarning(
				'타임라인 체크 설정을 기기에 저장하지 못해 이번 방문에서만 유지돼요.',
			)
		const onStorage = (event: StorageEvent) => {
			if (event.storageArea && event.storageArea !== localStorage) return
			if (event.key === TRAVEL_PLACES_KEY || event.key === null)
				active.refresh()
			if (event.key === TRAVEL_PLACE_PREFERENCES_KEY || event.key === null)
				refreshPreference()
		}
		window.addEventListener('storage', onStorage)
		return () => {
			unsubscribe()
			window.removeEventListener('storage', onStorage)
		}
	}, [])
	function edit(mutation: (latest: TravelPlace[]) => TravelPlace[]) {
		return (
			store.current?.update(mutation) ??
			Promise.resolve('장소 기록을 불러온 후 다시 시도해주세요.')
		)
	}
	return {
		items: snapshot.value,
		ready: snapshot.ready,
		readOnly: snapshot.readOnly,
		warning: [snapshot.warning, preferenceWarning].filter(Boolean).join(' '),
		timelineDefault,
		setTimelineDefault(value: boolean) {
			if (!snapshot.ready || snapshot.readOnly) return
			setTimelineDefaultValue(value)
			try {
				localStorage.setItem(
					TRAVEL_PLACE_PREFERENCES_KEY,
					serializeTravelTimelinePreference(value),
				)
				volatileTimelinePreference = null
				setPreferenceWarning('')
			} catch {
				volatileTimelinePreference = value
				setPreferenceWarning(
					'타임라인 체크 설정을 기기에 저장하지 못해 이번 방문에서만 유지돼요.',
				)
			}
		},
		saveVisit(
			placeId: string,
			visit: TravelVisit,
			original?: TravelVisit | null,
		) {
			return edit(
				saveGuestTravelVisit(snapshot.value, placeId, visit, original),
			)
		},
		removeVisit(placeId: string, visitId: string) {
			return edit(removeGuestTravelVisit(placeId, visitId))
		},
		save(
			value: TravelPlace,
			initialVisit?: TravelVisit,
			original?: TravelPlace | null,
		) {
			const base =
				original === undefined ? snapshot.value : original ? [original] : []
			return edit(saveGuestTravelPlace(base, value, initialVisit))
		},
		remove(id: string) {
			return edit(removeGuestTravelPlace(id))
		},
	}
}
