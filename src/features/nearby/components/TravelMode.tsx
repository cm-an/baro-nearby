'use client'

import {
	useEffect,
	useMemo,
	useRef,
	useState,
	type PointerEvent,
	type CSSProperties,
} from 'react'
import { useForm } from 'react-hook-form'
import { createPortal } from 'react-dom'
import Icon from '@components/Icon'
import { createMap } from '../maps/createMap'
import { useTravelPlaces } from '../hooks/useTravelPlaces'
import { useAccountTravel } from '../hooks/useAccountTravel'
import { useAuth } from '../../account/AuthProvider'
import TravelAccount from '../../account/TravelAccount'
import {
	travelPlaceBounds,
	travelPlacesBounds,
	travelPlaceDistrictMap,
	filterTravelPlaces,
	travelTimelineEntries,
	type TravelPlace,
	EMPTY_TRAVEL_PLACE_FILTERS,
	UNMATCHED_TRAVEL_REGION,
	type TravelPlaceFilters,
	withTravelPlaceVisits,
} from '../model/travelPlaces'
import TravelPlacesDialog from './TravelPlacesDialog'
import TravelTimeline from './TravelTimeline'
import TravelRegionNavigation from './TravelRegionNavigation'
import { TravelPlaceSummary } from './MapPlaceSummary'
import type { MapController } from '../model/types'
import {
	TRAVEL_KEY,
	LEGACY_TRAVEL_KEY,
	loadTravelIndex,
	loadTravelGeometry,
	loadTravelOverview,
	travelMapDrawings,
	canSelectTravelRegion,
	travelPinchShouldGoUp,
	KOREA_OVERVIEW_BOUNDS,
	restoreTravelRecord,
	toggleTravelVisit,
	toggleTravelMapVisit,
	TRAVEL_CUSTOM_COLOR,
	DEFAULT_TRAVEL_COLOR,
	travelColor,
	travelRegionColor,
	travelRegionDefaultColor,
	setTravelRegionColor,
	visitCounts,
	visitLabel,
	visitState,
	type Region,
	type RegionFeature,
	type TravelIndex,
	type TravelRecord,
	type Bounds,
} from '../model/travel'

let volatileRecord: TravelRecord | null = null
type TravelLayer = { key: string; features: RegionFeature[]; error?: string }

type TravelProps = {
	onClose: () => void
	findLocations?: MapController['findLocations']
}
export default function TravelMode({ onClose, findLocations }: TravelProps) {
	const auth = useAuth()
	const [index, setIndex] = useState<TravelIndex | null>(null)
	const [error, setError] = useState('')
	const [attempt, setAttempt] = useState(0)
	useEffect(() => {
		const controller = new AbortController()
		const timeout = setTimeout(() => controller.abort(), 20000)
		setError('')
		loadTravelIndex(controller.signal)
			.then(setIndex)
			.catch(() => {
				if (!controller.signal.aborted)
					setError('지역 정보를 불러오지 못했어요. 다시 시도해주세요.')
			})
			.finally(() => clearTimeout(timeout))
		const abort = () =>
			setError('지역 정보의 응답이 늦어요. 다시 시도해주세요.')
		controller.signal.addEventListener('abort', abort, { once: true })
		return () => {
			clearTimeout(timeout)
			controller.signal.removeEventListener('abort', abort)
			controller.abort()
		}
	}, [attempt])
	if (index && auth.ready)
		return (
			<TravelMap
				key={auth.user?.id || 'guest'}
				index={index}
				onClose={onClose}
				findLocations={findLocations}
			/>
		)
	return (
		<main className='travel-loading'>
			<h1>나의 여행 지도</h1>
			<p role='status'>{error || '대한민국 지역 지도를 준비하고 있어요…'}</p>
			{error && (
				<button className='retry-button' onClick={() => setAttempt(v => v + 1)}>
					다시 시도
				</button>
			)}
			<button className='text-button' onClick={onClose}>
				주변 매장으로 돌아가기
			</button>
		</main>
	)
}

function TravelMap({
	index,
	onClose,
	findLocations,
}: TravelProps & { index: TravelIndex }) {
	const guestPlaces = useTravelPlaces()
	const account = useAccountTravel(index)
	const { auth, store, state: cloud } = account
	const places =
		auth.user && store
			? {
					...guestPlaces,
					items: cloud.items,
					ready: !cloud.loading || cloud.items.length > 0,
					readOnly: !cloud.connected || cloud.loading || cloud.busy,
					warning: cloud.loading
						? '계정의 최신 여행 기록을 확인하고 있어요.'
						: cloud.error || cloud.notice,
					save: store.savePlace,
					remove: store.removePlace,
					saveVisit: store.saveVisit,
					removeVisit: store.removeVisit,
				}
			: guestPlaces
	const [travelView, setTravelView] = useState<'map' | 'timeline'>('map')
	const [timelineOnly, setTimelineOnly] = useState(false)
	const [summaryVisitId, setSummaryVisitId] = useState<string | undefined>()
	const [markersVisible, setMarkersVisible] = useState(true)
	const [placeFilters, setPlaceFilters] = useState<TravelPlaceFilters>(
		EMPTY_TRAVEL_PLACE_FILTERS,
	)
	const [filterViewBounds, setFilterViewBounds] = useState<Bounds | null>(null)
	const [placeDialog, setPlaceDialog] = useState<{
		id: string | null
		visitId?: string
	} | null>(null)
	const [focusedPlaceId, setFocusedPlaceId] = useState<string | null>(null)
	const focusedPlace = places.items.find(item => item.id === focusedPlaceId)
	const [summaryPlaceId, setSummaryPlaceId] = useState<string | null>(null)
	const [summaryHost, setSummaryHost] = useState<HTMLDivElement | null>(null)
	useEffect(() => {
		const host = document.createElement('div')
		host.className = 'map-summary-anchor'
		setSummaryHost(host)
	}, [])
	const container = useRef<HTMLDivElement>(null)
	const backButton = useRef<HTMLButtonElement>(null)
	const drawer = useRef<HTMLElement>(null)
	const drawerToggle = useRef<HTMLButtonElement>(null)
	const drawerDrag = useRef<{
		id: number
		y: number
		height: number
		min: number
		max: number
		moved: boolean
	} | null>(null)
	const suppressDrawerClick = useRef(false)
	const [mobile, setMobile] = useState(false)
	const [drawerOpen, setDrawerOpen] = useState(false)
	const [map, setMap] = useState<MapController | null>(null)
	const fittedMap = useRef<MapController | null>(null)
	const [mapError, setMapError] = useState('')
	const [mapAttempt, setMapAttempt] = useState(0)
	const [fitAttempt, setFitAttempt] = useState(0)
	const [zoomActions, setZoomActions] = useState({
		canZoomIn: true,
		canZoomOut: true,
	})
	const [path, setPath] = useState<string[]>([])
	const [selectedId, setSelectedId] = useState<string | null>(null)
	const [data, setData] = useState<TravelLayer | null>(null)
	const [displayed, setDisplayed] = useState<TravelLayer | null>(null)
	const [country, setCountry] = useState<RegionFeature[]>([])
	const [overview, setOverview] = useState<Record<string, RegionFeature[]>>({})
	const [overviewLoading, setOverviewLoading] = useState(false)
	const [overviewError, setOverviewError] = useState('')
	const [overviewAttempt, setOverviewAttempt] = useState(0)
	const [viewportKey, setViewportKey] = useState<string | null>(null)
	const [attempt, setAttempt] = useState(0)
	const [guestRecord, setGuestRecord] = useState<TravelRecord>({
		version: 2,
		boundaryVersion: index.boundaryVersion,
		visitedDistrictIds: [],
	})
	const [guestReady, setGuestReady] = useState(false)
	const [guestReadOnly, setGuestReadOnly] = useState(false)
	const [guestStorageWarning, setGuestStorageWarning] = useState('')
	const record = auth.user ? cloud.record : guestRecord
	const ready = auth.user ? cloud.connected : guestReady
	const readOnly = auth.user
		? !cloud.connected || cloud.loading || cloud.busy
		: guestReadOnly
	const storageWarning = auth.user
		? cloud.error || cloud.notice
		: guestStorageWarning
	const form = useForm<{ region: string }>({ defaultValues: { region: '' } })
	const parentId = path[path.length - 1] || null
	const key = parentId || 'korea'
	const parent = parentId ? index.byId.get(parentId)! : null
	const selected = selectedId ? index.byId.get(selectedId) : undefined
	const regions = index.children.get(parentId) || []
	const placeDistricts = useMemo(
		() =>
			travelPlaceDistrictMap(
				index,
				[...Object.values(overview).flat(), ...(displayed?.features || [])],
				places.items,
			),
		[index, overview, displayed, places.items],
	)
	const placeDistrictIds = useMemo(
		() => [...new Set(placeDistricts.values())],
		[placeDistricts],
	)
	const matchedPlaces = useMemo(
		() => filterTravelPlaces(places.items, index, placeDistricts, placeFilters),
		[places.items, index, placeDistricts, placeFilters],
	)
	const filteredPlaces = useMemo(
		() =>
			timelineOnly
				? [
						...new Map(
							travelTimelineEntries(matchedPlaces, placeFilters.query).map(
								entry => [entry.place.id, entry.place],
							),
						).values(),
					]
				: matchedPlaces,
		[matchedPlaces, timelineOnly, placeFilters.query],
	)
	const hasPlaceFilters = !!(
		timelineOnly ||
		placeFilters.query.trim() ||
		placeFilters.provinceId ||
		placeFilters.districtId
	)
	const placeFilterLabel = [
		timelineOnly ? '방문 기록' : '',
		placeFilters.query.trim(),
		placeFilters.provinceId === UNMATCHED_TRAVEL_REGION
			? '지역 미확인'
			: index.byId.get(placeFilters.provinceId)?.name,
		index.byId.get(placeFilters.districtId)?.name,
	]
		.filter(Boolean)
		.join(' · ')
	const summaryPlace = filteredPlaces.find(item => item.id === summaryPlaceId)
	const visibleFocusedPlace = filteredPlaces.some(
		item => item.id === focusedPlaceId,
	)
		? focusedPlace
		: undefined
	useEffect(() => {
		if (
			summaryPlaceId &&
			!filteredPlaces.some(item => item.id === summaryPlaceId)
		)
			setSummaryPlaceId(null)
	}, [filteredPlaces, summaryPlaceId])
	// Filtering markers never removes the visits derived from all saved places.
	const displayRecord = useMemo(
		() => withTravelPlaceVisits(record, placeDistrictIds),
		[record, placeDistrictIds],
	)
	const selectedHasPlace = !!selected && placeDistrictIds.includes(selected.id)
	const counts = useMemo(
		() => visitCounts(index, displayRecord.visitedDistrictIds),
		[index, displayRecord],
	)
	const provinces = index.children.get(null)!
	const total = parent
		? index.totals.get(parent.id)!
		: index.nodes.filter(n => n.level === 'district').length
	const visited = parent
		? counts.get(parent.id) || 0
		: provinces.reduce((sum, p) => sum + (counts.get(p.id) || 0), 0)
	const current = data?.key === key ? data : null
	const loading = !current || (!current.error && displayed?.key !== key)
	function clearSelection() {
		setSelectedId(null)
		setSummaryPlaceId(null)
	}
	const events = useRef({
		choose,
		openPlace,
		clear: clearSelection,
		pinch: handlePinch,
	})
	events.current = {
		choose,
		openPlace,
		clear: clearSelection,
		pinch: handlePinch,
	}
	useEffect(() => {
		const media = window.matchMedia('(max-width: 700px)')
		const update = () => setMobile(media.matches)
		update()
		media.addEventListener('change', update)
		return () => media.removeEventListener('change', update)
	}, [])
	function startDrawerDrag(event: PointerEvent<HTMLButtonElement>) {
		if (!mobile || !event.isPrimary || event.button !== 0) return
		const element = drawer.current!
		const min = 80 + parseFloat(getComputedStyle(element).paddingBottom)
		drawerDrag.current = {
			id: event.pointerId,
			y: event.clientY,
			height: element.getBoundingClientRect().height,
			min,
			max: Math.max(
				min,
				Math.min(
					340,
					element.closest<HTMLElement>('.travel-mode')!.clientHeight * 0.52,
				),
			),
			moved: false,
		}
		suppressDrawerClick.current = false
		event.currentTarget.setPointerCapture(event.pointerId)
	}
	function moveDrawerDrag(event: PointerEvent<HTMLButtonElement>) {
		const gesture = drawerDrag.current
		if (!gesture || gesture.id !== event.pointerId) return
		const delta = gesture.y - event.clientY
		if (!gesture.moved && Math.abs(delta) < 6) return
		gesture.moved = true
		drawer.current!.dataset.dragging = 'true'
		drawer.current!.style.height = `${Math.max(gesture.min, Math.min(gesture.max, gesture.height + delta))}px`
	}
	function finishDrawerDrag(
		event: PointerEvent<HTMLButtonElement>,
		cancelled = false,
	) {
		const gesture = drawerDrag.current
		if (!gesture || gesture.id !== event.pointerId) return
		drawerDrag.current = null
		suppressDrawerClick.current = !cancelled && gesture.moved
		if (!cancelled && gesture.moved) {
			const delta = gesture.y - event.clientY
			setDrawerOpen(
				Math.abs(delta) > 32
					? delta > 0
					: gesture.height + delta > (gesture.min + gesture.max) / 2,
			)
		}
		drawer.current!.style.removeProperty('height')
		delete drawer.current!.dataset.dragging
		if (event.currentTarget.hasPointerCapture(event.pointerId))
			event.currentTarget.releasePointerCapture(event.pointerId)
	}
	useEffect(() => {
		backButton.current?.focus({ preventScroll: true })
		if (volatileRecord?.boundaryVersion === index.boundaryVersion) {
			setGuestRecord(volatileRecord)
			setGuestStorageWarning(
				'기기에 저장할 수 없어 이번 방문에서만 기록이 유지돼요.',
			)
			setGuestReady(true)
			return
		}
		try {
			const saved = localStorage.getItem(TRAVEL_KEY)
			const restored = restoreTravelRecord(
				saved,
				index,
				saved === null ? localStorage.getItem(LEGACY_TRAVEL_KEY) : null,
			)
			setGuestRecord(restored.record)
			setGuestReadOnly(restored.readOnly)
			setGuestStorageWarning(restored.warning)
			if (restored.migrated) {
				volatileRecord = restored.record
				localStorage.setItem(TRAVEL_KEY, JSON.stringify(restored.record))
				volatileRecord = null
			}
		} catch {
			setGuestStorageWarning(
				'기기에 저장할 수 없어 이번 방문에서만 기록이 유지돼요.',
			)
		}
		setGuestReady(true)
	}, [index.boundaryVersion])
	useEffect(() => {
		const controller = new AbortController()
		let instance: MapController | null = null
		setMapError('')
		createMap(
			container.current!,
			{ lat: 36.2, lng: 127.8 },
			() => {},
			() => events.current.clear(),
			controller.signal,
			{ plain: true },
		)
			.then(value => {
				if (controller.signal.aborted) return value.destroy()
				instance = value
				setMap(value)
			})
			.catch(error => {
				if (!controller.signal.aborted)
					setMapError(
						error instanceof Error
							? error.message
							: '지도를 불러오지 못했어요.',
					)
			})
		return () => {
			controller.abort()
			instance?.destroy()
			setMap(null)
		}
	}, [mapAttempt])
	useEffect(() => {
		const controller = new AbortController()
		let timedOut = false
		const timeout = setTimeout(() => {
			timedOut = true
			controller.abort()
		}, 20000)
		loadTravelGeometry(index, parentId, controller.signal)
			.then(features => {
				if (!controller.signal.aborted) {
					setData({ key, features })
					if (parentId === null) setCountry(features)
				}
			})
			.catch(error => {
				if (!controller.signal.aborted || timedOut)
					setData({
						key,
						features: [],
						error: timedOut
							? '지역 경계의 응답이 늦어요. 다시 시도해주세요.'
							: error instanceof Error
								? error.message
								: '경계를 불러오지 못했어요.',
					})
			})
			.finally(() => clearTimeout(timeout))
		return () => {
			clearTimeout(timeout)
			controller.abort()
		}
	}, [index, parentId, key, attempt])
	useEffect(() => {
		if (!country.length) return
		const controller = new AbortController()
		let timedOut = false
		const timeout = setTimeout(() => {
			timedOut = true
			controller.abort()
		}, 20000)
		setOverviewLoading(true)
		setOverviewError('')
		loadTravelOverview(index, controller.signal, (id, features) => {
			setOverview(previous =>
				previous[id] === features ? previous : { ...previous, [id]: features },
			)
		})
			.then(failed => {
				if (!controller.signal.aborted && failed.length)
					setOverviewError('일부 시·군·구 경계를 불러오지 못했어요.')
			})
			.catch(() => {
				if (!controller.signal.aborted || timedOut)
					setOverviewError('전국 시·군·구 경계의 응답이 늦어요.')
			})
			.finally(() => {
				clearTimeout(timeout)
				if (!controller.signal.aborted || timedOut) setOverviewLoading(false)
			})
		return () => {
			clearTimeout(timeout)
			controller.abort()
		}
	}, [index, country, overviewAttempt])
	useEffect(() => {
		form.reset({ region: selectedId || '' })
	}, [parentId, selectedId, form.reset])
	useEffect(() => {
		if (current && !current.error && viewportKey === key) setDisplayed(current)
	}, [current, viewportKey, key])
	useEffect(() => {
		if (!map) return
		map.showRegions(
			travelMapDrawings(index, displayRecord, {
				country,
				overview: Object.values(overview).flat(),
				active: displayed?.features || [],
				parentId,
				selectedId,
				transitioning: displayed?.key !== key,
				loading,
			}),
			id => events.current.choose(id),
		)
	}, [
		map,
		displayed,
		country,
		index,
		selectedId,
		parentId,
		key,
		loading,
		displayRecord,
		overview,
	])
	useEffect(() => {
		if (!map || !container.current) return
		let active = true
		const onComplete = () => {
			if (active) setViewportKey(key)
		}
		setViewportKey(null)
		const element = container.current
		const bounds = focusedPlace
			? travelPlaceBounds(focusedPlace)
			: filterViewBounds ||
				selected?.bounds ||
				parent?.bounds ||
				KOREA_OVERVIEW_BOUNDS
		const overview = !focusedPlace && !filterViewBounds && !selected && !parent
		map.fitBounds(bounds, {
			animate: fittedMap.current === map,
			overview,
			summary: !!focusedPlace,
			onComplete,
		})
		fittedMap.current = map
		let width = element.clientWidth
		let height = element.clientHeight
		const observer = new ResizeObserver(() => {
			if (width === element.clientWidth && height === element.clientHeight)
				return
			width = element.clientWidth
			height = element.clientHeight
			map.fitBounds(bounds, { overview, summary: !!focusedPlace, onComplete })
		})
		observer.observe(element)
		return () => {
			active = false
			observer.disconnect()
		}
	}, [
		map,
		parent,
		provinces,
		selected,
		key,
		fitAttempt,
		focusedPlace,
		filterViewBounds,
	])
	useEffect(() => {
		map?.showTravelPlaces?.(
			markersVisible ? filteredPlaces : [],
			id => events.current.openPlace(id),
			summaryPlaceId,
		)
	}, [map, filteredPlaces, summaryPlaceId, markersVisible])
	useEffect(() => {
		map?.setSummary(
			travelView === 'map' &&
				markersVisible &&
				summaryPlace &&
				summaryHost &&
				!placeDialog
				? { point: summaryPlace, content: summaryHost }
				: null,
		)
	}, [map, summaryPlace, summaryHost, placeDialog, markersVisible, travelView])
	useEffect(() => map?.onZoomChange?.(setZoomActions), [map])
	useEffect(
		() => map?.onPinchEnd?.(zoomDelta => events.current.pinch(zoomDelta)),
		[map],
	)
	function handlePinch(zoomDelta: number) {
		if (
			travelView !== 'map' ||
			placeDialog ||
			focusedPlace ||
			filterViewBounds ||
			loading ||
			viewportKey !== key
		)
			return
		if (travelPinchShouldGoUp(zoomDelta, parentId, selectedId)) goUp()
	}
	function refit() {
		setViewportKey(null)
		setFitAttempt(value => value + 1)
	}
	function refitRegion() {
		setFilterViewBounds(null)
		setFocusedPlaceId(null)
		setSummaryPlaceId(null)
		refit()
	}
	function navigate(next: string[]) {
		setFilterViewBounds(null)
		setFocusedPlaceId(null)
		setSummaryPlaceId(null)
		setPath(next)
		setSelectedId(null)
		refit()
	}
	function goUp() {
		if (focusedPlace || filterViewBounds) navigate([])
		else if (selectedId) setSelectedId(null)
		else {
			navigate(path.slice(0, -1))
			container.current?.focus({ preventScroll: true })
		}
	}
	function selectNavigationRegion(id: string | null) {
		if (id === null) {
			navigate([])
			return
		}
		const region = index.byId.get(id)
		if (region?.level === 'province') navigate([region.id])
		else if (region?.level === 'district' && region.parentId) {
			navigate([region.parentId])
			setSelectedId(region.id)
		}
	}
	function choose(id: string) {
		const region = index.byId.get(id)
		if (!region || !canSelectTravelRegion(region, parentId)) return
		if (region.level === 'district') {
			const features = [
				...(overview[region.parentId!] || []),
				...(current?.features || []),
				...(displayed?.features || []),
			]
			if (!features.some(feature => feature.properties.id === id)) return
			navigate([region.parentId!])
			setSelectedId(id)
			return
		}
		if (!country.some(feature => feature.properties.id === id)) return
		const children = index.children.get(id) || []
		navigate([id])
		if (
			region.level === 'province' &&
			children.length === 1 &&
			region.bounds.every(
				(v, i) => Math.abs(v - children[0].bounds[i]) < 0.0001,
			)
		)
			setSelectedId(children[0].id)
	}
	function focusPlace(id: string, visitId?: string) {
		setTravelView('map')
		setSummaryVisitId(visitId)
		setFilterViewBounds(null)
		setMarkersVisible(true)
		setPath([])
		setSelectedId(null)
		setFocusedPlaceId(id)
		setSummaryPlaceId(id)
		setDrawerOpen(false)
		refit()
	}
	function openPlace(id: string) {
		focusPlace(id)
	}
	function togglePlaceMarkers() {
		if (markersVisible) setSummaryPlaceId(null)
		setMarkersVisible(visible => !visible)
	}
	function showFilteredPlaces() {
		showPlacesOnMap(filteredPlaces)
	}
	function changePlaceFilters(filters: TravelPlaceFilters) {
		setPlaceFilters(filters)
		setTimelineOnly(false)
	}
	function showPlacesOnMap(items: TravelPlace[]) {
		const bounds = travelPlacesBounds(items)
		if (!bounds) return
		setTravelView('map')
		setFilterViewBounds(bounds)
		setMarkersVisible(true)
		setFocusedPlaceId(null)
		setSummaryPlaceId(null)
		setPath([])
		setSelectedId(null)
		setDrawerOpen(false)
		closePlaces()
		refit()
	}
	function clearPlaceSummary() {
		setSummaryPlaceId(null)
		container.current?.focus({ preventScroll: true })
	}
	function closePlaces() {
		setPlaceDialog(null)
		requestAnimationFrame(() =>
			(travelView === 'map'
				? container.current
				: document.getElementById('travel-view-timeline')
			)?.focus({ preventScroll: true }),
		)
	}
	function toggle() {
		if (!selected || !ready || readOnly) return
		saveRecord(toggleTravelVisit(record, index, selected.id))
	}
	function quickVisit() {
		if (!selected || !ready || readOnly || loading || current?.error) return
		saveRecord(toggleTravelMapVisit(record, index, selected.id))
	}
	function changeColor(color: 'red' | null) {
		const region = selected || parent
		if (!region || !ready || readOnly || loading || current?.error) return
		saveRecord(setTravelRegionColor(record, index, region.id, color))
	}
	function saveRecord(next: TravelRecord) {
		if (auth.user && store) {
			void store.saveRecord(next)
			return
		}
		setGuestRecord(next)
		try {
			localStorage.setItem(TRAVEL_KEY, JSON.stringify(next))
			volatileRecord = null
			setGuestStorageWarning('')
		} catch {
			volatileRecord = next
			setGuestStorageWarning(
				'기기에 저장할 수 없어 이번 방문에서만 기록이 유지돼요.',
			)
		}
	}
	const nextLabel = !parent ? '시·도' : '시·군·구'
	const statusLabel = (region: Region) =>
		region.level === 'district'
			? counts.get(region.id)
				? '방문'
				: '미방문'
			: visitLabel[
					visitState(counts.get(region.id) || 0, index.totals.get(region.id)!)
				]
	const unknown =
		record.visitedDistrictIds.filter(
			id => index.byId.get(id)?.level !== 'district',
		).length + (record.unmappedTownIds?.length || 0)
	const regionTitle = selected?.name || parent?.name || '대한민국'
	const progressText = selected
		? `${statusLabel(selected)} · ${parent?.name || ''}`
		: `방문 ${visited.toLocaleString()} / ${total.toLocaleString()}개 시·군·구`
	const activeRegion = selected || parent
	const activeColor = travelColor(
		activeRegion
			? travelRegionColor(displayRecord, index, activeRegion.id)
			: DEFAULT_TRAVEL_COLOR,
	)
	const baseColor = travelColor(
		activeRegion
			? travelRegionDefaultColor(displayRecord, index, activeRegion.id)
			: DEFAULT_TRAVEL_COLOR,
	)
	const hasCustomColor =
		!!activeRegion && !!record.regionColors?.[activeRegion.id]
	const quickVisitSaved =
		!!selected && record.visitedDistrictIds.includes(selected.id)
	return (
		<main
			className='travel-mode'
			data-view={travelView}
			aria-label='나의 여행 지도'
		>
			<header className='travel-header'>
				<div>
					<div className='travel-account-row'>
						<span className='travel-brand'>바로여기</span>
					</div>
					<h1 className='sr-only'>
						나의 여행 {travelView === 'map' ? '지도' : '타임라인'}
					</h1>
					<div
						className='travel-view-switch'
						role='group'
						aria-label='여행 보기 방식'
					>
						<button
							id='travel-view-map'
							aria-pressed={travelView === 'map'}
							onClick={() => setTravelView('map')}
						>
							여행 지도
						</button>
						<button
							id='travel-view-timeline'
							aria-pressed={travelView === 'timeline'}
							onClick={() => setTravelView('timeline')}
						>
							타임라인
						</button>
					</div>
					<TravelAccount
						cloud={cloud}
						store={store}
						guest={{ items: guestPlaces.items, record: guestRecord }}
						guestReadOnly={
							guestPlaces.readOnly ||
							guestReadOnly ||
							!guestPlaces.ready ||
							!guestReady
						}
					/>
				</div>
				<button
					ref={backButton}
					className='travel-exit'
					aria-label='주변 매장으로 돌아가기'
					title='주변 매장으로 돌아가기'
					onClick={onClose}
				>
					<Icon name='chevron' />
					<span>주변 매장</span>
				</button>
			</header>
			<section
				className='travel-map-panel'
				aria-label='대한민국 여행 지도'
				inert={travelView !== 'map'}
				aria-hidden={travelView !== 'map'}
			>
				<div
					ref={container}
					id='travel-map'
					tabIndex={0}
					aria-label='지역을 선택하는 여행 지도'
					aria-busy={loading || viewportKey !== key}
					onKeyDown={event => {
						if (event.key === 'Escape') {
							event.preventDefault()
							clearSelection()
							container.current?.focus({ preventScroll: true })
						}
					}}
				/>
				<TravelRegionNavigation
					index={index}
					province={parent}
					district={selected}
					backLabel={
						path.length > 0 || focusedPlace || filterViewBounds
							? !focusedPlace && selected && parent
								? `${parent.name} 지도로 돌아가기`
								: '대한민국 전체 지도로 돌아가기'
							: undefined
					}
					onBack={goUp}
					onSelect={selectNavigationRegion}
					focusedPlaceName={visibleFocusedPlace?.name}
					onRefit={refit}
				/>
				<div
					className='travel-map-controls'
					role='group'
					aria-label='여행 지도 도구'
				>
					<div className='map-tool-group' role='group' aria-label='여행 기록'>
						<button
							className='travel-mode-button'
							aria-pressed='true'
							onClick={onClose}
						>
							<Icon name='route' />
							여행
						</button>
						<button
							type='button'
							className='travel-mode-button travel-visit-button'
							aria-pressed={quickVisitSaved}
							style={
								{
									'--travel-visit-color': baseColor.fill,
									'--travel-visit-soft': baseColor.soft,
								} as CSSProperties
							}
							aria-label={
								selected
									? quickVisitSaved
										? `${selected.name} 방문 표시 해제`
										: `${selected.name} 기본 색상으로 방문 기록`
									: '시·군·구를 선택한 뒤 방문 기록'
							}
							title={
								selected
									? quickVisitSaved
										? `${selected.name} 방문 표시 해제${selectedHasPlace ? ' · 저장한 장소의 자동 색칠은 유지돼요' : ''}`
										: `${selected.name} 방문 표시 · ${baseColor.name}`
									: '먼저 시·군·구를 선택해주세요'
							}
							disabled={
								!selected || !ready || readOnly || loading || !!current?.error
							}
							onClick={quickVisit}
						>
							<span className='travel-visit-icon' aria-hidden='true'>
								{quickVisitSaved ? '✓' : '+'}
							</span>
							<span aria-live='polite'>
								{quickVisitSaved ? '방문함' : '방문'}
							</span>
						</button>
						<button
							className='travel-mode-button travel-places-toggle'
							aria-label='여행 장소 기록 열기'
							disabled={!places.ready}
							onClick={() => setPlaceDialog({ id: null })}
						>
							<Icon name='pin' />
							장소
						</button>
					</div>
					<div
						className='map-tool-group'
						role='group'
						aria-label='지도 표시와 범위'
					>
						<button
							type='button'
							className='travel-mode-button'
							aria-label='여행 장소 마커 표시'
							aria-pressed={markersVisible}
							aria-controls='travel-map'
							title={markersVisible ? '마커 숨기기' : '마커 보이기'}
							onClick={togglePlaceMarkers}
						>
							<Icon name={markersVisible ? 'eye' : 'eye-off'} />
							마커
						</button>
						<button
							type='button'
							className='travel-mode-button'
							aria-label={`${regionTitle}${activeRegion ? '' : ' 전체'} 지도로 다시 맞추기`}
							aria-controls='travel-map'
							title={`${regionTitle}에 맞추기`}
							disabled={!map}
							onClick={refitRegion}
						>
							<Icon name='locate' />
							맞춤
						</button>
					</div>
					<div
						className='map-tool-group map-tool-zoom'
						role='group'
						aria-label='여행 지도 확대 축소'
					>
						<button
							className='map-control'
							aria-label='여행 지도 확대'
							disabled={!map || !zoomActions.canZoomIn}
							onClick={() => map?.zoom(1)}
						>
							<Icon name='plus' />
						</button>
						<button
							className='map-control minus'
							aria-label='여행 지도 축소'
							disabled={!map || !zoomActions.canZoomOut}
							onClick={() => map?.zoom(-1)}
						>
							−
						</button>
					</div>
				</div>
				{hasPlaceFilters && (
					<div
						className='travel-place-filter-bar'
						aria-label='지도에 적용된 장소 검색·필터'
						style={places.warning ? { bottom: 170 } : undefined}
					>
						<Icon name='search' />
						<span title={placeFilterLabel}>{placeFilterLabel}</span>
						<strong>{filteredPlaces.length}곳</strong>
						<button
							type='button'
							aria-label='장소 검색·필터 초기화'
							onClick={() => changePlaceFilters(EMPTY_TRAVEL_PLACE_FILTERS)}
						>
							해제
						</button>
					</div>
				)}
				{places.warning && (
					<p className='travel-place-storage-warning' role='status'>
						{places.warning}
					</p>
				)}
				{mapError && (
					<div className='travel-map-error' role='alert'>
						<p>{mapError}</p>
						<button
							className='retry-button'
							onClick={() => setMapAttempt(v => v + 1)}
						>
							지도 다시 불러오기
						</button>
					</div>
				)}
			</section>
			<section
				ref={drawer}
				className='travel-card'
				inert={travelView !== 'map'}
				aria-hidden={travelView !== 'map'}
				style={
					{
						'--travel-visit-color': activeColor.fill,
						'--travel-visit-soft': activeColor.soft,
					} as CSSProperties
				}
				data-open={drawerOpen}
				aria-label='여행 지역과 방문 기록'
				onKeyDown={event => {
					if (mobile && drawerOpen && event.key === 'Escape') {
						event.preventDefault()
						setDrawerOpen(false)
						drawerToggle.current?.focus({ preventScroll: true })
					}
				}}
			>
				<button
					ref={drawerToggle}
					type='button'
					className='travel-drawer-toggle'
					aria-label={`${regionTitle} 방문 기록 ${drawerOpen ? '접기' : '펼치기'}`}
					aria-expanded={drawerOpen}
					aria-controls='travel-drawer-content'
					onClick={event => {
						const dragged = suppressDrawerClick.current
						suppressDrawerClick.current = false
						if (dragged && event.detail > 0) return
						setDrawerOpen(value => !value)
					}}
					onPointerDown={startDrawerDrag}
					onPointerMove={moveDrawerDrag}
					onPointerUp={event => finishDrawerDrag(event)}
					onPointerCancel={event => finishDrawerDrag(event, true)}
					onLostPointerCapture={event => finishDrawerDrag(event, true)}
					onKeyDown={event => {
						if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
							event.preventDefault()
							setDrawerOpen(event.key === 'ArrowUp')
						}
					}}
				>
					<span className='travel-drawer-handle' aria-hidden='true' />
					<span className='travel-drawer-summary'>
						<span>
							<strong>{regionTitle}</strong>
							<span>
								{current?.error || storageWarning || (!parent && overviewError)
									? '안내를 확인해주세요'
									: progressText}
							</span>
						</span>
						<Icon name='chevron' />
					</span>
				</button>
				<div
					id='travel-drawer-content'
					className='travel-drawer-content'
					inert={mobile && !drawerOpen}
					aria-hidden={mobile && !drawerOpen}
				>
					<nav className='travel-breadcrumb' aria-label='여행 지역 단계'>
						<button onClick={() => navigate([])}>대한민국</button>
						{path.map((id, i) => (
							<span key={id}>
								<Icon name='chevron' className='small' />
								<button onClick={() => navigate(path.slice(0, i + 1))}>
									{index.byId.get(id)!.name}
								</button>
							</span>
						))}
					</nav>
					<div className='travel-progress'>
						<div>
							<h2>{regionTitle}</h2>
							<p aria-live='polite'>
								{selected
									? `${statusLabel(selected)} · ${path.map(id => index.byId.get(id)!.name).join(' ')}`
									: `방문 ${visited.toLocaleString()} / ${total.toLocaleString()}개 시·군·구`}
							</p>
						</div>
					</div>
					{selected ? (
						<label className='travel-visited'>
							<span>
								{selectedHasPlace
									? '마커를 지워도 방문 표시 유지'
									: '이 지역에 방문했어요'}
							</span>
							<input
								type='checkbox'
								checked={record.visitedDistrictIds.includes(selected.id)}
								disabled={!ready || readOnly || loading || !!current?.error}
								onChange={toggle}
							/>
							<span className='travel-check' aria-hidden='true'>
								✓
							</span>
						</label>
					) : (
						<p className='travel-instruction'>
							지도에서 원하는 시·군·구를 눌러 바로 선택해 보세요.
						</p>
					)}
					{selectedHasPlace && (
						<p className='travel-instruction' role='status'>
							저장한 여행 장소가 있어 자동으로 색칠돼요.
						</p>
					)}
					{activeRegion && (
						<div
							className='travel-color-picker'
							role='group'
							aria-label={`${regionTitle} 지도 색상`}
						>
							<div className='travel-color-heading'>
								<span>
									지도 색상 <strong>{activeColor.name}</strong>
								</span>
							</div>
							<div className='travel-color-options'>
								<button
									type='button'
									aria-label={selected ? '시·도 색상 따르기' : '기본 색상 사용'}
									aria-pressed={!hasCustomColor}
									disabled={!ready || readOnly || loading || !!current?.error}
									onClick={() => changeColor(null)}
								>
									<span
										className='travel-color-swatch'
										style={{ background: baseColor.fill }}
										aria-hidden='true'
									>
										{!hasCustomColor ? '✓' : ''}
									</span>
									<span>{selected ? '시·도 색상' : '기본 색상'}</span>
								</button>
								<button
									type='button'
									aria-label='빨강으로 강조'
									aria-pressed={hasCustomColor}
									disabled={!ready || readOnly || loading || !!current?.error}
									onClick={() => changeColor('red')}
								>
									<span
										className='travel-color-swatch'
										style={{ background: TRAVEL_CUSTOM_COLOR.fill }}
										aria-hidden='true'
									>
										{hasCustomColor ? '✓' : ''}
									</span>
									<span>빨강 강조</span>
								</button>
							</div>
							<p>
								{selected
									? '소속 시·도 색상을 따르거나, 이 지역만 빨강으로 강조해요.'
									: '시·도마다 정해진 파스텔 기본색을 사용해요. 빨강 강조는 소속 시·군·구에도 적용돼요.'}
							</p>
						</div>
					)}
					<div className='travel-region-picker'>
						<label htmlFor='travel-region'>지역 선택</label>
						<select
							id='travel-region'
							disabled={loading || !!current?.error}
							{...form.register('region', {
								onChange: event => choose(event.target.value),
							})}
						>
							<option value=''>{nextLabel} 선택</option>
							{regions.map(n => (
								<option key={n.id} value={n.id}>
									{n.name} · {statusLabel(n)}
								</option>
							))}
						</select>
					</div>
					{(loading || current?.error) && (
						<div className='travel-data-status' role='status'>
							{current?.error ||
								(viewportKey !== key
									? `${parent?.name || '대한민국'} 지도로 이동하고 있어요…`
									: '지역 경계를 불러오고 있어요…')}
							{current?.error && (
								<button
									className='text-button'
									onClick={() => {
										setData(null)
										setAttempt(v => v + 1)
									}}
								>
									다시 시도
								</button>
							)}
						</div>
					)}
					{!parent && (overviewLoading || overviewError) && (
						<div className='travel-data-status' role='status'>
							{overviewError || '전국 시·군·구 경계를 불러오고 있어요…'}
							{overviewError && (
								<button
									type='button'
									className='text-button'
									onClick={() => setOverviewAttempt(value => value + 1)}
								>
									전국 시·군·구 경계 다시 불러오기
								</button>
							)}
						</div>
					)}
					<div className='travel-legend' aria-label='방문 상태 범례'>
						<span>
							<i data-state='none' />
							미방문
						</span>
						<span>
							<i data-state='partial' />
							일부 방문
						</span>
						<span>
							<i data-state='all' />
							전체 방문
						</span>
					</div>
					{storageWarning && (
						<p className='travel-warning' role='status'>
							{storageWarning}
						</p>
					)}
					{unknown > 0 && (
						<p className='travel-warning'>
							현재 경계에서 찾지 못한 {unknown}개 기록은 원본으로 보관하고
							있어요.
						</p>
					)}
					<p className='travel-source'>
						SGIS {index.source.date} 기준 ·{' '}
						{auth.user ? '계정 여행 기록' : '이 브라우저에 저장'}
						<br />
						<a
							href='/travel/SOURCE.md'
							target='_blank'
							rel='noopener noreferrer'
						>
							경계 데이터 출처
						</a>
					</p>
				</div>
			</section>
			{travelView === 'timeline' && (
				<TravelTimeline
					items={places.items}
					filteredItems={matchedPlaces}
					index={index}
					filters={placeFilters}
					regionsLoading={overviewLoading}
					regionsError={!!overviewError}
					readOnly={places.readOnly}
					mobile={mobile}
					onFiltersChange={changePlaceFilters}
					onShowResults={items => {
						setTimelineOnly(true)
						showPlacesOnMap(items)
					}}
					onOpenPlace={focusPlace}
					onEditVisit={(id, visitId) => setPlaceDialog({ id, visitId })}
					onOpenPlaces={() => setPlaceDialog({ id: null })}
				/>
			)}
			{travelView === 'map' &&
				markersVisible &&
				summaryPlace &&
				summaryHost &&
				!placeDialog &&
				createPortal(
					<TravelPlaceSummary
						place={summaryPlace}
						visit={summaryPlace.visits?.find(v => v.id === summaryVisitId)}
						onClear={clearPlaceSummary}
						onDetails={() => setPlaceDialog({ id: summaryPlace.id })}
					/>,
					summaryHost,
				)}
			{placeDialog && (
				<TravelPlacesDialog
					key={`${placeDialog.id || 'list'}-${placeDialog.visitId || ''}`}
					items={places.items}
					filteredItems={filteredPlaces}
					index={index}
					filters={placeFilters}
					regionsLoading={overviewLoading}
					regionsError={!!overviewError}
					onFiltersChange={changePlaceFilters}
					onShowResults={showFilteredPlaces}
					initialId={placeDialog.id}
					initialVisitId={placeDialog.visitId}
					readOnly={places.readOnly}
					accountStorage={!!auth.user}
					onRetrySync={store ? () => void store.refresh() : undefined}
					warning={places.warning}
					timelineDefault={places.timelineDefault}
					onTimelineDefaultChange={places.setTimelineDefault}
					findLocations={findLocations}
					onSaveVisit={places.saveVisit}
					onRemoveVisit={places.removeVisit}
					onClose={closePlaces}
					onSave={async (place, initialVisit) => {
						const error = await places.save(place, initialVisit)
						if (!error) {
							setPlaceFilters(EMPTY_TRAVEL_PLACE_FILTERS)
							setTimelineOnly(false)
							closePlaces()
							focusPlace(place.id)
						}
						return error
					}}
					onRemove={async id => {
						const error = await places.remove(id)
						if (!error) {
							if (focusedPlaceId === id) setFocusedPlaceId(null)
							if (summaryPlaceId === id) setSummaryPlaceId(null)
						}
						return error
					}}
					onShowMap={id => {
						changePlaceFilters(EMPTY_TRAVEL_PLACE_FILTERS)
						closePlaces()
						focusPlace(id)
					}}
				/>
			)}
		</main>
	)
}
