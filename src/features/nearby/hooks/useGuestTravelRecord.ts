'use client'

import { useEffect, useState } from 'react'
import {
	TRAVEL_KEY,
	LEGACY_TRAVEL_KEY,
	restoreTravelRecord,
	type TravelIndex,
	type TravelRecord,
} from '../model/travel'

// Keep a failed local write available when the travel screen is reopened.
let volatileRecord: TravelRecord | null = null

export function useGuestTravelRecord(index: TravelIndex) {
	const [guestRecord, setGuestRecord] = useState<TravelRecord>({
		version: 2,
		boundaryVersion: index.boundaryVersion,
		visitedDistrictIds: [],
	})
	const [guestReady, setGuestReady] = useState(false)
	const [guestReadOnly, setGuestReadOnly] = useState(false)
	const [guestStorageWarning, setGuestStorageWarning] = useState('')
	useEffect(() => {
		if (volatileRecord?.boundaryVersion === index.boundaryVersion) {
			setGuestRecord(volatileRecord)
			setGuestStorageWarning(
				'기기에 저장할 수 없어 이번 방문에서만 기록이 유지돼요.',
			)
			setGuestReady(true)
			return
		}
		try {
			const saved = localStorage.getItem(TRAVEL_KEY)
			const restored = restoreTravelRecord(
				saved,
				index,
				saved === null ? localStorage.getItem(LEGACY_TRAVEL_KEY) : null,
			)
			setGuestRecord(restored.record)
			setGuestReadOnly(restored.readOnly)
			setGuestStorageWarning(restored.warning)
			if (restored.migrated) {
				volatileRecord = restored.record
				localStorage.setItem(TRAVEL_KEY, JSON.stringify(restored.record))
				volatileRecord = null
			}
		} catch {
			setGuestStorageWarning(
				'기기에 저장할 수 없어 이번 방문에서만 기록이 유지돼요.',
			)
		}
		setGuestReady(true)
	}, [index.boundaryVersion])
	function save(next: TravelRecord) {
		setGuestRecord(next)
		try {
			localStorage.setItem(TRAVEL_KEY, JSON.stringify(next))
			volatileRecord = null
			setGuestStorageWarning('')
		} catch {
			volatileRecord = next
			setGuestStorageWarning(
				'기기에 저장할 수 없어 이번 방문에서만 기록이 유지돼요.',
			)
		}
	}
	return {
		record: guestRecord,
		ready: guestReady,
		readOnly: guestReadOnly,
		warning: guestStorageWarning,
		save,
	}
}
