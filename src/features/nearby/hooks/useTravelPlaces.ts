'use client'

import { useEffect, useRef, useState } from 'react'
import {
	restoreTravelPlaces,
	serializeTravelPlaces,
	TRAVEL_PLACES_KEY,
	upsertTravelPlaceWithVisit,
	TRAVEL_PLACE_PREFERENCES_KEY,
	restoreTravelTimelinePreference,
	serializeTravelTimelinePreference,
	upsertTravelVisit,
	removeTravelVisit,
	type TravelPlace,
	type TravelVisit,
} from '../model/travelPlaces'

let volatilePlaces: TravelPlace[] | null = null
let volatileTimelinePreference: boolean | null = null

export function useTravelPlaces() {
	const [items, setItems] = useState<TravelPlace[]>([])
	const [ready, setReady] = useState(false)
	const [readOnly, setReadOnly] = useState(false)
	const [warning, setWarning] = useState('')
	const [timelineDefault, setTimelineDefaultValue] = useState(false)
	const [preferenceWarning, setPreferenceWarning] = useState('')
	const current = useRef(items)
	useEffect(() => {
		try {
			const result = restoreTravelPlaces(
				localStorage.getItem(TRAVEL_PLACES_KEY),
			)
			current.current = volatilePlaces ?? result.items
			setReadOnly(result.readOnly)
			setWarning(
				volatilePlaces
					? '기기에 저장하지 못해 이번 방문에서만 유지되고 있어요.'
					: result.warning,
			)
		} catch {
			current.current = volatilePlaces ?? []
			setWarning('기기에 저장할 수 없어 이번 방문에서만 유지돼요.')
		}
		setItems(current.current)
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
		if (volatileTimelinePreference !== null)
			setPreferenceWarning(
				'타임라인 체크 설정을 기기에 저장하지 못해 이번 방문에서만 유지돼요.',
			)
		setReady(true)
	}, [])
	function persist(next: TravelPlace[]) {
		current.current = next
		setItems(next)
		try {
			localStorage.setItem(TRAVEL_PLACES_KEY, serializeTravelPlaces(next))
			volatilePlaces = null
			setWarning('')
		} catch {
			volatilePlaces = next
			setWarning('기기에 저장하지 못했어요. 이번 방문에서만 유지돼요.')
		}
	}
	function writable() {
		return !ready
			? '장소 기록을 불러온 후 다시 시도해주세요.'
			: readOnly
				? '원본을 보존하기 위해 읽기 전용으로 표시해요.'
				: null
	}
	return {
		items,
		ready,
		readOnly,
		warning: [warning, preferenceWarning].filter(Boolean).join(' '),
		timelineDefault,
		setTimelineDefault(value: boolean) {
			if (!ready || readOnly) return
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
		saveVisit(placeId: string, visit: TravelVisit): string | null {
			const error = writable()
			if (error) return error
			try {
				persist(upsertTravelVisit(current.current, placeId, visit))
				return null
			} catch (error) {
				return error instanceof Error
					? error.message
					: '방문 기록을 확인해주세요.'
			}
		},
		removeVisit(placeId: string, visitId: string): string | null {
			const error = writable()
			if (error) return error
			try {
				persist(removeTravelVisit(current.current, placeId, visitId))
				return null
			} catch (error) {
				return error instanceof Error
					? error.message
					: '방문 기록을 확인해주세요.'
			}
		},
		save(value: TravelPlace, initialVisit?: TravelVisit): string | null {
			const error = writable()
			if (error) return error
			try {
				persist(
					upsertTravelPlaceWithVisit(current.current, value, initialVisit),
				)
				return null
			} catch (error) {
				return error instanceof Error
					? error.message
					: '주소와 메모를 확인해주세요.'
			}
		},
		remove(id: string): string | null {
			const error = writable()
			if (error) return error
			persist(current.current.filter(item => item.id !== id))
			return null
		},
	}
}
