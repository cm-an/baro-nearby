import type { Marker, Point, SVGOverlay } from 'leaflet'
import {
	travelPinchZoom,
	travelZoomRange,
	travelColor,
	DEFAULT_TRAVEL_COLOR,
	KOREA_PAN_BOUNDS,
	regionBounds,
	type RegionDrawing,
} from '../model/travel'
import { readLocationPoint } from '../model/locations'
import {
	buildOverpassQuery,
	normalizePlaces,
	matchesPlaceCategory,
	matchesPlaceName,
	kakaoCategoryCode,
} from '../model/search'
import type {
	Brand,
	Coordinate,
	MapController,
	OsmElement,
	SavedLocation,
} from '../model/types'

export async function createMap(
	container: HTMLElement,
	center: Coordinate,
	onMove: () => void,
	onClear: () => void,
	signal: AbortSignal,
	options: { plain?: boolean } = {},
): Promise<MapController> {
	const key = process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY
	if (key && !options.plain)
		return createKakaoMap(container, center, onMove, onClear, signal, key)
	const L = await import('leaflet')
	signal.throwIfAborted()
	const panBounds = options.plain
		? L.latLngBounds([
				[KOREA_PAN_BOUNDS[1], KOREA_PAN_BOUNDS[0]],
				[KOREA_PAN_BOUNDS[3], KOREA_PAN_BOUNDS[2]],
			])
		: undefined
	const map = L.map(container, {
		zoomControl: false,
		minZoom: options.plain ? 4 : 6,
		maxZoom: 19,
		zoomSnap: options.plain ? 0 : 1,
		bounceAtZoomLimits: !options.plain,
		maxBounds: panBounds,
		maxBoundsViscosity: options.plain ? 1 : 0,
		attributionControl: !options.plain,
	}).setView([center.lat, center.lng], 15)
	if (!options.plain) {
		L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
			attribution:
				'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
			maxZoom: 19,
			keepBuffer: 1,
		}).addTo(map)
		map.attributionControl.setPrefix(false)
	}
	map.on('dragend', onMove)
	map.on('click', onClear)
	let markers: {
		id: string
		marker: Marker
		lat: number
		lng: number
	}[] = []
	let origin: Marker | undefined
	let summaryMarker: Marker | undefined
	const travelPlaceMarkers = new Map<
		string,
		{ marker: Marker; pin: ReturnType<typeof createSavedLocationPin> }
	>()
	let selectTravelPlace: (id: string) => void = () => {}
	let savedMarkers: {
		location: SavedLocation
		marker: Marker
		pin: ReturnType<typeof createSavedLocationPin>
	}[] = []
	let activePoint: Coordinate | null = null
	const travelLayers = L.layerGroup().addTo(map)
	let regionSurface: {
		svg: SVGSVGElement
		groups: SVGGElement[]
		overlay: SVGOverlay
		frame: string
	} | null = null
	const regionLayers = new Map<
		string,
		{
			geometry: RegionDrawing['geometry']
			path: SVGPathElement
			interactive: boolean
			selectId: string
		}
	>()
	let selectRegion: (id: string) => void = () => {}
	let regionDragged = false
	map.on('dragstart', () => {
		regionDragged = true
	})
	let pinchFrame = 0
	let pinchTarget: { zoom: number; point: Point } | null = null
	let pinchGesture: {
		source: 'wheel' | 'touch'
		zoomDelta: number
		startDistance?: number
		remainingTouches?: number
		ending: boolean
	} | null = null
	let gestureTimer: ReturnType<typeof setTimeout> | undefined
	let gestureFrame = 0
	let notifyPinchEnd: ((zoomDelta: number) => void) | undefined
	function cancelGesture() {
		clearTimeout(gestureTimer)
		gestureTimer = undefined
		cancelAnimationFrame(gestureFrame)
		gestureFrame = 0
		pinchGesture = null
	}
	function scheduleGestureCompletion() {
		if (!pinchGesture?.ending || gestureFrame) return
		gestureFrame = requestAnimationFrame(() => {
			gestureFrame = 0
			if (
				!pinchGesture?.ending ||
				(pinchGesture.source === 'touch' &&
					pinchGesture.remainingTouches !== 0) ||
				pinchTarget ||
				pinchFrame ||
				// Leaflet marks the inner map pane, not the map container.
				container.querySelector('.leaflet-zoom-anim, .leaflet-pan-anim')
			)
				return
			const { zoomDelta } = pinchGesture
			pinchGesture = null
			notifyPinchEnd?.(zoomDelta)
		})
	}
	function schedulePinch() {
		if (!pinchFrame && pinchTarget)
			pinchFrame = requestAnimationFrame(() => {
				pinchFrame = 0
				if (!pinchTarget) return
				map.off('zoomend', schedulePinch)
				map.setZoomAround(pinchTarget.point, pinchTarget.zoom, {
					animate: false,
				})
				if (Math.abs(map.getZoom() - pinchTarget.zoom) < 0.000001) {
					pinchTarget = null
					scheduleGestureCompletion()
				} else
					// A preceding button/wheel animation can still be finishing.
					map.once('zoomend', schedulePinch)
			})
	}
	function cancelPinch() {
		cancelGesture()
		cancelAnimationFrame(pinchFrame)
		pinchFrame = 0
		pinchTarget = null
		map.off('zoomend', schedulePinch)
	}
	const onPinchWheel = (event: WheelEvent) => {
		if (!event.ctrlKey) return
		// Chromium delivers trackpad pinch as Ctrl+wheel. Bypass wheel snapping
		// and repeated CSS zoom animations; apply accumulated input once per frame.
		event.preventDefault()
		event.stopImmediatePropagation()
		if (!event.deltaY) return
		regionDragged = true
		const unit =
			event.deltaMode === 1
				? 16
				: event.deltaMode === 2
					? container.clientHeight
					: 1
		if (pinchGesture?.source !== 'wheel' || pinchGesture.ending) {
			cancelGesture()
			pinchGesture = { source: 'wheel', zoomDelta: 0, ending: false }
		}
		// Keep intent even at a zoom limit, so pinching out can leave a region.
		pinchGesture.zoomDelta -= (event.deltaY * unit) / (100 * Math.LN2)
		clearTimeout(gestureTimer)
		gestureTimer = setTimeout(() => {
			gestureTimer = undefined
			if (pinchGesture?.source !== 'wheel') return
			pinchGesture.ending = true
			scheduleGestureCompletion()
		}, 220)
		pinchTarget = {
			zoom: travelPinchZoom(
				pinchTarget?.zoom ?? map.getZoom(),
				event.deltaY * unit,
				{
					minZoom: map.getMinZoom(),
					maxZoom: map.getMaxZoom(),
				},
			),
			point: map.mouseEventToContainerPoint(event),
		}
		schedulePinch()
	}
	const touchDistance = (event: TouchEvent) =>
		Math.hypot(
			event.touches[0].clientX - event.touches[1].clientX,
			event.touches[0].clientY - event.touches[1].clientY,
		)
	const onPinchTouchStart = (event: TouchEvent) => {
		cancelGesture()
		if (
			event.touches.length !== 2 ||
			container.querySelector('.leaflet-zoom-anim')
		)
			return
		const distance = touchDistance(event)
		if (!distance) return
		regionDragged = true
		pinchGesture = {
			source: 'touch',
			startDistance: distance,
			zoomDelta: 0,
			remainingTouches: 2,
			ending: false,
		}
	}
	const onPinchTouchMove = (event: TouchEvent) => {
		if (pinchGesture?.source !== 'touch' || pinchGesture.ending) return
		if (event.touches.length !== 2) return cancelGesture()
		const distance = touchDistance(event)
		if (distance > 0)
			pinchGesture.zoomDelta = Math.log2(distance / pinchGesture.startDistance!)
	}
	const onPinchTouchEnd = (event: TouchEvent) => {
		if (pinchGesture?.source !== 'touch') return
		if (event.type === 'touchcancel') return cancelGesture()
		pinchGesture.remainingTouches = event.touches.length
		if (event.touches.length < 2) {
			// One finger can remain after the native pinch ends. Keep its intent,
			// but don't start an automatic region fit beneath that finger.
			pinchGesture.ending = true
			scheduleGestureCompletion()
		}
	}
	let finishView: (() => void) | null = null
	const cancelView = () => {
		cancelPinch()
		if (finishView) map.off('moveend', finishView)
		finishView = null
		map.stop()
	}
	const finishManualView = () => {
		const complete = finishView
		cancelView()
		complete?.()
	}
	const settleOnInteraction = (event: Event) => {
		if (event.type !== 'wheel' || !(event as WheelEvent).ctrlKey) cancelPinch()
		if (event.type === 'pointerdown' || event.type === 'touchstart')
			regionDragged = false
		if (finishView) finishManualView()
	}
	const interactionEvents = [
		'pointerdown',
		'touchstart',
		'wheel',
		'dblclick',
		'keydown',
	] as const
	if (options.plain) {
		for (const event of interactionEvents)
			container.addEventListener(event, settleOnInteraction, {
				capture: true,
				passive: true,
			})
		container.addEventListener('wheel', onPinchWheel, {
			capture: true,
			passive: false,
		})
		container.addEventListener('touchstart', onPinchTouchStart, {
			capture: true,
			passive: true,
		})
		document.addEventListener('touchmove', onPinchTouchMove, {
			capture: true,
			passive: true,
		})
		document.addEventListener('touchend', onPinchTouchEnd, {
			capture: true,
			passive: true,
		})
		document.addEventListener('touchcancel', onPinchTouchEnd, {
			capture: true,
			passive: true,
		})
		map.on('zoomend moveend', scheduleGestureCompletion)
	}
	const applyZoomRange = (range: ReturnType<typeof travelZoomRange>) => {
		const zoom = Math.max(range.minZoom, Math.min(range.maxZoom, map.getZoom()))
		if (Math.abs(zoom - map.getZoom()) > 0.000001)
			map.setZoom(zoom, { animate: false })
		map.setMinZoom(range.minZoom)
		map.setMaxZoom(range.maxZoom)
	}
	const icon = (brand: Brand) =>
		L.divIcon({
			className: 'store-pin-wrapper',
			html: createBrandPin(brand),
			iconSize: [39, 48],
			iconAnchor: [19, 44],
		})
	const fitSelection = (point: Coordinate) => {
		const pixel = map.latLngToContainerPoint([point.lat, point.lng])
		const target = map.containerPointToLatLng(
			pixel.subtract([0, selectionOffset(container)]),
		)
		map.panTo(target, { animate: false })
	}
	const observer = new ResizeObserver(() => {
		container.style.setProperty('--map-height', `${container.clientHeight}px`)
		map.invalidateSize({ animate: false, pan: false })
		if (
			activePoint &&
			summaryMarker &&
			window.matchMedia('(max-width: 700px)').matches &&
			container.querySelector('.map-place-summary')
		)
			fitSelection(activePoint)
	})
	observer.observe(container)
	return {
		provider: 'osm',
		fitBounds(
			bounds,
			{ animate = false, overview = false, summary = false, onComplete } = {},
		) {
			const [top, right, bottom, left] = travelPadding(
				container,
				overview,
				summary,
			)
			const target = L.latLngBounds([
				[bounds[1], bounds[0]],
				[bounds[3], bounds[2]],
			])
			const padding = {
				paddingTopLeft: L.point(left, top),
				paddingBottomRight: L.point(right, bottom),
			}
			cancelView()
			// Widen the previous region's limits before calculating the next fit.
			if (options.plain) {
				map.setMinZoom(4)
				map.setMaxZoom(19)
			}
			const range = options.plain
				? travelZoomRange(
						map.getBoundsZoom(
							target,
							false,
							padding.paddingTopLeft.add(padding.paddingBottomRight),
						),
						overview,
					)
				: null
			const complete = () => {
				finishView = null
				if (range) applyZoomRange(range)
				onComplete?.()
			}
			if (
				animate &&
				!window.matchMedia('(prefers-reduced-motion: reduce)').matches
			) {
				finishView = complete
				map.once('moveend', finishView)
				map.flyToBounds(target, { ...padding, animate: true, duration: 0.65 })
			} else {
				map.fitBounds(target, { ...padding, animate: false })
				complete()
			}
		},
		showRegions(regions, select) {
			selectRegion = select
			const ids = new Set(regions.map(item => item.region.id))
			for (const [id, layer] of regionLayers) {
				if (ids.has(id)) continue
				layer.path.remove()
				regionLayers.delete(id)
			}
			if (!regions.length) return
			const provinces = regions.filter(item => item.region.level === 'province')
			const [west, south, east, north] = regionBounds(
				(provinces.length ? provinces : regions).map(item => item.region),
			)
			const lower = L.CRS.EPSG3857.project(L.latLng(south, west))
			const upper = L.CRS.EPSG3857.project(L.latLng(north, east))
			const frame = [west, south, east, north].join(',')
			const frameChanged = regionSurface?.frame !== frame
			if (!regionSurface) {
				const svg = document.createElementNS(
					'http://www.w3.org/2000/svg',
					'svg',
				)
				svg.setAttribute('preserveAspectRatio', 'none')
				svg.setAttribute('aria-hidden', 'true')
				// Keep one vector surface throughout flyTo, rather than resizing and
				// compositing hundreds of independent SVG surfaces on every zoom frame.
				const groups = ['regions', 'outlines', 'selected'].map(order => {
					const group = document.createElementNS(
						'http://www.w3.org/2000/svg',
						'g',
					)
					group.setAttribute('data-region-order', order)
					svg.append(group)
					return group
				})
				const overlay = L.svgOverlay(
					svg,
					[
						[south, west],
						[north, east],
					],
					{ className: 'travel-region-shape' },
				)
				regionSurface = { svg, groups, overlay, frame: '' }
			}
			if (frameChanged) {
				regionSurface.svg.setAttribute(
					'viewBox',
					`0 0 ${upper.x - lower.x} ${upper.y - lower.y}`,
				)
				regionSurface.overlay.setBounds(
					L.latLngBounds([
						[south, west],
						[north, east],
					]),
				)
				regionSurface.frame = frame
			}
			if (!travelLayers.hasLayer(regionSurface.overlay))
				regionSurface.overlay.addTo(travelLayers)
			for (const item of regions) {
				const style = regionStyle(item)
				const id = item.region.id
				let layer = regionLayers.get(id)
				if (!layer) {
					const path = document.createElementNS(
						'http://www.w3.org/2000/svg',
						'path',
					)
					path.setAttribute('fill-rule', 'evenodd')
					path.setAttribute(
						'class',
						`travel-region-path${item.region.level === 'district' ? ' travel-region-detail' : ''}`,
					)
					path.addEventListener(
						'animationend',
						() => path.classList.remove('travel-region-detail'),
						{ once: true },
					)
					path.setAttribute('vector-effect', 'non-scaling-stroke')
					path.setAttribute('data-region-id', id)
					path.setAttribute('data-region-level', item.region.level)
					layer = {
						geometry: item.geometry,
						path,
						interactive: item.interactive ?? !item.context,
						selectId: item.selectId || id,
					}
					regionLayers.set(id, layer)
					path.addEventListener('click', event => {
						event.stopPropagation()
						const current = regionLayers.get(id)
						if (!regionDragged && current?.interactive)
							selectRegion(current.selectId)
					})
				}
				if (
					frameChanged ||
					layer.geometry !== item.geometry ||
					!layer.path.hasAttribute('d')
				) {
					const parts =
						item.geometry.type === 'Polygon'
							? [item.geometry.coordinates]
							: item.geometry.coordinates
					layer.path.setAttribute(
						'd',
						parts
							.flatMap(part =>
								part.map(
									ring =>
										'M' +
										ring
											.map(([lng, lat]) => {
												const point = L.CRS.EPSG3857.project(L.latLng(lat, lng))
												return `${(point.x - lower.x).toFixed(1)},${(upper.y - point.y).toFixed(1)}`
											})
											.join('L') +
										'Z',
								),
							)
							.join(''),
					)
					layer.geometry = item.geometry
				}
				layer.interactive = item.interactive ?? !item.context
				layer.selectId = item.selectId || id
				const group =
					regionSurface.groups[item.selected ? 2 : item.outline ? 1 : 0]
				if (layer.path.parentNode !== group) group.append(layer.path)
				layer.path.setAttribute('data-region-context', String(!!item.context))
				layer.path.setAttribute('data-region-overview', String(!!item.overview))
				layer.path.setAttribute('data-region-select-id', layer.selectId)
				layer.path.setAttribute('stroke', style.color)
				layer.path.setAttribute('stroke-width', String(style.weight))
				layer.path.setAttribute('stroke-opacity', String(style.opacity))
				layer.path.setAttribute('fill', style.fillColor)
				layer.path.setAttribute('fill-opacity', String(style.fillOpacity))
				layer.path.style.pointerEvents = layer.interactive
					? item.outline
						? 'visibleStroke'
						: 'visiblePainted'
					: 'none'
			}
		},
		getCenter: () => ({ lat: map.getCenter().lat, lng: map.getCenter().lng }),
		setCenter: p => {
			map.setView([p.lat, p.lng], 15, { animate: false })
		},
		zoom: delta => {
			// Manual zoom ends a pending navigation at the user's new view.
			finishManualView()
			map.setZoom(map.getZoom() + delta, {
				animate:
					!options.plain ||
					!window.matchMedia('(prefers-reduced-motion: reduce)').matches,
			})
		},
		onZoomChange(listener) {
			let previous: { canZoomIn: boolean; canZoomOut: boolean } | undefined
			const notify = () => {
				const next = {
					canZoomIn: map.getZoom() < map.getMaxZoom() - 0.000001,
					canZoomOut: map.getZoom() > map.getMinZoom() + 0.000001,
				}
				if (
					previous?.canZoomIn === next.canZoomIn &&
					previous.canZoomOut === next.canZoomOut
				)
					return
				previous = next
				listener(next)
			}
			map.on('zoomend zoomlevelschange', notify)
			notify()
			return () => {
				map.off('zoomend zoomlevelschange', notify)
			}
		},
		onPinchEnd(listener) {
			notifyPinchEnd = listener
			return () => {
				if (notifyPinchEnd === listener) notifyPinchEnd = undefined
				cancelGesture()
			}
		},
		setOrigin(p, gps) {
			origin?.remove()
			origin = L.marker([p.lat, p.lng], {
				interactive: false,
				zIndexOffset: 100,
				icon: L.divIcon({
					className: '',
					html: `<div class="center-dot${gps ? '' : ' manual'}"></div>`,
					iconSize: [15, 15],
					iconAnchor: [7, 7],
				}),
			}).addTo(map)
		},
		showTravelPlaces(locations, select, activeId) {
			selectTravelPlace = select
			const ids = new Set(locations.map(location => location.id))
			for (const [id, item] of travelPlaceMarkers) {
				if (!ids.has(id)) {
					item.marker.remove()
					travelPlaceMarkers.delete(id)
				}
			}
			for (const location of locations) {
				let item = travelPlaceMarkers.get(location.id)
				if (!item) {
					const pin = createSavedLocationPin(
						location,
						id => selectTravelPlace(id),
						'travel',
					)
					L.DomEvent.disableClickPropagation(pin.root)
					L.DomEvent.disableScrollPropagation(pin.root)
					const marker = L.marker([location.lat, location.lng], {
						icon: L.divIcon({
							className: 'travel-place-overlay',
							html: pin.root,
							iconSize: [44, 44],
							iconAnchor: [22, 42],
						}),
						keyboard: false,
						bubblingMouseEvents: false,
						zIndexOffset: 500,
					}).addTo(map)
					item = { marker, pin }
					travelPlaceMarkers.set(location.id, item)
				}
				const active = location.id === activeId
				item.marker.setLatLng([location.lat, location.lng])
				item.marker.setZIndexOffset(active ? 1100 : 500)
				item.pin.root.classList.toggle('active', active)
				item.pin.button.setAttribute('aria-expanded', String(active))
				item.pin.button.setAttribute(
					'aria-label',
					`${location.name} 여행 장소 요약 보기`,
				)
			}
		},
		showSavedLocations(locations, select) {
			savedMarkers.forEach(item => item.marker.remove())
			savedMarkers = locations.map(location => {
				const pin = createSavedLocationPin(location, select)
				L.DomEvent.disableClickPropagation(pin.root)
				L.DomEvent.disableScrollPropagation(pin.root)
				const marker = L.marker([location.lat, location.lng], {
					icon: L.divIcon({
						className: 'saved-location-overlay',
						html: pin.root,
						iconSize: [44, 44],
						iconAnchor: [22, 22],
					}),
					keyboard: false,
					bubblingMouseEvents: false,
					zIndexOffset: 500,
				}).addTo(map)
				return { location, marker, pin }
			})
		},
		selectSavedLocation(id) {
			savedMarkers.forEach(item => {
				const active = item.location.id === id
				selectLocationPin(item.pin, active)
				item.marker.setZIndexOffset(active ? 1100 : 500)
				if (active) {
					const pixel = map.latLngToContainerPoint([
						item.location.lat,
						item.location.lng,
					])
					map.panTo(
						map.containerPointToLatLng(
							pixel.subtract([
								0,
								locationLabelOffset(container, item.pin.label),
							]),
						),
						{ animate: false },
					)
				}
			})
		},
		showPlaces(places, brand, select) {
			markers.forEach(m => m.marker.remove())
			markers = places.map(p => {
				const marker = L.marker([p.lat, p.lng], {
					icon: icon(p.brand || brand),
					title: p.name,
					alt: `${p.name} 지도에서 선택`,
					keyboard: true,
					bubblingMouseEvents: false,
				}).addTo(map)
				marker.on('click', () => select(p.id))
				return { id: p.id, marker, lat: p.lat, lng: p.lng }
			})
		},
		select(id, pan = false) {
			const active = markers.find(m => m.id === id)
			activePoint = active ? { lat: active.lat, lng: active.lng } : null
			markers.forEach(m => {
				const element = m.marker.getElement()
				element?.classList.toggle('active', m.id === id)
				element?.setAttribute('aria-pressed', String(m.id === id))
				m.marker.setZIndexOffset(m.id === id ? 900 : 0)
				if (m.id === id && pan) fitSelection(m)
			})
		},
		setSummary(summary) {
			summaryMarker?.remove()
			summaryMarker = undefined
			if (!summary) return
			L.DomEvent.disableClickPropagation(summary.content)
			L.DomEvent.disableScrollPropagation(summary.content)
			summaryMarker = L.marker([summary.point.lat, summary.point.lng], {
				icon: L.divIcon({
					className: 'map-summary-overlay',
					html: summary.content,
					iconSize: [0, 0],
					iconAnchor: [0, 0],
				}),
				keyboard: false,
				bubblingMouseEvents: false,
				zIndexOffset: 1500,
			}).addTo(map)
		},
		async search(brand, point, radius, requestSignal) {
			const query = buildOverpassQuery(brand, point, radius)
			const endpoint =
				process.env.NEXT_PUBLIC_OVERPASS_URL ||
				'https://overpass.kumi.systems/api/interpreter'
			const response = await fetch(
				`${endpoint}?${new URLSearchParams({ data: query })}`,
				{ signal: requestSignal },
			)
			if (!response.ok)
				throw new Error(
					response.status === 429
						? '검색 요청이 많아요. 잠시 후 다시 찾아주세요.'
						: '매장 검색에 연결하지 못했어요. 잠시 후 다시 찾아주세요.',
				)
			const data = (await response.json()) as {
				elements?: OsmElement[]
				remark?: string
			}
			if (data.remark)
				throw new Error(
					'검색 서버의 응답이 늦어지고 있어요. 잠시 후 다시 찾아주세요.',
				)
			return normalizePlaces(data.elements || [], point)
		},
		destroy() {
			cancelView()
			container.removeEventListener('wheel', onPinchWheel, true)
			container.removeEventListener('touchstart', onPinchTouchStart, true)
			document.removeEventListener('touchmove', onPinchTouchMove, true)
			document.removeEventListener('touchend', onPinchTouchEnd, true)
			document.removeEventListener('touchcancel', onPinchTouchEnd, true)
			for (const event of interactionEvents)
				container.removeEventListener(event, settleOnInteraction, true)
			observer.disconnect()
			map.remove()
		},
	}
}

function selectionOffset(container: HTMLElement) {
	const height = container.clientHeight
	if (window.matchMedia('(min-width: 701px)').matches)
		return Math.min(110, height * 0.18)
	const summary = container.querySelector<HTMLElement>('.map-place-summary')
	const cardHeight = summary?.offsetHeight || 200
	const markerY = Math.min(
		height - 12,
		Math.max(height * 0.62, cardHeight + 64),
	)
	return Math.max(0, markerY - height / 2)
}

function travelPadding(
	container: HTMLElement,
	overview = false,
	summary = false,
): [number, number, number, number] {
	const drawer = container
		.closest('.travel-mode')
		?.querySelector<HTMLElement>('.travel-card')
	const handle = drawer?.querySelector<HTMLElement>('.travel-drawer-toggle')
	const padding: [number, number, number, number] = window.matchMedia(
		'(max-width: 700px)',
	).matches
		? [
				90,
				58,
				handle
					? handle.offsetHeight +
						parseFloat(getComputedStyle(drawer!).paddingBottom) +
						16
					: Math.min(250, container.clientHeight * 0.35),
				18,
			]
		: [45, 76, 45, 45]
	if (summary)
		padding[0] = Math.max(
			padding[0],
			Math.min(300, container.clientHeight * 0.5),
		)
	if (overview) {
		const horizontal = Math.max(padding[1], padding[3])
		return [padding[0], horizontal, padding[2], horizontal]
	}
	return padding
}
function regionStyle(item: RegionDrawing) {
	const color = travelColor(item.color || DEFAULT_TRAVEL_COLOR)
	return {
		color: item.selected ? '#182d3d' : '#a0b0bb',
		weight: item.selected ? 3 : item.overview ? 0.65 : 1,
		opacity: 0.9,
		fillColor:
			item.state === 'all'
				? color.fill
				: item.state === 'partial'
					? color.soft
					: '#ffffff',
		fillOpacity: item.outline ? 0 : 1,
	}
}
function createSavedLocationPin(
	location: SavedLocation,
	select: (id: string) => void,
	variant: 'location' | 'travel' = 'location',
) {
	const root = document.createElement('div')
	root.className =
		variant === 'travel'
			? 'saved-location-pin travel-place-pin'
			: 'saved-location-pin'
	const button = document.createElement('button')
	button.type = 'button'
	button.className =
		variant === 'travel'
			? 'saved-location-star travel-place-marker'
			: 'saved-location-star'
	button.setAttribute(
		'aria-label',
		variant === 'travel'
			? `${location.name} 여행 장소 요약 보기`
			: `${location.name} 저장 위치 이름 보기`,
	)
	button.setAttribute('aria-expanded', 'false')
	const label = document.createElement('span')
	label.id = `saved-location-name-${location.id}`
	label.className = 'saved-location-name'
	label.textContent = location.name
	label.hidden = true
	label.setAttribute('role', 'status')
	button.setAttribute(
		'aria-controls',
		variant === 'location' ? label.id : 'travel-place-summary',
	)
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
	svg.classList.add('icon')
	svg.setAttribute('aria-hidden', 'true')
	const use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
	use.setAttribute(
		'href',
		variant === 'travel' ? '/icons.svg#i-pin' : '/icons.svg#i-star',
	)
	svg.append(use)
	button.append(svg)
	button.addEventListener('click', () => select(location.id))
	root.append(button, label)
	return { root, button, label }
}

function selectLocationPin(
	pin: ReturnType<typeof createSavedLocationPin>,
	active: boolean,
) {
	pin.root.classList.toggle('active', active)
	pin.button.setAttribute('aria-expanded', String(active))
	pin.label.hidden = !active
}

function locationLabelOffset(container: HTMLElement, label: HTMLElement) {
	const height = container.clientHeight
	return Math.max(
		0,
		Math.min(height - 24, Math.max(height / 2, label.offsetHeight + 36)) -
			height / 2,
	)
}

function createBrandPin(brand: Brand): HTMLDivElement {
	const pin = document.createElement('div')
	pin.className = 'store-pin'
	pin.style.setProperty('--brand-color', brand.color)
	const mark = document.createElement('span')
	mark.setAttribute('aria-hidden', 'true')
	if (brand.logoSrc) {
		pin.classList.add('has-brand-logo')
		const logo = document.createElement('img')
		logo.src = brand.logoSrc
		logo.alt = ''
		logo.width = 32
		logo.height = 32
		logo.addEventListener(
			'error',
			() => {
				pin.classList.remove('has-brand-logo')
				mark.textContent = brand.mark
			},
			{ once: true },
		)
		mark.append(logo)
	} else {
		mark.textContent = brand.mark
	}
	pin.append(mark)
	return pin
}

let sdkPromise: Promise<KakaoMaps> | undefined

async function createKakaoMap(
	container: HTMLElement,
	center: Coordinate,
	onMove: () => void,
	onClear: () => void,
	signal: AbortSignal,
	key: string,
): Promise<MapController> {
	sdkPromise ??= new Promise<KakaoMaps>((resolve, reject) => {
		const script = document.createElement('script')
		script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&libraries=services&autoload=false`
		script.onload = () => {
			const maps = window.kakao?.maps
			if (!maps) {
				sdkPromise = undefined
				reject(new Error('카카오 지도 키와 등록된 도메인을 확인해주세요.'))
				return
			}
			maps.load(() => resolve(maps))
		}
		script.onerror = () => {
			sdkPromise = undefined
			reject(new Error('카카오 지도를 불러오지 못했어요.'))
		}
		document.head.append(script)
	})
	const maps = await sdkPromise
	signal.throwIfAborted()
	const map = new maps.Map(container, {
		center: new maps.LatLng(center.lat, center.lng),
		level: 5,
	})
	const service = new maps.services.Places()
	const geocoder = new maps.services.Geocoder()
	let viewCenter = map.getCenter()
	const rememberCenter = () => {
		viewCenter = map.getCenter()
	}
	const handleMove = () => {
		rememberCenter()
		onMove()
	}
	let summaryOverlay: KakaoOverlay | undefined
	let activePoint: Coordinate | null = null
	let travelOverlays: { polygon: KakaoPolygon; click: () => void }[] = []
	const clearRegions = () => {
		travelOverlays.forEach(({ polygon, click }) => {
			maps.event.removeListener(polygon, 'click', click)
			polygon.setMap(null)
		})
		travelOverlays = []
	}
	const fitSelection = (point: Coordinate, animate = true) => {
		const projection = map.getProjection()
		const pixel = projection.containerPointFromCoords(
			new maps.LatLng(point.lat, point.lng),
		)
		viewCenter = projection.coordsFromContainerPoint(
			new maps.Point(pixel.x, pixel.y - selectionOffset(container)),
		)
		if (animate) map.panTo(viewCenter)
		else map.setCenter(viewCenter)
	}
	const observer = new ResizeObserver(() => {
		container.style.setProperty('--map-height', `${container.clientHeight}px`)
		map.relayout()
		map.setCenter(viewCenter)
		if (
			activePoint &&
			summaryOverlay &&
			window.matchMedia('(max-width: 700px)').matches &&
			container.querySelector('.map-place-summary')
		)
			fitSelection(activePoint, false)
	})
	observer.observe(container)
	maps.event.addListener(map, 'dragend', handleMove)
	maps.event.addListener(map, 'zoom_changed', rememberCenter)
	maps.event.addListener(map, 'click', onClear)
	let markers: {
		id: string
		overlay: KakaoOverlay
		element: HTMLButtonElement
		point: Coordinate
	}[] = []
	let origin: KakaoOverlay | undefined
	let savedMarkers: {
		location: SavedLocation
		overlay: KakaoOverlay
		pin: ReturnType<typeof createSavedLocationPin>
	}[] = []
	return {
		provider: 'kakao',
		fitBounds(b, { onComplete } = {}) {
			const [top, right, bottom, left] = travelPadding(container)
			map.setBounds(
				new maps.LatLngBounds(
					new maps.LatLng(b[1], b[0]),
					new maps.LatLng(b[3], b[2]),
				),
				top,
				right,
				bottom,
				left,
			)
			rememberCenter()
			onComplete?.()
		},
		showRegions(regions, select) {
			clearRegions()
			for (const item of regions) {
				const style = regionStyle(item)
				const polygons =
					item.geometry.type === 'Polygon'
						? [item.geometry.coordinates]
						: item.geometry.coordinates
				// Disjoint outer rings and holes share one even-odd polygon per region.
				const polygon = new maps.Polygon({
					map,
					path: polygons
						.flat()
						.map(ring => ring.map(p => new maps.LatLng(p[1], p[0]))),
					strokeWeight: style.weight,
					strokeColor: style.color,
					strokeOpacity: style.opacity,
					fillColor: style.fillColor,
					fillOpacity: style.fillOpacity,
				})
				const click = () => {
					if (!(item.interactive ?? !item.context)) return
					maps.event.preventMap()
					select(item.region.id)
				}
				maps.event.addListener(polygon, 'click', click)
				travelOverlays.push({ polygon, click })
			}
		},
		async findLocations(query, requestSignal) {
			const text = query.trim()
			if (!text || text.length > 100) return []
			function request<T>(
				send: (callback: (items: T[], status: string) => void) => void,
			) {
				return new Promise<T[]>((resolve, reject) => {
					requestSignal.throwIfAborted()
					const abort = () => reject(new DOMException('Aborted', 'AbortError'))
					requestSignal.addEventListener('abort', abort, { once: true })
					try {
						send((items, status) => {
							requestSignal.removeEventListener('abort', abort)
							if (requestSignal.aborted) return
							if (status === maps.services.Status.OK) resolve(items)
							else if (status === maps.services.Status.ZERO_RESULT) resolve([])
							else
								reject(
									new Error(
										'위치 검색에 연결하지 못했어요. 다시 시도해주세요.',
									),
								)
						})
					} catch (error) {
						requestSignal.removeEventListener('abort', abort)
						reject(error)
					}
				})
			}
			const addresses = await request<KakaoAddress>(callback =>
				geocoder.addressSearch(text, callback, { size: 8 }),
			)
			const points = addresses
				.map(item =>
					readLocationPoint({
						name: item.road_address?.building_name || item.address_name,
						address: item.road_address?.address_name || item.address_name,
						lat: Number(item.y),
						lng: Number(item.x),
					}),
				)
				.filter((point): point is NonNullable<typeof point> => !!point)
			if (points.length) return points
			const places = await request<KakaoPlace>(callback =>
				service.keywordSearch(text, callback, { size: 8 }),
			)
			return places
				.map(item =>
					readLocationPoint({
						name: item.place_name,
						address: item.road_address_name || item.address_name,
						lat: Number(item.y),
						lng: Number(item.x),
					}),
				)
				.filter((point): point is NonNullable<typeof point> => !!point)
		},
		getCenter: () => ({
			lat: map.getCenter().getLat(),
			lng: map.getCenter().getLng(),
		}),
		setCenter: p => {
			viewCenter = new maps.LatLng(p.lat, p.lng)
			map.setCenter(viewCenter)
		},
		zoom: delta =>
			map.setLevel(Math.max(1, Math.min(14, map.getLevel() - delta))),
		setOrigin(p, gps) {
			origin?.setMap(null)
			const dot = document.createElement('div')
			dot.className = `center-dot${gps ? '' : ' manual'}`
			origin = new maps.CustomOverlay({
				position: new maps.LatLng(p.lat, p.lng),
				content: dot,
				map,
			})
		},
		showSavedLocations(locations, select) {
			savedMarkers.forEach(item => item.overlay.setMap(null))
			savedMarkers = locations.map(location => {
				const pin = createSavedLocationPin(location, select)
				const overlay = new maps.CustomOverlay({
					position: new maps.LatLng(location.lat, location.lng),
					content: pin.root,
					xAnchor: 0.5,
					yAnchor: 0.5,
					clickable: true,
					zIndex: 500,
					map,
				})
				return { location, overlay, pin }
			})
		},
		selectSavedLocation(id) {
			savedMarkers.forEach(item => {
				const active = item.location.id === id
				selectLocationPin(item.pin, active)
				item.overlay.setZIndex(active ? 1100 : 500)
				if (active) {
					const projection = map.getProjection()
					const pixel = projection.containerPointFromCoords(
						new maps.LatLng(item.location.lat, item.location.lng),
					)
					viewCenter = projection.coordsFromContainerPoint(
						new maps.Point(
							pixel.x,
							pixel.y - locationLabelOffset(container, item.pin.label),
						),
					)
					map.panTo(viewCenter)
				}
			})
		},
		showPlaces(places, brand, select) {
			markers.forEach(m => m.overlay.setMap(null))
			markers = places.map(p => {
				const element = document.createElement('button')
				element.className = 'store-pin-wrapper'
				element.type = 'button'
				element.setAttribute('aria-label', p.name)
				element.append(createBrandPin(p.brand || brand))
				element.onclick = () => select(p.id)
				const overlay = new maps.CustomOverlay({
					position: new maps.LatLng(p.lat, p.lng),
					content: element,
					yAnchor: 1.2,
					clickable: true,
					map,
				})
				return { id: p.id, overlay, element, point: p }
			})
		},
		select(id, pan = false) {
			activePoint = markers.find(m => m.id === id)?.point || null
			markers.forEach(m => {
				m.element.classList.toggle('active', m.id === id)
				m.element.setAttribute('aria-pressed', String(m.id === id))
				m.overlay.setZIndex(m.id === id ? 900 : 0)
				if (m.id === id && pan) fitSelection(m.point)
			})
		},
		setSummary(summary) {
			summaryOverlay?.setMap(null)
			summaryOverlay = summary
				? new maps.CustomOverlay({
						position: new maps.LatLng(summary.point.lat, summary.point.lng),
						content: summary.content,
						map,
						xAnchor: 0,
						yAnchor: 0,
						zIndex: 1200,
						clickable: true,
					})
				: undefined
		},
		search(brand, point, radius, requestSignal) {
			return new Promise((resolve, reject) => {
				requestSignal.throwIfAborted()
				const abort = () => reject(new DOMException('Aborted', 'AbortError'))
				requestSignal.addEventListener('abort', abort, { once: true })
				service.keywordSearch(
					brand.query,
					(data, status) => {
						requestSignal.removeEventListener('abort', abort)
						if (requestSignal.aborted) return
						if (status === maps.services.Status.ZERO_RESULT) {
							resolve([])
							return
						}
						if (status !== maps.services.Status.OK) {
							reject(
								new Error('매장을 찾지 못했어요. 잠시 후 다시 검색해주세요.'),
							)
							return
						}
						resolve(
							data
								.filter(
									p =>
										matchesPlaceCategory(brand, p.category_name) &&
										matchesPlaceName(brand, p.place_name),
								)
								.map(p => ({
									id: p.id,
									name: p.place_name,
									lat: Number(p.y),
									lng: Number(p.x),
									address: p.road_address_name || p.address_name,
									roadAddress: p.road_address_name,
									lotAddress: p.address_name,
									categoryName: p.category_name,
									phone: p.phone || '',
									distance: Number(p.distance),
									url: p.place_url,
									source: 'kakao',
								})),
						)
					},
					{
						...(kakaoCategoryCode(brand)
							? { category_group_code: kakaoCategoryCode(brand) }
							: {}),
						location: new maps.LatLng(point.lat, point.lng),
						radius,
						sort: maps.services.SortBy.DISTANCE,
						size: 15,
					},
				)
			})
		},
		destroy() {
			clearRegions()
			observer.disconnect()
			markers.forEach(m => m.overlay.setMap(null))
			origin?.setMap(null)
			savedMarkers.forEach(item => item.overlay.setMap(null))
			summaryOverlay?.setMap(null)
			maps.event.removeListener(map, 'dragend', handleMove)
			maps.event.removeListener(map, 'zoom_changed', rememberCenter)
			maps.event.removeListener(map, 'click', onClear)
			container.replaceChildren()
		},
	}
}
