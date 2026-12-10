'use client'

import { useEffect, useRef, useState, type SetStateAction } from 'react'
import type { BrandCatalog } from '../model/brandCatalog'
import { resolveBrandGroup, type BrandGroup } from '../model/brandGroups'
import {
	LOCATIONS_STORAGE_KEY,
	restoreSavedLocations,
} from '../model/locations'
import {
	SEARCH_PREFERENCES_KEY,
	defaultSearchPreferences,
	readSearchPreferences,
	resolveSearchPreferences,
	canResolveSearchPreferences,
	serializeSearchPreferences,
	type SearchPreferences,
} from '../model/searchPreferences'
import type { SavedLocation } from '../model/types'

export function useSearchPreferences(
	catalog: {
		catalog: BrandCatalog
		ready: boolean
		settled: boolean
	},
	groups: { items: BrandGroup[]; ready: boolean },
	savedLocations?: {
		items: SavedLocation[]
		ready: boolean
		scope: string
		authoritative: boolean
	},
) {
	const [state, setState] = useState(defaultSearchPreferences)
	const [ready, setReady] = useState(false)
	const [storageAvailable, setStorageAvailable] = useState(true)
	const latest = useRef(state)
	const initialized = useRef(false)
	const hydrated = useRef(false)
	const dirty = useRef(false)
	const snapshot = useRef<SearchPreferences | null>(null)
	const locations = useRef<SavedLocation[]>([])
	const lastWritten = useRef<string | null>(null)

	useEffect(() => {
		if (
			!catalog.ready ||
			!groups.ready ||
			(savedLocations && !savedLocations.ready)
		)
			return
		// A save can publish locations and select its new ID between render and
		// this effect. Never resolve that newer selection against older props.
		// The state dependency retries with a matching committed render instead.
		if (hydrated.current && state !== latest.current) return
		if (!initialized.current) {
			try {
				const raw = localStorage.getItem(SEARCH_PREFERENCES_KEY)
				snapshot.current = readSearchPreferences(raw)
				lastWritten.current = raw
				locations.current =
					savedLocations?.items ||
					restoreSavedLocations(localStorage.getItem(LOCATIONS_STORAGE_KEY))
			} catch {
				setStorageAvailable(false)
			}
			initialized.current = true
		}
		if (savedLocations) locations.current = savedLocations.items
		if (!hydrated.current) {
			// A late remote catalog must not turn a saved category into the default search.
			if (
				!catalog.settled &&
				!canResolveSearchPreferences(snapshot.current, catalog.catalog)
			)
				return
			latest.current = resolveSearchPreferences(
				snapshot.current,
				catalog.catalog,
				locations.current,
				groups.items,
				savedLocations?.scope || 'guest',
				savedLocations?.authoritative ?? true,
			)
			hydrated.current = true
			setState(latest.current)
			setReady(true)
			return
		}
		const previous = latest.current
		const origin = resolveSearchPreferences(
			previous,
			catalog.catalog,
			locations.current,
			groups.items,
			savedLocations?.scope || 'guest',
			savedLocations?.authoritative ?? true,
		).origin
		const brand = !previous.brand.custom
			? catalog.catalog.brands.find(item => item.id === previous.brand.id) ||
				previous.brand
			: previous.brand
		const categoryId =
			catalog.settled && !canResolveSearchPreferences(previous, catalog.catalog)
				? null
				: previous.categoryId
		const group = previous.group
			? resolveBrandGroup(
					groups.items.find(item => item.id === previous.group!.id) ||
						previous.group,
					catalog.catalog.brands,
				)
			: undefined
		if (
			brand !== previous.brand ||
			categoryId !== previous.categoryId ||
			JSON.stringify(group) !== JSON.stringify(previous.group) ||
			JSON.stringify(origin) !== JSON.stringify(previous.origin)
		) {
			latest.current = {
				...previous,
				brand,
				categoryId,
				origin,
				...(group ? { group } : {}),
			}
			setState(latest.current)
		}
	}, [
		catalog.catalog,
		catalog.ready,
		catalog.settled,
		groups.items,
		groups.ready,
		state,
		savedLocations?.items,
		savedLocations?.ready,
		savedLocations?.scope,
		savedLocations?.authoritative,
	])

	function persist() {
		if (!hydrated.current || !dirty.current) return
		const raw = serializeSearchPreferences(latest.current)
		if (raw === lastWritten.current) return
		try {
			localStorage.setItem(SEARCH_PREFERENCES_KEY, raw)
			lastWritten.current = raw
			setStorageAvailable(true)
		} catch {
			setStorageAvailable(false)
		}
	}
	useEffect(() => {
		persist()
	}, [state, ready])
	useEffect(() => {
		const onHidden = () => {
			if (document.visibilityState === 'hidden') persist()
		}
		window.addEventListener('pagehide', persist)
		document.addEventListener('visibilitychange', onHidden)
		return () => {
			window.removeEventListener('pagehide', persist)
			document.removeEventListener('visibilitychange', onHidden)
		}
	}, [])
	function update<K extends keyof SearchPreferences>(
		field: K,
		value: SetStateAction<SearchPreferences[K]>,
	) {
		const previous = latest.current
		const next =
			typeof value === 'function'
				? (value as (old: SearchPreferences[K]) => SearchPreferences[K])(
						previous[field],
					)
				: value
		latest.current = { ...previous, [field]: next }
		dirty.current = true
		setState(latest.current)
	}
	return {
		state,
		ready,
		storageAvailable,
		apply: (value: SearchPreferences) => {
			latest.current = value
			dirty.current = true
			setState(value)
		},
		setBrand: (value: SetStateAction<SearchPreferences['brand']>) =>
			update('brand', value),
		setGroup: (value: SearchPreferences['group']) => update('group', value),
		setCategoryId: (value: SetStateAction<SearchPreferences['categoryId']>) =>
			update('categoryId', value),
		setOrigin: (value: SetStateAction<SearchPreferences['origin']>) =>
			update('origin', value),
		setRadius: (value: SetStateAction<SearchPreferences['radius']>) =>
			update('radius', value),
	}
}
