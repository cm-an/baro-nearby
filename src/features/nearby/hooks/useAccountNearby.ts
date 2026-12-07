'use client'
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { useAuth } from '../../account/AuthProvider'
import {
	AccountNearbyStore,
	createTravelApiClient,
	type NearbyCloudState,
} from '../model/nearbyCloud'
import { emptyNearbyProfile } from '../model/nearbyProfile'

export function useAccountNearby() {
	const auth = useAuth(),
		current = useRef(auth)
	current.current = auth
	const owner = auth.user?.id || null
	const store = useMemo(
		() =>
			owner
				? new AccountNearbyStore(
						owner,
						createTravelApiClient(auth.apiUrl, auth.publicKey, () =>
							current.current.token(owner),
						),
						{
							getItem: key => localStorage.getItem(key),
							setItem: (key, value) => localStorage.setItem(key, value),
						},
					)
				: null,
		[owner, auth.apiUrl, auth.publicKey],
	)
	const fallback = useMemo<NearbyCloudState>(
		() => ({
			profile: emptyNearbyProfile(),
			initialized: true,
			connected: false,
			loading: false,
			busy: false,
			error: '',
			notice: '',
			lastSyncedAt: null,
		}),
		[],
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
	return {
		auth,
		store,
		state,
		readOnly: !!owner && (!state.connected || state.loading || state.busy),
	}
}
