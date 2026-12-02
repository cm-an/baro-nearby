'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
	brandSearchKey,
	mergeBrandPlaces,
	previewPlaces,
	searchBrandPlaces,
} from '../model/search'
import type { Brand, Coordinate, MapController, Place } from '../model/types'

export type SearchResult = {
	status: 'ready' | 'loading' | 'error'
	places: Place[]
	error?: string
	failedBrandCount?: number
}
const cache = new Map<string, { time: number; places: Place[] }>()

export function useNearbyPlaces(
	map: MapController | null,
	brands: Brand[],
	center: Coordinate,
	radius: number,
	preview: boolean,
	enabled = true,
) {
	const [attempt, setAttempt] = useState(0)
	const completed = useRef('')
	const locationKey = `${map?.provider}:${center.lat.toFixed(4)}:${center.lng.toFixed(4)}:${radius}`
	const key = `${locationKey}:${JSON.stringify(brands.map(brandSearchKey))}`
	const [stored, setStored] = useState<SearchResult & { key: string }>({
		status: 'loading',
		places: [],
		key: '',
	})
	const examples = useMemo(
		() =>
			mergeBrandPlaces(
				brands.slice(0, 4).map((brand, index) => ({
					brand,
					places: previewPlaces(brand, center, radius)
						.filter((_, i) => brands.length === 1 || i === index)
						.map(place => ({ ...place, id: `${place.id}-${brand.id}` })),
				})),
			),
		[brands, center, radius],
	)

	useEffect(() => {
		if (!enabled || preview || !map) return
		if (completed.current === `${key}:${attempt}`) return
		const controller = new AbortController()
		// Community Overpass can stop responding; bound this prototype request so the user can retry.
		const timeout = setTimeout(() => controller.abort('timeout'), 23000)
		const debounce = setTimeout(async () => {
			setStored({ key, status: 'loading', places: [] })
			try {
				const combined = await searchBrandPlaces(
					brands,
					async brand => {
						const brandKey = `${locationKey}:${brandSearchKey(brand)}`
						const hit = cache.get(brandKey)
						if (hit && Date.now() - hit.time < 300000) return hit.places
						const places = await map.search(
							brand,
							center,
							radius,
							controller.signal,
						)
						controller.signal.throwIfAborted()
						cache.set(brandKey, { time: Date.now(), places })
						if (cache.size > 150) cache.delete(cache.keys().next().value!)
						return places
					},
					controller.signal,
				)
				if (controller.signal.aborted) return
				completed.current = `${key}:${attempt}`
				setStored({ key, status: 'ready', ...combined })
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
	}, [map, brands, center, radius, preview, key, locationKey, attempt, enabled])

	const result: SearchResult = preview
		? { status: 'ready', places: examples }
		: stored.key === key
			? stored
			: { status: 'loading', places: [] }
	return {
		status: result.status,
		places: result.places,
		error: result.error,
		failedBrandCount: result.failedBrandCount,
		retry: () => {
			brands.forEach(brand =>
				cache.delete(`${locationKey}:${brandSearchKey(brand)}`),
			)
			setAttempt(value => value + 1)
		},
	}
}
