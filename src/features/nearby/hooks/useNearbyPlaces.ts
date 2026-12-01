'use client'

import { useEffect, useMemo, useState } from 'react'
import { previewPlaces } from '../model/search'
import type { Brand, Coordinate, MapController, Place } from '../model/types'

export type SearchResult = {
	status: 'ready' | 'loading' | 'error'
	places: Place[]
	error?: string
}
const cache = new Map<string, { time: number; places: Place[] }>()

export function useNearbyPlaces(
	map: MapController | null,
	brand: Brand,
	center: Coordinate,
	radius: number,
	preview: boolean,
	enabled = true,
) {
	const [attempt, setAttempt] = useState(0)
	const key = `${map?.provider}:${brand.query}:${center.lat.toFixed(4)}:${center.lng.toFixed(4)}:${radius}`
	const [stored, setStored] = useState<SearchResult & { key: string }>({
		status: 'loading',
		places: [],
		key: '',
	})
	const examples = useMemo(
		() => previewPlaces(brand, center, radius),
		[brand, center, radius],
	)

	useEffect(() => {
		if (!enabled || preview || !map) return
		const controller = new AbortController()
		// Community Overpass can stop responding; bound this prototype request so the user can retry.
		const timeout = setTimeout(() => controller.abort('timeout'), 23000)
		const debounce = setTimeout(async () => {
			setStored({ key, status: 'loading', places: [] })
			try {
				const hit = cache.get(key)
				const places =
					hit && Date.now() - hit.time < 300000
						? hit.places
						: await map.search(brand, center, radius, controller.signal)
				if (controller.signal.aborted) return
				cache.set(key, { time: Date.now(), places })
				if (cache.size > 40) cache.delete(cache.keys().next().value!)
				setStored({ key, status: 'ready', places })
			} catch (error) {
				if (controller.signal.aborted && controller.signal.reason !== 'timeout')
					return
				setStored({
					key,
					status: 'error',
					places: [],
					error:
						controller.signal.reason === 'timeout'
							? '검색 서버의 응답이 늦어지고 있어요. 잠시 후 다시 시도해주세요.'
							: navigator.onLine === false
								? '인터넷 연결을 확인한 후 다시 검색해주세요.'
								: error instanceof Error && error.message !== 'Failed to fetch'
									? error.message
									: '검색 서버에 연결하지 못했어요. 잠시 후 다시 시도해주세요.',
				})
			} finally {
				clearTimeout(timeout)
			}
		}, 250)
		return () => {
			clearTimeout(debounce)
			clearTimeout(timeout)
			controller.abort()
		}
	}, [map, brand, center, radius, preview, key, attempt, enabled])

	const result: SearchResult = preview
		? { status: 'ready', places: examples }
		: stored.key === key
			? stored
			: { status: 'loading', places: [] }
	return {
		status: result.status,
		places: result.places,
		error: result.error,
		retry: () => {
			cache.delete(key)
			setAttempt(value => value + 1)
		},
	}
}
