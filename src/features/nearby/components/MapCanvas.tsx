'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { createMap } from '../maps/createMap'
import { placeFavoriteId } from '../model/favorites'
import type {
	Brand,
	Coordinate,
	MapController,
	Place,
	SavedLocation,
} from '../model/types'
import MapPlaceSummary from './MapPlaceSummary'

export type MapCanvasProps = {
	center: Coordinate
	focus?: Coordinate
	gps: boolean
	savedLocations: SavedLocation[]
	brand: Brand
	places: Place[]
	selectedId: string | null
	summaryVisible: boolean
	savedPlaceIds: Set<string>
	onTogglePlace: (place: Place) => void
	onSelect: (id: string) => void
	onDetails: (place: Place) => void
	onClear: () => void
	onReady: (map: MapController | null) => void
	onMove: () => void
	onError: (message: string) => void
}

export default function MapCanvas(props: MapCanvasProps) {
	const container = useRef<HTMLDivElement>(null)
	const events = useRef(props)
	const [map, setMap] = useState<MapController | null>(null)
	const [selectedLocation, setSelectedLocation] = useState<string | null>(null)
	const [summaryHost, setSummaryHost] = useState<HTMLDivElement | null>(null)
	const selectedPlace = props.places.find(
		place => place.id === props.selectedId,
	)
	events.current = props
	useEffect(() => {
		const element = document.createElement('div')
		element.className = 'map-summary-anchor'
		setSummaryHost(element)
	}, [])

	useEffect(() => {
		const cancellation = new AbortController()
		let controller: MapController | null = null
		createMap(
			container.current!,
			events.current.center,
			() => events.current.onMove(),
			() => {
				setSelectedLocation(null)
				events.current.onClear()
			},
			cancellation.signal,
		)
			.then(instance => {
				if (cancellation.signal.aborted) {
					instance.destroy()
					return
				}
				controller = instance
				setMap(instance)
				events.current.onReady(instance)
			})
			.catch(error => {
				if (!cancellation.signal.aborted)
					events.current.onError(
						error instanceof Error
							? error.message
							: '지도를 불러오지 못했어요.',
					)
			})
		return () => {
			cancellation.abort()
			controller?.destroy()
			events.current.onReady(null)
		}
	}, [])

	useEffect(() => {
		map?.setCenter(props.focus || props.center)
		setSelectedLocation(null)
	}, [map, props.center, props.focus])
	useEffect(() => {
		map?.setOrigin(props.center, props.gps)
	}, [map, props.center, props.gps])
	useEffect(() => {
		map?.showSavedLocations(props.savedLocations, id => {
			events.current.onClear()
			setSelectedLocation(current => (current === id ? null : id))
		})
		if (
			selectedLocation &&
			!props.savedLocations.some(location => location.id === selectedLocation)
		)
			setSelectedLocation(null)
	}, [map, props.savedLocations])
	useEffect(() => {
		map?.selectSavedLocation(selectedLocation)
	}, [map, selectedLocation, props.savedLocations])
	useEffect(() => {
		map?.showPlaces(props.places, props.brand, id => {
			setSelectedLocation(null)
			events.current.onSelect(id)
		})
	}, [map, props.places, props.brand])
	useEffect(() => {
		map?.select(props.selectedId)
		if (props.selectedId) setSelectedLocation(null)
	}, [map, props.selectedId, props.places, props.brand])
	useEffect(() => {
		map?.setSummary(
			props.summaryVisible && selectedPlace && summaryHost
				? { point: selectedPlace, content: summaryHost }
				: null,
		)
	}, [map, selectedPlace, summaryHost, props.summaryVisible])
	useEffect(() => {
		// The list can be selected before the map finishes loading. Replay that
		// initial pan after markers and the summary have been attached.
		const { selectedId, summaryVisible } = events.current
		if (map && selectedId && summaryVisible) map.select(selectedId, true)
	}, [map])

	function clearSummary() {
		setSelectedLocation(null)
		props.onClear()
		container.current?.focus({ preventScroll: true })
	}
	return (
		<>
			<div
				ref={container}
				id='map'
				aria-label='주변 매장 지도'
				tabIndex={0}
				onKeyDown={event => {
					if (event.key === 'Escape') {
						setSelectedLocation(null)
						props.onClear()
					}
				}}
			/>
			{props.summaryVisible &&
				selectedPlace &&
				summaryHost &&
				createPortal(
					<MapPlaceSummary
						place={selectedPlace}
						brand={selectedPlace.brand || props.brand}
						saved={props.savedPlaceIds.has(placeFavoriteId(selectedPlace))}
						onToggleSaved={() => props.onTogglePlace(selectedPlace)}
						onDetails={() => props.onDetails(selectedPlace)}
						onClear={clearSummary}
					/>,
					summaryHost,
				)}
		</>
	)
}
