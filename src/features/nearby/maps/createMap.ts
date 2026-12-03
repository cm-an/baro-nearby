import type { Marker } from 'leaflet'
import type { RegionDrawing } from '../model/travel'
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
	const map = L.map(container, {
		zoomControl: false,
		minZoom: options.plain ? 4 : 6,
		maxZoom: 19,
		zoomSnap: options.plain ? 0.25 : 1,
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
	let savedMarkers: {
		location: SavedLocation
		marker: Marker
		pin: ReturnType<typeof createSavedLocationPin>
	}[] = []
	let activePoint: Coordinate | null = null
	const travelLayers = L.layerGroup().addTo(map)
	let regionLabels: HTMLElement[] = []
	let regionFrame = 0
	const arrangeLabels = () => {
		cancelAnimationFrame(regionFrame)
		regionFrame = requestAnimationFrame(() =>
			arrangeRegionLabels(regionLabels, container),
		)
	}
	map.on('moveend', arrangeLabels)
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
		fitBounds(bounds) {
			const [top, right, bottom, left] = travelPadding(container)
			map.fitBounds(
				[
					[bounds[1], bounds[0]],
					[bounds[3], bounds[2]],
				],
				{
					paddingTopLeft: [left, top],
					paddingBottomRight: [right, bottom],
					animate: false,
				},
			)
		},
		showRegions(regions, select) {
			travelLayers.clearLayers()
			regionLabels = []
			for (const item of regions) {
				const style = regionStyle(item)
				const coords =
					item.geometry.type === 'Polygon'
						? [item.geometry.coordinates]
						: item.geometry.coordinates
				const polygon = L.polygon(
					coords.map(part =>
						part.map(ring => ring.map(p => [p[1], p[0]] as [number, number])),
					),
					{ ...style, bubblingMouseEvents: false },
				).addTo(travelLayers)
				polygon.on('click', () => select(item.region.id))
				if (!options.plain) {
					const tooltip = document.createElement('span')
					tooltip.textContent = item.region.name
					polygon.bindTooltip(tooltip, { sticky: true })
				}
				if (
					item.region.level === 'province' ||
					(options.plain && (!regions.some(r => r.selected) || item.selected))
				) {
					const label = regionLabel(item.region.name, () =>
						select(item.region.id),
					)
					regionLabels.push(label)
					L.DomEvent.disableClickPropagation(label)
					L.marker([...regionLabelPoint(item)], {
						icon: L.divIcon({
							className: 'travel-label-anchor',
							html: label,
							iconSize: [0, 0],
						}),
						keyboard: false,
						bubblingMouseEvents: false,
					}).addTo(travelLayers)
				}
			}
			arrangeLabels()
		},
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
			cancelAnimationFrame(regionFrame)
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
): [number, number, number, number] {
	return window.matchMedia('(max-width: 700px)').matches
		? [90, 58, Math.min(250, container.clientHeight * 0.35), 18]
		: [45, 76, 45, 45]
}
function regionStyle(item: RegionDrawing) {
	return {
		color: item.selected ? '#182d3d' : '#a0b0bb',
		weight: item.selected ? 3 : 1,
		opacity: 0.9,
		fillColor:
			item.state === 'all'
				? '#ef512e'
				: item.state === 'partial'
					? '#ffd8c7'
					: '#ffffff',
		fillOpacity: 1,
	}
}
function arrangeRegionLabels(labels: HTMLElement[], container: HTMLElement) {
	const frame = container.getBoundingClientRect()
	if (!frame.width || !frame.height) return
	const mobile = window.matchMedia('(max-width: 700px)').matches
	const card = container
		.closest('.travel-mode')
		?.querySelector('.travel-card')
		?.getBoundingClientRect()
	const occupied: {
		left: number
		right: number
		top: number
		bottom: number
	}[] = []
	const controls = container.parentElement
		?.querySelector('.travel-map-controls')
		?.getBoundingClientRect()
	if (controls) occupied.push(controls)
	const options: [number, number][] = []
	for (let x = -144; x <= 144; x += 24)
		for (let y = -144; y <= 144; y += 24) options.push([x, y])
	options.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1])
	for (const label of labels) {
		if (label.parentElement) label.parentElement.style.pointerEvents = 'none'
		label.style.pointerEvents = 'auto'
		label.style.translate = '0px 0px'
		label.style.visibility = 'visible'
		const rect = label.getBoundingClientRect()
		if (
			rect.right < frame.left ||
			rect.left > frame.right ||
			rect.bottom < frame.top ||
			rect.top > frame.bottom
		)
			continue
		const offset = options.find(([x, y]) => {
			const r = {
				left: rect.left + x,
				right: rect.right + x,
				top: rect.top + y,
				bottom: rect.bottom + y,
			}
			return (
				r.left >= frame.left + 6 &&
				r.right <= frame.right - 6 &&
				r.top >= frame.top + (mobile ? 74 : 8) &&
				r.bottom <= (mobile && card ? card.top - 8 : frame.bottom - 8) &&
				!occupied.some(
					b =>
						r.left < b.right + 2 &&
						r.right > b.left - 2 &&
						r.top < b.bottom + 2 &&
						r.bottom > b.top - 2,
				)
			)
		})
		if (!offset) {
			label.style.visibility = 'hidden'
			continue
		}
		const [x, y] = offset
		label.style.translate = `${x}px ${y}px`
		label.style.setProperty('--label-line', `${Math.hypot(x, y)}px`)
		label.style.setProperty('--label-angle', `${Math.atan2(-y, -x)}rad`)
		occupied.push({
			left: rect.left + x,
			right: rect.right + x,
			top: rect.top + y,
			bottom: rect.bottom + y,
		})
	}
}

function regionLabelPoint(item: RegionDrawing): [number, number] {
	const parts =
		item.geometry.type === 'Polygon'
			? [item.geometry.coordinates]
			: item.geometry.coordinates
	let largest = parts[0][0],
		area = 0
	for (const [ring] of parts) {
		const size = Math.abs(
			ring.reduce((sum, p, i) => {
				const next = ring[(i + 1) % ring.length]
				return sum + p[0] * next[1] - next[0] * p[1]
			}, 0),
		)
		if (size > area) {
			area = size
			largest = ring
		}
	}
	const xs = largest.map(p => p[0]),
		ys = largest.map(p => p[1])
	return [
		(Math.min(...ys) + Math.max(...ys)) / 2,
		(Math.min(...xs) + Math.max(...xs)) / 2,
	]
}

function regionLabel(name: string, select: () => void) {
	const label = document.createElement('button')
	label.type = 'button'
	label.className = 'travel-region-label'
	label.textContent = name
		.replace('충청북도', '충북')
		.replace('충청남도', '충남')
		.replace('경상북도', '경북')
		.replace('경상남도', '경남')
		.replace('전라남도', '전남')
		.replace('특별자치도', '')
		.replace('특별자치시', '')
		.replace('특별시', '')
		.replace('광역시', '')
	label.setAttribute('aria-label', `${name} 지역 선택`)
	const text = document.createElement('span')
	text.textContent = label.textContent
	label.replaceChildren(text)
	label.addEventListener('click', event => {
		event.stopPropagation()
		select()
	})
	return label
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
	let travelOverlays: { polygon: KakaoPolygon; click: () => void }[] = []
	let travelLabels: KakaoOverlay[] = []
	let regionLabels: HTMLElement[] = []
	let regionFrame = 0
	const arrangeLabels = () => {
		cancelAnimationFrame(regionFrame)
		regionFrame = requestAnimationFrame(() =>
			arrangeRegionLabels(regionLabels, container),
		)
	}
	maps.event.addListener(map, 'idle', arrangeLabels)
	const clearRegions = () => {
		travelOverlays.forEach(({ polygon, click }) => {
			maps.event.removeListener(polygon, 'click', click)
			polygon.setMap(null)
		})
		travelLabels.forEach(label => label.setMap(null))
		travelOverlays = []
		travelLabels = []
		regionLabels = []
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
		fitBounds(b) {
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
					maps.event.preventMap()
					select(item.region.id)
				}
				maps.event.addListener(polygon, 'click', click)
				travelOverlays.push({ polygon, click })
				if (item.region.level === 'province') {
					const label = regionLabel(item.region.name, () => {
						maps.event.preventMap()
						select(item.region.id)
					})
					regionLabels.push(label)
					travelLabels.push(
						new maps.CustomOverlay({
							map,
							position: new maps.LatLng(...regionLabelPoint(item)),
							content: label,
							xAnchor: 0.5,
							yAnchor: 0.5,
							zIndex: 20,
							clickable: true,
						}),
					)
				}
			}
			arrangeLabels()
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
			cancelAnimationFrame(regionFrame)
			maps.event.removeListener(map, 'idle', arrangeLabels)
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
