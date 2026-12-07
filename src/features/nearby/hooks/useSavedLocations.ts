'use client'

import { useEffect, useRef, useState } from 'react'
import {
	LOCATIONS_STORAGE_KEY,
	serializeSavedLocations,
	upsertSavedLocation,
} from '../model/locations'
import type { SavedLocation } from '../model/types'
import { readStoredLocations } from '../model/nearbyProfile'

export function useSavedLocations(notify: (message: string) => void) {
	const [locations, setLocations] = useState<SavedLocation[]>([])
	const [storageAvailable, setStorageAvailable] = useState(true)
	const [readOnly, setReadOnly] = useState(false)
	const [loaded, setLoaded] = useState(false)
	const current = useRef(locations)
	const ready = useRef(false)
	useEffect(() => {
		try {
			const raw = localStorage.getItem(LOCATIONS_STORAGE_KEY)
			current.current = raw ? readStoredLocations(raw) : []
			setLocations(current.current)
		} catch {
			setStorageAvailable(false)
			setReadOnly(true)
		}
		ready.current = true
		setLoaded(true)
	}, [])
	function persist(next: SavedLocation[], message: string) {
		current.current = next
		setLocations(next)
		try {
			localStorage.setItem(LOCATIONS_STORAGE_KEY, serializeSavedLocations(next))
			setStorageAvailable(true)
			notify(message)
		} catch {
			setStorageAvailable(false)
			notify('기기에 저장하지 못했어요. 이번 방문에서만 유지돼요.')
		}
	}
	return {
		locations,
		ready: loaded,
		readOnly,
		storageAvailable,
		save(
			value: SavedLocation,
		): { location: SavedLocation } | { error: string } {
			if (!ready.current)
				return { error: '저장한 위치를 불러온 후 다시 시도해주세요.' }
			if (readOnly)
				return { error: '기기 위치 원본을 보존하기 위해 편집을 잠갔어요.' }
			try {
				const next = upsertSavedLocation(current.current, value)
				const location = next.find(item => item.id === value.id)!
				persist(next, `${location.name} 위치를 저장했어요`)
				return { location }
			} catch (error) {
				return {
					error:
						error instanceof Error
							? error.message
							: '위치 정보를 확인해주세요.',
				}
			}
		},
		remove(id: string) {
			if (!ready.current || readOnly) return
			const location = current.current.find(item => item.id === id)
			if (location)
				persist(
					current.current.filter(item => item.id !== id),
					`${location.name} 위치를 삭제했어요`,
				)
		},
	}
}
