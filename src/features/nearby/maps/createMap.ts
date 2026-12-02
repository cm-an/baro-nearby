import type { Marker } from 'leaflet'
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
): Promise<MapController> {
	const key = process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY
	if (key)
		return createKakaoMap(container, center, onMove, onClear, signal, key)
	const L = await import('leaflet')
	signal.throwIfAborted()
	const map = L.map(container, {
		zoomControl: false,
		minZoom: 6,
		maxZoom: 19,
	}).setView([center.lat, center.lng], 15)
	L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
		attribution:
			'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
		maxZoom: 19,
		keepBuffer: 1,
	}).addTo(map)
	map.attributionControl.setPrefix(false)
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
	let savedMarkers: {
		location: SavedLocation
		marker: Marker
		pin: ReturnType<typeof createSavedLocationPin>
	}[] = []
	let activePoint: Coordinate | null = null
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
		getCenter: () => ({ lat: map.getCenter().lat, lng: map.getCenter().lng }),
		setCenter: p => {
			map.setView([p.lat, p.lng], 15, { animate: false })
		},
		zoom: delta => {
			map.setZoom(map.getZoom() + delta)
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

function createSavedLocationPin(
	location: SavedLocation,
	select: (id: string) => void,
) {
	const root = document.createElement('div')
	root.className = 'saved-location-pin'
	const button = document.createElement('button')
	button.type = 'button'
	button.className = 'saved-location-star'
	button.setAttribute('aria-label', `${location.name} 저장 위치 이름 보기`)
	button.setAttribute('aria-expanded', 'false')
	const label = document.createElement('span')
	label.id = `saved-location-name-${location.id}`
	label.className = 'saved-location-name'
	label.textContent = location.name
	label.hidden = true
	label.setAttribute('role', 'status')
	button.setAttribute('aria-controls', label.id)
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
	svg.classList.add('icon')
	svg.setAttribute('aria-hidden', 'true')
	const use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
	use.setAttribute('href', '/icons.svg#i-star')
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
