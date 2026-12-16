'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import Icon from '@components/Icon'
import Modal from '@components/Modal'
import { brandsInCategory, distanceMeters } from './model/search'
import {
	createSearchFavorite,
	isPlaceFavorite,
	placeFavoriteId,
} from './model/favorites'
import type {
	Brand,
	Category,
	Coordinate,
	Favorite,
	MapController,
	Place,
	PlaceFavorite,
} from './model/types'
import { useSavedLocations } from './hooks/useSavedLocations'
import { useAccountNearby } from './hooks/useAccountNearby'
import { useNearbyPersonalization } from './hooks/useNearbyPersonalization'
import NearbyAccount from '../account/NearbyAccount'
import { useSearchPreferences } from './hooks/useSearchPreferences'
import { useSearchShortcuts } from './hooks/useSearchShortcuts'
import { useBrandGroups } from './hooks/useBrandGroups'
import { resolveBrandGroup, type BrandGroup } from './model/brandGroups'
import {
	matchesSearchShortcut,
	resolveSearchShortcut,
	shortcutSummary,
	type SearchShortcut,
} from './model/searchShortcuts'
import { useBrandCatalog } from './hooks/useBrandCatalog'
import { useNearbyPlaces } from './hooks/useNearbyPlaces'
import BrandDialog from './components/BrandDialog'
import BrandMark from './components/BrandMark'
import MapCanvas from './components/MapCanvas'
import PlacesPanel, { type SheetState } from './components/PlacesPanel'
import PlaceDetailsDialog from './components/PlaceDetailsDialog'
import LocationDialog from './components/LocationDialog'
import SearchShortcutsDialog from './components/SearchShortcutsDialog'
import BrandGroupsDialog from './components/BrandGroupsDialog'
import SavedPlacesDialog from './components/SavedPlacesDialog'
import TravelMode from './components/TravelMode'

const favoriteSections = [
	{ id: 'searches', label: '브랜드·검색' },
	{ id: 'places', label: '개별 매장' },
	{ id: 'shortcuts', label: '검색 조합' },
	{ id: 'groups', label: '브랜드 묶음' },
] as const

export default function NearbyApp() {
	const catalog = useBrandCatalog()
	const groups = useBrandGroups()
	const account = useAccountNearby()
	const guestLocations = useSavedLocations()
	const preferences = useSearchPreferences(catalog, groups, {
		items: account.auth.user
			? account.state.profile.locations
			: guestLocations.locations,
		ready:
			account.auth.ready &&
			(account.auth.user ? account.state.initialized : guestLocations.ready),
		scope: account.auth.user?.id || 'guest',
		authoritative: account.auth.user
			? account.state.connected
			: !guestLocations.readOnly,
	})
	if (!catalog.ready || !preferences.ready)
		return (
			<main className='empty-state' role='status'>
				마지막 검색 설정을 불러오고 있어요…
			</main>
		)
	return (
		<NearbyContent
			key={account.auth.user?.id || 'guest'}
			account={account}
			guestLocations={guestLocations}
			catalog={catalog}
			preferences={preferences}
			groups={groups}
		/>
	)
}

function NearbyContent({
	account,
	guestLocations,
	catalog,
	preferences,
	groups,
}: {
	account: ReturnType<typeof useAccountNearby>
	guestLocations: ReturnType<typeof useSavedLocations>
	catalog: ReturnType<typeof useBrandCatalog>
	preferences: ReturnType<typeof useSearchPreferences>
	groups: ReturnType<typeof useBrandGroups>
}) {
	const brands = catalog.catalog.brands
	const scope = account.auth.user?.id || 'guest'
	const locationsAuthoritative = account.auth.user
		? account.state.connected
		: !guestLocations.readOnly
	const { brand, group, categoryId, origin, radius } = preferences.state
	const { setBrand, setGroup, setCategoryId, setOrigin, setRadius } =
		preferences
	const categoryNav = useRef<HTMLElement>(null)
	const category = catalog.catalog.categories.find(c => c.id === categoryId)
	const searchBrands = useMemo(
		() =>
			group
				? group.brands
				: category
					? brandsInCategory(category.id, brands)
					: [brand],
		[group, category, brands, brand],
	)
	const displayBrand = useMemo<Brand>(
		() =>
			group || category
				? {
						id: group ? `group-${group.id}` : `category-${category!.id}`,
						name: (group || category)!.name,
						query: (group || category)!.name,
						mark: (group || category)!.name.slice(0, 2),
						color: '#EF512E',
						bg: '#FFF1EB',
					}
				: brand,
		[group, category, brand],
	)
	const [focusedPlace, setFocusedPlace] = useState<PlaceFavorite | null>(null)
	const [travel, setTravel] = useState(false)
	useEffect(() => {
		if (!account.auth.ready) return
		if (new URLSearchParams(window.location.search).get('mode') === 'travel')
			setTravel(true)
	}, [account.auth.ready])
	const [favoriteSection, setFavoriteSection] = useState<
		'searches' | 'places' | 'shortcuts' | 'groups'
	>(group ? 'groups' : 'searches')
	const [selected, setSelected] = useState<string | null>(null)
	const [details, setDetails] = useState<Place | null>(null)
	const [desktop, setDesktop] = useState(false)
	const selectionFrame = useRef<number | undefined>(undefined)
	const [map, setMap] = useState<MapController | null>(null)
	const [mapError, setMapError] = useState('')
	const [moved, setMoved] = useState(false)
	const [sheet, setSheet] = useState<SheetState>('collapsed')
	const [desktopListExpanded, setDesktopListExpanded] = useState(false)
	const app = useRef<HTMLElement>(null)
	const [locating, setLocating] = useState(false)
	const locationRequest = useRef(0)
	const [modal, setModal] = useState<
		| 'brands'
		| 'edit'
		| 'region'
		| 'info'
		| 'shortcuts'
		| 'groups'
		| 'places'
		| null
	>(null)
	const [placeNotesId, setPlaceNotesId] = useState<string | null>(null)
	const [creatingShortcut, setCreatingShortcut] = useState(false)
	const [creatingGroup, setCreatingGroup] = useState(false)
	const [live, setLive] = useState(false)
	const [toast, setToast] = useState('')
	const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
		undefined,
	)
	const mounted = useRef(true)
	const notify = useCallback((message: string) => {
		clearTimeout(toastTimer.current)
		setToast(message)
		toastTimer.current = setTimeout(() => setToast(''), 2600)
	}, [])
	const personal = useNearbyPersonalization(
		account,
		guestLocations,
		brands,
		catalog.legacyBrands,
		notify,
	)
	const savedLocations = {
		locations: personal.locations,
		storageAvailable: account.auth.user
			? account.state.connected
			: guestLocations.storageAvailable,
		save: personal.saveLocation,
		remove: personal.removeLocation,
	}
	const shortcuts = useSearchShortcuts(notify)
	const summary = (item: SearchShortcut) =>
		shortcutSummary(
			item,
			catalog.catalog,
			savedLocations.locations,
			groups.items,
			scope,
			locationsAuthoritative,
		)
	const currentShortcut: SearchShortcut = {
		id: 'current',
		name: `${origin.name} ${displayBrand.name}`.slice(0, 20),
		preferences: preferences.state,
		...(category ? { categoryName: category.name } : {}),
	}
	const {
		favorites,
		toggle,
		togglePlace,
		move,
		saveQuery,
		savePlaceNotes,
		storageAvailable,
		migrationPending,
	} = personal
	const { register, handleSubmit, reset, setFocus } = useForm<{
		query: string
	}>({ defaultValues: { query: '' } })
	const preview = !process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY && !live
	const nearby = useNearbyPlaces(
		map,
		searchBrands,
		origin.center,
		radius,
		preview,
		!focusedPlace && !travel,
	)
	const fixedPlaces = useMemo(
		() =>
			focusedPlace
				? [
						{
							...focusedPlace.place,
							distance: distanceMeters(origin.center, focusedPlace.place),
						},
					]
				: [],
		[focusedPlace, origin.center],
	)
	const result = focusedPlace
		? { status: 'ready' as const, places: fixedPlaces, retry: nearby.retry }
		: nearby
	const savedPlaceIds = new Set(
		favorites.filter(isPlaceFavorite).map(item => item.id),
	)
	const savedPlaces = favorites.filter(isPlaceFavorite)
	const detailFavorite = details
		? savedPlaces.find(item => item.id === placeFavoriteId(details))
		: undefined
	const visibleFavorites = favorites.filter(item =>
		favoriteSection === 'shortcuts' || favoriteSection === 'groups'
			? false
			: favoriteSection === 'places'
				? isPlaceFavorite(item)
				: !isPlaceFavorite(item),
	)
	const selectedId = result.places.some(p => p.id === selected)
		? selected
		: null

	useEffect(() => {
		const nav = categoryNav.current
		const active = nav?.querySelector<HTMLElement>('[aria-pressed="true"]')
		if (!nav || !active) return
		const bounds = nav.getBoundingClientRect()
		const button = active.getBoundingClientRect()
		if (button.left < bounds.left || button.right > bounds.right)
			nav.scrollLeft += button.left - bounds.left - 4
	}, [categoryId])

	useEffect(() => {
		const media = window.matchMedia('(min-width: 701px)')
		const update = () => setDesktop(media.matches)
		update()
		media.addEventListener('change', update)
		return () => media.removeEventListener('change', update)
	}, [])
	useEffect(() => {
		if (focusedPlace) setDetails(fixedPlaces[0] || null)
	}, [focusedPlace, fixedPlaces])

	useEffect(() => {
		mounted.current = true
		setLive(new URLSearchParams(window.location.search).get('live') === '1')
		return () => {
			mounted.current = false
			clearTimeout(toastTimer.current)
			cancelSelectionPan()
		}
	}, [])

	useEffect(() => {
		const element = app.current!
		const header = element.querySelector<HTMLElement>('.app-header')!
		const search = element.querySelector<HTMLElement>('.search-panel')!
		const mapPanel = element.querySelector<HTMLElement>('.map-panel')!
		const resize = () => {
			// In landscape the map can start beside the search tools instead of below.
			const reserve =
				parseFloat(
					getComputedStyle(element).getPropertyValue('--map-reserve'),
				) || 112
			const available = element.clientHeight - mapPanel.offsetTop - reserve
			// Keep the controls and a first result visible on short screens.
			const preferred = Math.max(200, element.clientHeight * 0.42)
			element.style.setProperty(
				'--sheet-peek-height',
				`${Math.max(90, Math.min(available, preferred))}px`,
			)
			element.style.setProperty(
				'--sheet-max-height',
				`${element.clientHeight * 0.88}px`,
			)
		}
		const observer = new ResizeObserver(resize)
		;[element, header, search].forEach(target => observer.observe(target))
		resize()
		return () => observer.disconnect()
	}, [])

	useEffect(() => {
		const media = window.matchMedia('(max-width: 700px)')
		const background = [
			...app.current!.querySelectorAll<HTMLElement>(
				'.app-header, .search-panel, .map-panel',
			),
		]
		const update = () =>
			background.forEach(element => {
				element.inert = media.matches && sheet === 'expanded'
			})
		update()
		media.addEventListener('change', update)
		return () => {
			media.removeEventListener('change', update)
			background.forEach(element => {
				element.inert = false
			})
		}
	}, [sheet])

	function choose(next: Brand) {
		setGroup(undefined)
		setCategoryId(null)
		setDetails(null)
		setFavoriteSection('searches')
		setFocusedPlace(null)
		setBrand(next)
		clearSelection()
		setModal(null)
		setSheet('collapsed')
		reset()
	}
	function chooseCategory(next: Category) {
		setGroup(undefined)
		setDetails(null)
		setFocusedPlace(null)
		setCategoryId(next.id)
		clearSelection()
		setModal(null)
		setSheet('collapsed')
		reset()
	}
	function openShortcuts(create = false) {
		setCreatingShortcut(create)
		setModal('shortcuts')
	}
	function openSavedPlaces(id: string | null = null) {
		setPlaceNotesId(id)
		setDetails(null)
		setModal('places')
	}
	function openGroups(create = false) {
		setCreatingGroup(create)
		setModal('groups')
	}
	function chooseGroup(item: BrandGroup) {
		const resolved = resolveBrandGroup(item, brands)
		const next = { ...preferences.state, categoryId: null, group: resolved }
		const same = !focusedPlace && matchesSearchShortcut(next, preferences.state)
		preferences.apply(next)
		setDetails(null)
		setFocusedPlace(null)
		clearSelection()
		setModal(null)
		setSheet('collapsed')
		setDesktopListExpanded(false)
		setFavoriteSection('groups')
		reset()
		if (same) nearby.retry()
		notify(
			`${resolved.name}의 ${resolved.brands.length}개 브랜드를 함께 찾고 있어요`,
		)
	}
	function chooseShortcut(item: SearchShortcut) {
		const resolved = resolveSearchShortcut(
			item,
			catalog.catalog,
			savedLocations.locations,
			groups.items,
			scope,
			locationsAuthoritative,
		)
		if ('error' in resolved) {
			notify(
				catalog.settled
					? resolved.error
					: '브랜드 목록을 불러오는 중이에요. 잠시 후 다시 눌러주세요.',
			)
			return
		}
		const same =
			!focusedPlace &&
			matchesSearchShortcut(resolved.preferences, preferences.state)
		locationRequest.current += 1
		setLocating(false)
		preferences.apply(resolved.preferences)
		setDetails(null)
		setFocusedPlace(null)
		clearSelection()
		setMoved(false)
		setModal(null)
		setSheet('collapsed')
		setFavoriteSection('shortcuts')
		setDesktopListExpanded(false)
		reset()
		if (same) nearby.retry()
		notify(`${item.name} 검색 조합으로 찾고 있어요`)
	}
	function chooseFavorite(favorite: Favorite) {
		if (!isPlaceFavorite(favorite)) {
			choose(favorite)
			return
		}
		cancelSelectionPan()
		const provider =
			map?.provider ||
			(process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY ? 'kakao' : 'osm')
		if (preview || provider !== favorite.place.source) {
			notify('저장한 매장과 같은 지도 제공자를 연결한 후 열 수 있어요.')
			return
		}
		setFocusedPlace({ ...favorite })
		setGroup(undefined)
		setCategoryId(null)
		setFavoriteSection('places')
		setBrand(favorite.brand)
		setSelected(favorite.place.id)
		setModal(null)
		setSheet('peek')
		reset()
	}
	function updateOrigin(
		center: Coordinate,
		name: string,
		gps = false,
		savedLocationId?: string,
	) {
		locationRequest.current += 1
		setLocating(false)
		setDetails(null)
		setFocusedPlace(null)
		setOrigin({
			center,
			name,
			gps,
			savedLocationId,
			...(savedLocationId ? { savedLocationScope: scope } : {}),
		})
		clearSelection()
		setMoved(false)
	}
	function cancelSelectionPan() {
		if (selectionFrame.current !== undefined)
			cancelAnimationFrame(selectionFrame.current)
		selectionFrame.current = undefined
	}
	function clearSelection() {
		cancelSelectionPan()
		setSelected(null)
	}
	function select(id: string) {
		cancelSelectionPan()
		setSelected(id)
		if (desktop) {
			map?.select(id, true)
			return
		}
		setSheet('collapsed')
		// Let the sheet layout and map resize observer settle before fitting the card.
		selectionFrame.current = requestAnimationFrame(() => {
			selectionFrame.current = requestAnimationFrame(() => {
				selectionFrame.current = undefined
				map?.select(id, true)
				app.current
					?.querySelector<HTMLButtonElement>('.map-summary-details')
					?.focus({ preventScroll: true })
			})
		})
	}
	async function toggleSavedPlace(place: Place) {
		const adding = !savedPlaceIds.has(placeFavoriteId(place))
		const error = await togglePlace(place, place.brand || brand)
		if (adding && !error) setFavoriteSection('places')
	}
	function locate() {
		if (!navigator.geolocation) {
			notify('위치를 사용할 수 없어요. 지역을 직접 선택해주세요.')
			setModal('region')
			return
		}
		setLocating(true)
		const request = ++locationRequest.current
		notify('현재 위치를 확인하고 있어요')
		navigator.geolocation.getCurrentPosition(
			position => {
				if (!mounted.current || request !== locationRequest.current) return
				setLocating(false)
				setModal(null)
				updateOrigin(
					{ lat: position.coords.latitude, lng: position.coords.longitude },
					'내 위치',
					true,
				)
			},
			error => {
				if (!mounted.current || request !== locationRequest.current) return
				setLocating(false)
				setModal('region')
				notify(
					error.code === 1
						? '위치 권한이 꺼져 있어요. 지역을 직접 선택해주세요.'
						: '위치를 확인하지 못했어요. 지역을 직접 선택해주세요.',
				)
			},
			{ enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
		)
	}

	return (
		<>
			<main
				ref={app}
				className='app'
				style={travel ? { display: 'none' } : undefined}
				data-sheet={sheet}
				data-desktop-list={desktopListExpanded ? 'expanded' : 'default'}
			>
				<aside className='sidebar' aria-label='주변 매장 찾기'>
					<header className='app-header'>
						<Link href='/' className='wordmark' aria-label='바로여기 홈'>
							<span className='logo-pin'>
								<Image src='/icon.svg' width={28} height={28} alt='' />
							</span>
							바로여기<span className='wordmark-dot'>.</span>
						</Link>
						<button
							className='header-location location-button'
							onClick={() => setModal('region')}
						>
							<Icon name='pin' />
							<span>{origin.name} 주변</span>
							<Icon name='chevron' className='small down' />
						</button>
						<button
							className='icon-button'
							aria-label='서비스 이용 안내'
							onClick={() => setModal('info')}
						>
							<Icon name='info' />
						</button>
						<NearbyAccount
							account={account}
							guest={personal.guest}
							guestReady={personal.guestReady}
						/>
					</header>
					<section className='search-panel'>
						{account.auth.user &&
							(account.state.error ||
								account.state.loading ||
								account.state.busy) && (
								<p className='nearby-sync-status' role='status'>
									{account.state.error ||
										(account.state.busy
											? '계정에 저장하고 있어요…'
											: '즐겨찾기·저장 위치를 동기화하고 있어요…')}
								</p>
							)}
						<div className='location-line'>
							<button
								className='location-button'
								onClick={() => setModal('region')}
							>
								<Icon name='pin' />
								<span>{origin.name} 주변</span>
								<Icon name='chevron' className='small down' />
							</button>
							<span className='location-caption'>
								{origin.gps ? '내 위치 기준' : '검색 기준 위치'}
							</span>
						</div>
						<form
							className='search-box'
							role='search'
							onSubmit={handleSubmit(({ query }) => {
								const text = query.trim()
								if (!text) {
									setFocus('query')
									return
								}
								const search = createSearchFavorite(text, brands)
								if (search) choose(search)
								else notify('1~60글자의 가게 이름이나 검색어를 입력해 주세요.')
							})}
						>
							<Icon name='search' />
							<input
								type='search'
								placeholder='어디를 찾고 있나요?'
								aria-label='주변에서 찾을 브랜드나 장소'
								maxLength={60}
								autoComplete='off'
								enterKeyHint='search'
								{...register('query')}
							/>
							<button
								type='submit'
								className='search-submit'
								aria-label='장소 검색'
							>
								검색
							</button>
						</form>
						<nav
							ref={categoryNav}
							className='category-searches'
							aria-label='카테고리별 매장 검색'
						>
							{catalog.catalog.categories
								.filter(
									c => c.id !== 'all' && brands.some(b => b.category === c.id),
								)
								.map(c => (
									<button
										key={c.id}
										className='category-search-button'
										aria-label={`주변 ${c.name} 브랜드 함께 검색`}
										aria-pressed={!focusedPlace && categoryId === c.id}
										onClick={() => chooseCategory(c)}
									>
										{c.name}
									</button>
								))}
						</nav>
						<div
							className='favorites-disclosure'
							inert={desktop && desktopListExpanded}
							aria-hidden={desktop && desktopListExpanded}
						>
							<div className='favorites-disclosure-content'>
								<div className='favorites-heading'>
									<h1 className='favorites-title'>내가 자주 찾는 곳</h1>
									<div
										className='favorite-tabs'
										role='tablist'
										aria-label='즐겨찾기 종류'
										onKeyDown={event => {
											const index = favoriteSections.findIndex(
												section => section.id === favoriteSection,
											)
											const next =
												event.key === 'Home'
													? 'searches'
													: event.key === 'End'
														? 'groups'
														: event.key === 'ArrowRight' ||
															  event.key === 'ArrowLeft'
															? favoriteSections[
																	(index +
																		(event.key === 'ArrowRight'
																			? 1
																			: favoriteSections.length - 1)) %
																		favoriteSections.length
																].id
															: null
											if (!next) return
											event.preventDefault()
											setFavoriteSection(next)
											event.currentTarget
												.querySelector<HTMLButtonElement>(
													`#favorite-tab-${next}`,
												)
												?.focus()
										}}
									>
										{favoriteSections.map(section => (
											<button
												key={section.id}
												id={`favorite-tab-${section.id}`}
												role='tab'
												aria-selected={favoriteSection === section.id}
												aria-controls='favorite-panel'
												tabIndex={favoriteSection === section.id ? 0 : -1}
												onClick={() => setFavoriteSection(section.id)}
											>
												{section.label}
											</button>
										))}
									</div>
									<button
										className='text-button'
										onClick={() =>
											favoriteSection === 'groups'
												? openGroups()
												: favoriteSection === 'shortcuts'
													? openShortcuts()
													: favoriteSection === 'places'
														? openSavedPlaces()
														: setModal('edit')
										}
									>
										{favoriteSection === 'shortcuts' ||
										favoriteSection === 'groups' ||
										favoriteSection === 'places'
											? '관리'
											: '편집'}
									</button>
								</div>
								<div
									className='favorites-strip'
									id='favorite-panel'
									role='tabpanel'
									aria-labelledby={`favorite-tab-${favoriteSection}`}
									tabIndex={0}
								>
									{visibleFavorites.map(b => (
										<button
											key={b.id}
											className='favorite'
											aria-label={
												isPlaceFavorite(b)
													? `저장한 매장 ${b.name} 열기`
													: `주변 ${b.name} 검색`
											}
											title={
												isPlaceFavorite(b)
													? `${b.name} · 저장한 매장`
													: `${b.name} · 주변 검색`
											}
											aria-pressed={
												isPlaceFavorite(b)
													? focusedPlace?.id === b.id
													: !focusedPlace &&
														!group &&
														!categoryId &&
														brand.id === b.id
											}
											onClick={() => chooseFavorite(b)}
										>
											<span className='favorite-visual'>
												<BrandMark brand={isPlaceFavorite(b) ? b.brand : b} />
												{isPlaceFavorite(b) && (
													<span
														className='favorite-place-badge'
														aria-hidden='true'
													>
														<Icon name='pin' />
													</span>
												)}
											</span>
											<span className='favorite-name'>{b.name}</span>
										</button>
									))}
									{favoriteSection === 'shortcuts' && (
										<>
											{shortcuts.items.map(item => {
												const resolved = resolveSearchShortcut(
													item,
													catalog.catalog,
													savedLocations.locations,
													groups.items,
													scope,
													locationsAuthoritative,
												)
												return (
													<button
														key={item.id}
														className='shortcut-tile'
														aria-label={`${item.name} 검색 조합으로 검색`}
														aria-pressed={
															!focusedPlace &&
															'preferences' in resolved &&
															matchesSearchShortcut(
																resolved.preferences,
																preferences.state,
															)
														}
														onClick={() => chooseShortcut(item)}
													>
														<strong>{item.name}</strong>
														<span>{summary(item)}</span>
													</button>
												)
											})}
											<button
												className='shortcut-tile shortcut-add'
												disabled={
													!shortcuts.ready ||
													shortcuts.readOnly ||
													!!focusedPlace
												}
												onClick={() => openShortcuts(true)}
												aria-label='현재 검색 조건으로 조합 저장'
											>
												<strong>
													<Icon name='plus' className='small' />
													조합 저장
												</strong>
												<span>현재 위치·검색·반경</span>
											</button>
										</>
									)}
									{favoriteSection === 'groups' && (
										<>
											{groups.items.map(item => {
												const resolved = resolveBrandGroup(item, brands)
												return (
													<button
														key={item.id}
														className='favorite group-favorite'
														aria-label={`${item.name} 브랜드 묶음으로 검색`}
														title={`${resolved.name} · ${resolved.brands.map(brand => brand.name).join(' · ')}`}
														aria-pressed={
															!focusedPlace && group?.id === item.id
														}
														onClick={() => chooseGroup(item)}
													>
														<span className='group-mark' aria-hidden='true'>
															{resolved.brands.slice(0, 4).map(brand => (
																<BrandMark key={brand.id} brand={brand} />
															))}
														</span>
														<span className='favorite-name'>
															{resolved.name}
														</span>
													</button>
												)
											})}
											<button
												className='favorite add'
												aria-label='새 브랜드 묶음 만들기'
												disabled={!groups.ready || groups.readOnly}
												onClick={() => openGroups(true)}
											>
												<span className='brand-mark'>
													<Icon name='plus' />
												</span>
												<span className='favorite-name'>묶음 추가</span>
											</button>
										</>
									)}
									{favoriteSection === 'searches' && (
										<button
											className='favorite add'
											aria-label='즐겨찾는 검색어 추가'
											onClick={() => setModal('brands')}
										>
											<span className='brand-mark'>
												<Icon name='plus' />
											</span>
											<span className='favorite-name'>추가</span>
										</button>
									)}
									{favoriteSection === 'places' && !visibleFavorites.length && (
										<div className='favorites-empty'>
											<Icon name='pin' />
											<p>
												<strong>아직 저장한 매장이 없어요</strong>
												<span>검색 결과의 별표로 개별 매장을 저장하세요.</span>
											</p>
										</div>
									)}
								</div>
								<div className='discovery-line'>
									<span>다른 브랜드도 궁금하다면</span>
									<button
										className='browse-button'
										onClick={() => setModal('brands')}
									>
										브랜드 둘러보기
										<Icon name='chevron' className='small' />
									</button>
								</div>
							</div>
						</div>
					</section>
					{(shortcuts.readOnly || !shortcuts.storageAvailable) && (
						<p className='result-status' role='status'>
							{shortcuts.warning ||
								'검색 조합을 기기에 저장하지 못했어요. 이번 방문에서만 유지돼요.'}
						</p>
					)}
					{(groups.readOnly || !groups.storageAvailable) && (
						<p className='result-status' role='status'>
							{groups.warning ||
								'브랜드 묶음을 기기에 저장하지 못했어요. 이번 방문에서만 유지돼요.'}
						</p>
					)}
					{!preferences.storageAvailable && (
						<p className='result-status' role='status'>
							마지막 검색 설정을 기기에 저장하지 못했어요. 이번 방문에서만
							유지돼요.
						</p>
					)}
					{mapError && (
						<p className='result-status' role='alert'>
							{mapError}
						</p>
					)}
					{migrationPending && (
						<p className='result-status' role='status'>
							저장한 브랜드 정보를 불러오지 못했어요. 기존 즐겨찾기는 보관
							중이에요.{' '}
							<button className='text-button' onClick={catalog.retry}>
								다시 불러오기
							</button>
						</p>
					)}
					<PlacesPanel
						{...result}
						brand={displayBrand}
						categoryBrandCount={
							group || category ? searchBrands.length : undefined
						}
						preview={preview}
						locationName={origin.name}
						radius={radius}
						selectedId={selectedId}
						sheet={sheet}
						onSheetChange={setSheet}
						desktopListExpanded={desktopListExpanded}
						onDesktopListToggle={() => setDesktopListExpanded(value => !value)}
						isFavorite={favorites.some(item => item.id === brand.id)}
						onToggleFavorite={() => {
							toggle(brand)
							setFavoriteSection('searches')
						}}
						savedPlace={focusedPlace}
						savedPlaceIds={savedPlaceIds}
						onTogglePlace={toggleSavedPlace}
						onBackToSearch={() => choose(brand)}
						onRadius={value => {
							setRadius(value)
							clearSelection()
						}}
						onSelect={select}
						onRegion={() => setModal('region')}
						onRetry={result.retry}
					/>
					<footer className='sidebar-footer'>
						<span>익숙한 곳을, 더 가깝게.</span>
						<button className='text-button' onClick={() => setModal('info')}>
							지도 정보
						</button>
					</footer>
				</aside>
				<section className='map-panel' aria-label='주변 매장 지도'>
					<MapCanvas
						center={origin.center}
						focus={focusedPlace?.place}
						gps={origin.gps}
						savedLocations={savedLocations.locations}
						brand={displayBrand}
						places={result.places}
						selectedId={selectedId}
						summaryVisible={desktop || sheet === 'collapsed'}
						savedPlaceIds={savedPlaceIds}
						onTogglePlace={toggleSavedPlace}
						onSelect={select}
						onDetails={setDetails}
						onClear={clearSelection}
						onReady={setMap}
						onError={setMapError}
						onMove={() => {
							if (map)
								setMoved(distanceMeters(origin.center, map.getCenter()) > 80)
						}}
					/>
					<div className='map-topline'>
						<span className='map-tag'>
							<Icon name='pin' className='small' />
							{preview ? '예시 매장 미리보기' : '내 주변, 한 번에'}
						</span>
						<span className='map-help'>
							저장한 검색어를 누르면 주변 매장이 보여요
						</span>
					</div>
					<button
						className='research-button'
						hidden={!moved}
						onClick={() => {
							if (map) updateOrigin(map.getCenter(), '지도 중심')
						}}
					>
						<Icon name='refresh' />이 지역에서 다시 찾기
					</button>
					<div className='map-controls'>
						<button
							className='travel-mode-button travel-toggle'
							onClick={() => {
								locationRequest.current += 1
								setLocating(false)
								clearSelection()
								setDetails(null)
								setModal(null)
								setSheet('collapsed')
								setTravel(true)
							}}
						>
							<Icon name='route' />
							여행
						</button>
						<button
							className='map-control'
							aria-label='내 위치에서 검색'
							disabled={locating}
							onClick={locate}
						>
							<Icon name='locate' />
						</button>
						<div className='zoom-controls'>
							<button
								className='map-control'
								aria-label='지도 확대'
								onClick={() => map?.zoom(1)}
							>
								<Icon name='plus' />
							</button>
							<button
								className='map-control minus'
								aria-label='지도 축소'
								onClick={() => map?.zoom(-1)}
							>
								−
							</button>
						</div>
					</div>
					<div className='map-location-hint' hidden={origin.gps}>
						<Icon name='locate' className='small' />내 위치를 켜면 더 가까운
						곳을 찾을 수 있어요
					</div>
				</section>
			</main>
			{travel && (
				<TravelMode
					findLocations={map?.findLocations}
					onClose={() => {
						setTravel(false)
						requestAnimationFrame(() =>
							app.current
								?.querySelector<HTMLButtonElement>('.travel-toggle')
								?.focus({ preventScroll: true }),
						)
					}}
				/>
			)}
			{details && !travel && (
				<PlaceDetailsDialog
					place={details}
					brand={details.brand || brand}
					locationName={origin.name}
					favorite={detailFavorite}
					onEditNotes={
						detailFavorite
							? () => openSavedPlaces(detailFavorite.id)
							: undefined
					}
					saved={savedPlaceIds.has(placeFavoriteId(details))}
					onToggleSaved={() => toggleSavedPlace(details)}
					snapshot={!!focusedPlace}
					onClose={() => {
						setDetails(null)
						if (!desktop) select(details.id)
					}}
					onShowMap={() => {
						select(details.id)
						setSheet('collapsed')
						setDetails(null)
					}}
				/>
			)}
			{(modal === 'brands' || modal === 'edit') && (
				<BrandDialog
					brands={brands}
					categories={catalog.catalog.categories}
					catalogStale={catalog.stale}
					onRetryCatalog={catalog.retry}
					editing={modal === 'edit'}
					favorites={favorites}
					storageAvailable={storageAvailable}
					storageLabel={personal.storageLabel}
					readOnly={personal.readOnly}
					onToggle={toggle}
					onSaveQuery={saveQuery}
					onMove={move}
					onChoose={chooseFavorite}
					onChooseCategory={chooseCategory}
					onClose={() => setModal(null)}
				/>
			)}
			{modal === 'places' && (
				<SavedPlacesDialog
					items={savedPlaces}
					initialId={placeNotesId}
					storageAvailable={storageAvailable}
					storageLabel={personal.storageLabel}
					readOnly={personal.readOnly}
					onSave={savePlaceNotes}
					onChoose={chooseFavorite}
					onReorder={() => setModal('edit')}
					onClose={() => setModal(null)}
				/>
			)}
			{modal === 'region' && (
				<LocationDialog
					locations={savedLocations.locations}
					activeId={
						(origin.savedLocationScope || 'guest') === scope
							? origin.savedLocationId
							: undefined
					}
					storageAvailable={savedLocations.storageAvailable}
					storageLabel={
						personal.storageLabel ||
						(guestLocations.readOnly
							? '기기 위치 원본을 보존하기 위해 편집을 잠갔어요.'
							: undefined)
					}
					readOnly={
						account.auth.user ? account.readOnly : guestLocations.readOnly
					}
					current={{
						...origin.center,
						name: origin.name,
						address: origin.name,
					}}
					getMapCenter={map ? () => map.getCenter() : undefined}
					findLocations={map?.findLocations}
					locating={locating}
					onLocate={locate}
					onChoose={(point, savedId) => {
						updateOrigin(point, point.name, false, savedId)
						setModal(null)
					}}
					onSave={async (location, original) => {
						const result = await savedLocations.save(location, original)
						if ('error' in result) return result.error
						updateOrigin(
							result.location,
							result.location.name,
							false,
							result.location.id,
						)
						setModal(null)
						return null
					}}
					onRemove={async id => {
						const error = await savedLocations.remove(id)
						if (error) return error
						if (
							origin.savedLocationId === id &&
							(origin.savedLocationScope || 'guest') === scope
						)
							setOrigin(previous => ({
								...previous,
								name: '선택한 위치',
								savedLocationId: undefined,
							}))
						return null
					}}
					onClose={() => setModal(null)}
				/>
			)}
			{modal === 'groups' && (
				<BrandGroupsDialog
					items={groups.items}
					brands={brands}
					categories={catalog.catalog.categories}
					create={creatingGroup}
					storageAvailable={groups.storageAvailable}
					readOnly={groups.readOnly}
					warning={groups.warning}
					catalogStale={catalog.stale}
					onRetryCatalog={catalog.retry}
					onChoose={chooseGroup}
					onSave={async (item, original) => {
						const saved = await groups.save(item, original)
						if ('error' in saved) return saved.error
						chooseGroup(saved.group)
						if (!saved.persisted) notify(saved.message)
						return null
					}}
					onRemove={async id => {
						const result = await groups.remove(id)
						if ('error' in result) return result.error
						notify(
							result.persisted
								? '브랜드 묶음을 삭제했어요. 현재 검색과 저장한 검색 조합은 유지돼요.'
								: result.message,
						)
						return null
					}}
					onClose={() => setModal(null)}
				/>
			)}
			{modal === 'shortcuts' && (
				<SearchShortcutsDialog
					items={shortcuts.items}
					current={currentShortcut}
					create={creatingShortcut}
					canSaveCurrent={!focusedPlace && shortcuts.ready}
					storageAvailable={shortcuts.storageAvailable}
					readOnly={shortcuts.readOnly}
					warning={shortcuts.warning}
					summary={summary}
					onChoose={chooseShortcut}
					onSave={async (item, original) => {
						const error = await shortcuts.save(item, original)
						if (!error) {
							setFavoriteSection('shortcuts')
							setModal(null)
						}
						return error
					}}
					onRemove={shortcuts.remove}
					onClose={() => setModal(null)}
				/>
			)}
			{modal === 'info' && (
				<Modal
					title='바로여기 사용하기'
					kicker='익숙한 곳을, 더 가깝게.'
					onClose={() => setModal(null)}
				>
					<div className='info-content'>
						<div className='info-row'>
							<Icon name='star' />
							<div>
								<h3>자주 찾는 검색을 저장하고, 한 번에 검색</h3>
								<p>
									결과 제목 옆 별표는 주변 검색을, 각 매장 옆 별표는 그 매장만
									저장해요. 위치 표시가 있는 즐겨찾기는 저장한 지점을 열어요.
								</p>
							</div>
						</div>
						<div className='info-row'>
							<Icon name='locate' />
							<div>
								<h3>내 주변에서도, 새로운 동네에서도</h3>
								<p>
									위치 버튼을 누르거나 지도를 움직여 원하는 지역에서 찾아보세요.
									거리는 검색 중심에서의 직선거리예요.
								</p>
							</div>
						</div>
						<div className='info-row'>
							<Icon name='plus' />
							<div>
								<h3>홈 화면에서 바로 열기</h3>
								<p>
									iPhone은 Safari 공유 메뉴에서 ‘홈 화면에 추가’, Android는
									브라우저 메뉴에서 ‘홈 화면에 추가’를 선택하세요.
								</p>
							</div>
						</div>
						<div className='info-row'>
							<Icon name='info' />
							<div>
								<h3>지도와 매장 정보</h3>
								<p>
									{preview
										? '지금은 화면과 조작을 확인하는 버전이에요. 매장과 위치는 예시 데이터이며 실제 매장을 뜻하지 않아요. 길찾기는 실제 매장 검색을 연결한 후 사용할 수 있어요.'
										: map?.provider === 'kakao'
											? '카카오맵의 매장 정보를 사용해요. 방문 전 실제 영업 상태를 확인해주세요.'
											: '공개 지도에 등록된 매장만 표시돼요. 정보가 누락되거나 실제와 다를 수 있어요.'}
								</p>
								<p>
									즐겨찾기·브랜드 묶음·저장한 위치·검색 조합·마지막 검색 조건은
									이 브라우저에 저장해요. 검색에 필요한 검색어와 좌표는
									지도·검색 제공업체에 전달돼요.
								</p>
								<a
									href='https://www.openstreetmap.org/copyright'
									target='_blank'
									rel='noopener noreferrer'
								>
									OpenStreetMap 데이터·라이선스
								</a>
							</div>
						</div>
					</div>
				</Modal>
			)}
			<div
				className={`toast ${toast ? 'visible' : ''}`}
				role='status'
				aria-live='polite'
			>
				{toast}
			</div>
		</>
	)
}
