'use client'

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { useAuth } from '../../account/AuthProvider'
import {
	AccountTravelStore,
	createTravelApiClient,
	type CloudState,
} from '../model/travelCloud'
import type { TravelIndex } from '../model/travel'

export function useAccountTravel(index: TravelIndex) {
	const auth = useAuth()
	const authRef = useRef(auth)
	authRef.current = auth
	const owner = auth.user?.id || null
	const store = useMemo(() => {
		if (!owner) return null
		// Each store is tied to one owner. The token getter rejects account switches.
		const storage = {
			getItem: (key: string) => localStorage.getItem(key),
			setItem: (key: string, value: string) => localStorage.setItem(key, value),
		}
		return new AccountTravelStore(
			owner,
			index,
			createTravelApiClient(auth.apiUrl, auth.publicKey, () =>
				authRef.current.token(owner),
			),
			storage,
		)
	}, [owner, index, auth.apiUrl, auth.publicKey])
	const fallback = useMemo<CloudState>(
		() => ({
			items: [],
			record: {
				version: 2,
				boundaryVersion: index.boundaryVersion,
				visitedDistrictIds: [],
			},
			loading: false,
			busy: false,
			connected: false,
			error: '',
			notice: '',
			lastSyncedAt: null,
			progress: '',
			imported: false,
		}),
		[index],
	)
	const state = useSyncExternalStore(
		store?.subscribe || (() => () => {}),
		store?.getSnapshot || (() => fallback),
		() => fallback,
	)
	useEffect(() => {
		if (!store) return
		store.activate()
		void store.refresh()
		let lastWake = 0
		const wake = () => {
			if (
				document.visibilityState !== 'visible' ||
				Date.now() - lastWake < 1000
			)
				return
			lastWake = Date.now()
			void store.refresh()
		}
		window.addEventListener('focus', wake)
		window.addEventListener('online', wake)
		document.addEventListener('visibilitychange', wake)
		return () => {
			window.removeEventListener('focus', wake)
			window.removeEventListener('online', wake)
			document.removeEventListener('visibilitychange', wake)
			store.dispose()
		}
	}, [store])
	return { store, state, auth }
}
