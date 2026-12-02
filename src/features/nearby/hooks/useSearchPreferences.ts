'use client'

import { useEffect, useRef, useState, type SetStateAction } from 'react'
import type { BrandCatalog } from '../model/brandCatalog'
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

export function useSearchPreferences(catalog: {
	catalog: BrandCatalog
	ready: boolean
	settled: boolean
}) {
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
		if (!catalog.ready) return
		if (!initialized.current) {
			try {
				const raw = localStorage.getItem(SEARCH_PREFERENCES_KEY)
				snapshot.current = readSearchPreferences(raw)
				lastWritten.current = raw
				locations.current = restoreSavedLocations(
					localStorage.getItem(LOCATIONS_STORAGE_KEY),
				)
			} catch {
				setStorageAvailable(false)
			}
			initialized.current = true
		}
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
			)
			hydrated.current = true
			setState(latest.current)
			setReady(true)
			return
		}
		const previous = latest.current
		const brand = !previous.brand.custom
			? catalog.catalog.brands.find(item => item.id === previous.brand.id) ||
				previous.brand
			: previous.brand
		const categoryId =
			catalog.settled && !canResolveSearchPreferences(previous, catalog.catalog)
				? null
				: previous.categoryId
		if (brand !== previous.brand || categoryId !== previous.categoryId) {
			latest.current = { ...previous, brand, categoryId }
			setState(latest.current)
		}
	}, [catalog.catalog, catalog.ready, catalog.settled])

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
		setCategoryId: (value: SetStateAction<SearchPreferences['categoryId']>) =>
			update('categoryId', value),
		setOrigin: (value: SetStateAction<SearchPreferences['origin']>) =>
			update('origin', value),
		setRadius: (value: SetStateAction<SearchPreferences['radius']>) =>
			update('radius', value),
	}
}
