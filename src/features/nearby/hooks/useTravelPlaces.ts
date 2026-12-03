'use client'

import { useEffect, useRef, useState } from 'react'
import {
	restoreTravelPlaces,
	serializeTravelPlaces,
	TRAVEL_PLACES_KEY,
	upsertTravelPlace,
	type TravelPlace,
} from '../model/travelPlaces'

let volatilePlaces: TravelPlace[] | null = null

export function useTravelPlaces() {
	const [items, setItems] = useState<TravelPlace[]>([])
	const [ready, setReady] = useState(false)
	const [readOnly, setReadOnly] = useState(false)
	const [warning, setWarning] = useState('')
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
		warning,
		save(value: TravelPlace): string | null {
			const error = writable()
			if (error) return error
			try {
				persist(upsertTravelPlace(current.current, value))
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
