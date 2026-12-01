'use client'

import { useEffect, useRef, useState } from 'react'
import { createMap } from '../maps/createMap'
import type { Brand, Coordinate, MapController, Place } from '../model/types'

export type MapCanvasProps = {
	center: Coordinate
	focus?: Coordinate
	gps: boolean
	brand: Brand
	places: Place[]
	selectedId: string | null
	onSelect: (id: string) => void
	onReady: (map: MapController | null) => void
	onMove: () => void
	onError: (message: string) => void
}

export default function MapCanvas(props: MapCanvasProps) {
	const container = useRef<HTMLDivElement>(null)
	const events = useRef(props)
	const [map, setMap] = useState<MapController | null>(null)
	events.current = props

	useEffect(() => {
		const cancellation = new AbortController()
		let controller: MapController | null = null
		createMap(
			container.current!,
			events.current.center,
			() => events.current.onMove(),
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
	}, [map, props.center, props.focus])
	useEffect(() => {
		map?.setOrigin(props.center, props.gps)
	}, [map, props.center, props.gps])
	useEffect(() => {
		map?.showPlaces(props.places, props.brand, id =>
			events.current.onSelect(id),
		)
	}, [map, props.places, props.brand])
	useEffect(() => {
		map?.select(props.selectedId)
	}, [map, props.selectedId, props.places, props.brand])

	return <div ref={container} id='map' aria-label='주변 매장 지도' />
}
