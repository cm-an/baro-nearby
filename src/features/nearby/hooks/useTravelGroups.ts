'use client'

import {
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react'
import { useAuth } from '../../account/AuthProvider'
import { createTravelApiClient } from '../model/travelCloud'
import {
	AccountTravelGroupsStore,
	TRAVEL_GROUPS_KEY,
	restoreTravelGroups,
	serializeTravelGroups,
	saveTravelGroup,
	removeTravelGroup,
	linkTravelGroupPlace,
	planGuestTravelGroups,
	travelGroupsCacheKey,
	type TravelGroup,
	type TravelGroupsCloudState,
	type GuestGroupImport,
} from '../model/travelGroups'
import {
	browserGuestStorageLock,
	createGuestStorage,
	type GuestStorageSnapshot,
} from '../model/guestTravelStorage'
import type { TravelPlace } from '../model/travelPlaces'

type GuestStore = ReturnType<typeof createGuestStorage<TravelGroup[]>>
let singleton: GuestStore | null = null
function getGuestStore() {
	return (singleton ??= createGuestStorage<TravelGroup[]>({
		key: TRAVEL_GROUPS_KEY,
		initial: [],
		read() {
			const restored = restoreTravelGroups(
				localStorage.getItem(TRAVEL_GROUPS_KEY),
			)
			return { ...restored, value: restored.items }
		},
		write: items =>
			localStorage.setItem(TRAVEL_GROUPS_KEY, serializeTravelGroups(items)),
		withLock: browserGuestStorageLock(),
	}))
}
const emptyCloud: TravelGroupsCloudState = {
	items: [],
	ready: false,
	loading: false,
	busy: false,
	connected: false,
	warning: '',
}

type Props = {
	places: TravelPlace[]
	placesReady: boolean
	placesReadOnly?: boolean
}
export function useTravelGroups({
	places,
	placesReady,
	placesReadOnly = false,
}: Props) {
	const auth = useAuth()
	const authRef = useRef(auth)
	authRef.current = auth
	const placesRef = useRef(places)
	placesRef.current = places
	const [guest, setGuest] = useState<GuestStorageSnapshot<TravelGroup[]>>({
		value: [],
		ready: false,
		readOnly: false,
		warning: '',
	})
	const guestStore = useRef<GuestStore | null>(null)
	const owner = auth.user?.id || null
	const cloudStore = useMemo(
		() =>
			owner
				? new AccountTravelGroupsStore(
						owner,
						createTravelApiClient(auth.apiUrl, auth.publicKey, () =>
							authRef.current.token(owner),
						),
						{
							getItem: key => localStorage.getItem(key),
							setItem: (key, value) => localStorage.setItem(key, value),
						},
					)
				: null,
		[owner, auth.apiUrl, auth.publicKey],
	)
	const cloud = useSyncExternalStore(
		cloudStore?.subscribe || (() => () => {}),
		cloudStore?.getSnapshot || (() => emptyCloud),
		() => emptyCloud,
	)
	useEffect(() => {
		const store = getGuestStore()
		guestStore.current = store
		const update = () => setGuest(store.getSnapshot())
		const unsubscribe = store.subscribe(update)
		store.refresh()
		update()
		const onStorage = (event: StorageEvent) => {
			if (event.storageArea && event.storageArea !== localStorage) return
			if (event.key === TRAVEL_GROUPS_KEY || event.key === null) store.refresh()
		}
		window.addEventListener('storage', onStorage)
		return () => {
			unsubscribe()
			window.removeEventListener('storage', onStorage)
		}
	}, [])
	useEffect(() => {
		if (!cloudStore || !owner) return
		cloudStore.activate()
		void cloudStore.refresh()
		let lastWake = 0
		const wake = () => {
			if (
				document.visibilityState !== 'visible' ||
				Date.now() - lastWake < 1000
			)
				return
			lastWake = Date.now()
			void cloudStore.refresh()
		}
		const onStorage = (event: StorageEvent) => {
			if (event.storageArea && event.storageArea !== localStorage) return
			if (event.key === travelGroupsCacheKey(owner) || event.key === null)
				void cloudStore.refresh()
		}
		window.addEventListener('focus', wake)
		window.addEventListener('online', wake)
		window.addEventListener('storage', onStorage)
		document.addEventListener('visibilitychange', wake)
		return () => {
			window.removeEventListener('focus', wake)
			window.removeEventListener('online', wake)
			window.removeEventListener('storage', onStorage)
			document.removeEventListener('visibilitychange', wake)
			cloudStore.dispose()
		}
	}, [cloudStore, owner])
	const items = owner ? cloud.items : guest.value
	const ready = auth.ready && placesReady && (owner ? cloud.ready : guest.ready)
	const readOnly =
		!ready ||
		placesReadOnly ||
		(owner ? !cloud.connected || cloud.loading || cloud.busy : guest.readOnly)
	const warning = owner ? cloud.warning : guest.warning
	function mutateGuest(change: (latest: TravelGroup[]) => TravelGroup[]) {
		if (readOnly)
			return Promise.resolve('여행 기록을 확인한 후 다시 시도해주세요.')
		return (
			guestStore.current?.update(change) ||
			Promise.resolve('여행 묶음을 불러온 후 다시 시도해주세요.')
		)
	}
	let guestImport: GuestGroupImport = {
		count: guest.value.length,
		available: false,
		reason: '',
	}
	if (owner && guest.value.length) {
		if (guest.readOnly) guestImport.reason = guest.warning
		else if (readOnly)
			guestImport.reason =
				warning || '계정의 여행 기록을 확인한 후 다시 시도해주세요.'
		else {
			try {
				planGuestTravelGroups(guest.value, owner, localStorage, places)
				guestImport.available = true
			} catch (error) {
				guestImport.reason =
					error instanceof Error
						? error.message
						: '기기 여행 묶음을 확인하지 못했어요.'
			}
		}
	}
	return {
		items,
		ready,
		readOnly,
		warning,
		accountStorage: !!owner,
		busy: !!owner && cloud.busy,
		guestImport,
		save(group: TravelGroup, original?: TravelGroup | null) {
			if (readOnly)
				return Promise.resolve('여행 기록을 확인한 후 다시 시도해주세요.')
			if (cloudStore) return cloudStore.save(group, original)
			try {
				return mutateGuest(
					saveTravelGroup(
						group,
						original === undefined
							? items.find(g => g.id === group.id) || null
							: original,
					),
				)
			} catch (error) {
				return Promise.resolve(
					error instanceof Error ? error.message : '여행 정보를 확인해주세요.',
				)
			}
		},
		remove(id: string, original?: TravelGroup) {
			if (readOnly)
				return Promise.resolve('여행 기록을 확인한 후 다시 시도해주세요.')
			return cloudStore
				? cloudStore.remove(id, original)
				: mutateGuest(
						removeTravelGroup(id, original || items.find(g => g.id === id)),
					)
		},
		linkPlace(groupId: string, place: string, original?: TravelGroup) {
			if (readOnly)
				return Promise.resolve('여행 기록을 확인한 후 다시 시도해주세요.')
			return cloudStore
				? cloudStore.linkPlace(groupId, place, original)
				: mutateGuest(
						linkTravelGroupPlace(
							groupId,
							place,
							original || items.find(g => g.id === groupId),
						),
					)
		},
		refresh() {
			if (cloudStore) void cloudStore.refresh()
			else guestStore.current?.refresh()
		},
		importGuest() {
			if (!owner || !cloudStore || !guestImport.available)
				return Promise.resolve(
					guestImport.reason || '가져올 기기 여행 묶음이 없어요.',
				)
			return cloudStore.importGuest(guest.value, placesRef.current)
		},
	}
}
