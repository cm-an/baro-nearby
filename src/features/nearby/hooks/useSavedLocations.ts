'use client'

import { useEffect, useRef, useState } from 'react'
import { LOCATIONS_STORAGE_KEY, upsertSavedLocation } from '../model/locations'
import {
	persistSavedLocations,
	type SavedLocationPersistence,
} from '../model/locationStorage'
import type { SavedLocation } from '../model/types'
import { readStoredLocations } from '../model/nearbyProfile'

export function useSavedLocations() {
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
		const result = persistSavedLocations(next, message, raw =>
			localStorage.setItem(LOCATIONS_STORAGE_KEY, raw),
		)
		setStorageAvailable(result.persisted)
		return result
	}
	return {
		locations,
		ready: loaded,
		readOnly,
		storageAvailable,
		save(
			value: SavedLocation,
		):
			| ({ location: SavedLocation } & SavedLocationPersistence)
			| { error: string } {
			if (!ready.current)
				return { error: '저장한 위치를 불러온 후 다시 시도해주세요.' }
			if (readOnly)
				return { error: '기기 위치 원본을 보존하기 위해 편집을 잠갔어요.' }
			try {
				const next = upsertSavedLocation(current.current, value)
				const location = next.find(item => item.id === value.id)!
				return {
					location,
					...persist(next, `${location.name} 위치를 저장했어요`),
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
		remove(id: string): SavedLocationPersistence | { error: string } {
			if (!ready.current)
				return { error: '저장한 위치를 불러온 후 다시 시도해주세요.' }
			if (readOnly)
				return { error: '기기 위치 원본을 보존하기 위해 편집을 잠갔어요.' }
			const location = current.current.find(item => item.id === id)
			if (!location) return { error: '삭제할 위치를 찾지 못했어요.' }
			return persist(
				current.current.filter(item => item.id !== id),
				`${location.name} 위치를 삭제했어요`,
			)
		},
	}
}
