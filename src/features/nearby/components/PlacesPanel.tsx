'use client'

import { useEffect, useRef, type PointerEvent } from 'react'
import Icon from '@components/Icon'
import SaveButton from '@components/SaveButton'
import { formatDistance } from '../model/search'
import type { Brand, Place, PlaceFavorite } from '../model/types'
import { placeFavoriteId } from '../model/favorites'
import BrandMark from './BrandMark'
import type { SearchResult } from '../hooks/useNearbyPlaces'

export type SheetState = 'collapsed' | 'peek' | 'expanded'

export type PlacesPanelProps = SearchResult & {
	brand: Brand
	categoryBrandCount?: number
	preview: boolean
	locationName: string
	radius: number
	selectedId: string | null
	sheet: SheetState
	onSheetChange: (state: SheetState) => void
	desktopListExpanded: boolean
	onDesktopListToggle: () => void
	isFavorite: boolean
	onToggleFavorite: () => void
	savedPlace: PlaceFavorite | null
	savedPlaceIds: Set<string>
	onTogglePlace: (place: Place) => void
	onBackToSearch: () => void
	onRadius: (radius: number) => void
	onSelect: (id: string) => void
	onRegion: () => void
	onRetry: () => void
}

export default function PlacesPanel(props: PlacesPanelProps) {
	const panel = useRef<HTMLElement>(null)
	const list = useRef<HTMLDivElement>(null)
	const drag = useRef<{
		id: number
		owner: HTMLElement
		state: SheetState
		y: number
		height: number
		min: number
		max: number
		peek: number
		moved: boolean
	} | null>(null)
	const snapFrame = useRef<number | null>(null)
	const suppressClick = useRef(false)
	const open = props.sheet !== 'collapsed'
	const nextRadius = !props.savedPlace
		? props.radius === 1000
			? 3000
			: props.radius === 3000
				? 5000
				: null
		: null
	function resetDrag() {
		const element = panel.current
		const gesture = drag.current
		drag.current = null
		if (snapFrame.current !== null) cancelAnimationFrame(snapFrame.current)
		snapFrame.current = null
		if (element) {
			delete element.dataset.dragging
			element.style.removeProperty('--sheet-drag-height')
		}
		if (gesture?.owner.hasPointerCapture(gesture.id))
			gesture.owner.releasePointerCapture(gesture.id)
	}
	function closeSheet() {
		resetDrag()
		props.onSheetChange('collapsed')
		requestAnimationFrame(() =>
			panel.current
				?.querySelector<HTMLButtonElement>('.sheet-toggle')
				?.focus({ preventScroll: true }),
		)
	}
	function toggle() {
		if (open) closeSheet()
		else {
			resetDrag()
			props.onSheetChange('peek')
		}
	}
	function startDrag(event: PointerEvent<HTMLElement>) {
		if (
			!window.matchMedia('(max-width: 700px)').matches ||
			!event.isPrimary ||
			event.button !== 0 ||
			drag.current ||
			(!event.currentTarget.classList.contains('sheet-handle') &&
				(event.target as Element).closest(
					'button, input, select, textarea, a, label, [role="button"], [contenteditable="true"]',
				))
		)
			return
		const element = panel.current!
		if (snapFrame.current !== null) cancelAnimationFrame(snapFrame.current)
		snapFrame.current = null
		const height = element.getBoundingClientRect().height
		const style = getComputedStyle(element)
		const min = 90 + parseFloat(style.paddingBottom)
		const viewportHeight = element.closest<HTMLElement>('.app')!.clientHeight
		const max = Math.max(
			min,
			parseFloat(style.getPropertyValue('--sheet-max-height')) ||
				viewportHeight * 0.88,
		)
		const inlineMax =
			parseFloat(style.getPropertyValue('--sheet-inline-max-height')) || max
		drag.current = {
			id: event.pointerId,
			owner: event.currentTarget,
			state: props.sheet,
			y: event.clientY,
			height,
			min,
			max,
			peek: Math.max(min, Math.min(max, inlineMax, viewportHeight * 0.42)),
			moved: false,
		}
		suppressClick.current = false
		element.dataset.dragging = 'true'
		element.style.setProperty('--sheet-drag-height', `${height}px`)
		event.currentTarget.setPointerCapture(event.pointerId)
	}
	function moveDrag(event: PointerEvent<HTMLElement>) {
		const gesture = drag.current
		if (!gesture || gesture.id !== event.pointerId) return
		if (Math.abs(event.clientY - gesture.y) < 6 && !gesture.moved) return
		gesture.moved = true
		panel.current!.style.setProperty(
			'--sheet-drag-height',
			`${Math.max(gesture.min, Math.min(gesture.max, gesture.height + gesture.y - event.clientY))}px`,
		)
	}
	function finishDrag(event: PointerEvent<HTMLElement>, cancelled = false) {
		const gesture = drag.current
		if (!gesture || gesture.id !== event.pointerId) return
		drag.current = null
		suppressClick.current = gesture.moved
		const element = panel.current!
		const releasedHeight = element.getBoundingClientRect().height
		let next = gesture.state
		if (!cancelled && gesture.moved) {
			const states: SheetState[] = ['collapsed', 'peek', 'expanded']
			const heights = [gesture.min, gesture.peek, gesture.max]
			// Adjacent stop midpoints decide the snap, regardless of flick speed.
			const index = heights.reduce(
				(best, height, i) =>
					Math.abs(height - releasedHeight) <
					Math.abs(heights[best] - releasedHeight)
						? i
						: best,
				0,
			)
			next = states[index]
		}
		// Commit the released height before enabling its transition to the snap point.
		element.style.setProperty('--sheet-drag-height', `${releasedHeight}px`)
		delete element.dataset.dragging
		void element.offsetHeight
		if (gesture.moved && !cancelled) props.onSheetChange(next)
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches)
			element.style.removeProperty('--sheet-drag-height')
		else
			snapFrame.current = requestAnimationFrame(() => {
				snapFrame.current = null
				element.style.removeProperty('--sheet-drag-height')
			})
		if (gesture.owner.hasPointerCapture(event.pointerId))
			gesture.owner.releasePointerCapture(event.pointerId)
	}
	useEffect(() => {
		const element = panel.current!
		const content = element.querySelector<HTMLElement>('.results-body')!
		const mobile = window.matchMedia('(max-width: 700px)')
		const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
		const updateContent = () => {
			content.inert = mobile.matches && element.dataset.state === 'collapsed'
		}
		const changeViewport = () => {
			resetDrag()
			updateContent()
		}
		const changeMotion = () => {
			if (reduce.matches) resetDrag()
		}
		const observer = new ResizeObserver(resetDrag)
		observer.observe(element.closest<HTMLElement>('.app')!)
		window.addEventListener('resize', changeViewport)
		window.visualViewport?.addEventListener('resize', changeViewport)
		mobile.addEventListener('change', changeViewport)
		reduce.addEventListener('change', changeMotion)
		updateContent()
		return () => {
			resetDrag()
			observer.disconnect()
			window.removeEventListener('resize', changeViewport)
			window.visualViewport?.removeEventListener('resize', changeViewport)
			mobile.removeEventListener('change', changeViewport)
			reduce.removeEventListener('change', changeMotion)
			content.inert = false
		}
	}, [])
	useEffect(() => {
		if (drag.current && drag.current.state !== props.sheet) resetDrag()
		panel.current!.querySelector<HTMLElement>('.results-body')!.inert =
			window.matchMedia('(max-width: 700px)').matches && !open
	}, [open, props.sheet])
	useEffect(() => {
		const card = [
			...(list.current?.querySelectorAll<HTMLElement>('[data-place]') || []),
		].find(el => el.dataset.place === props.selectedId)
		if (card && list.current) {
			const top = card.offsetTop - list.current.offsetTop
			if (
				top < list.current.scrollTop ||
				top + card.offsetHeight >
					list.current.scrollTop + list.current.clientHeight
			)
				list.current.scrollTop = Math.max(0, top - 8)
		}
	}, [props.selectedId, props.sheet])

	return (
		<>
			{props.sheet === 'expanded' && (
				<button
					className='sheet-backdrop'
					tabIndex={-1}
					aria-label='목록 닫고 지도 보기'
					onClick={closeSheet}
				/>
			)}
			<section
				ref={panel}
				className='results-panel'
				aria-label='검색 결과'
				data-state={props.sheet}
				onPointerDownCapture={() => {
					suppressClick.current = false
				}}
				onClickCapture={event => {
					if (suppressClick.current && event.detail !== 0) {
						suppressClick.current = false
						event.preventDefault()
						event.stopPropagation()
					}
				}}
				onKeyDown={event => {
					suppressClick.current = false
					if (event.key === 'Escape' && open) {
						event.preventDefault()
						closeSheet()
					}
				}}
			>
				<button
					className='sheet-handle'
					aria-label={open ? '매장 목록 접기' : '매장 목록 펼치기'}
					aria-expanded={open}
					aria-controls='places-content'
					onPointerDown={startDrag}
					onPointerMove={moveDrag}
					onPointerUp={event => finishDrag(event)}
					onPointerCancel={event => finishDrag(event, true)}
					onLostPointerCapture={event => finishDrag(event, true)}
					onClick={toggle}
					onKeyDown={event => {
						suppressClick.current = false
						const next: Record<string, SheetState> = {
							ArrowUp: open ? 'expanded' : 'peek',
							ArrowDown: props.sheet === 'expanded' ? 'peek' : 'collapsed',
							Home: 'collapsed',
							End: 'expanded',
							Escape: 'collapsed',
						}
						if (next[event.key]) {
							event.preventDefault()
							event.stopPropagation()
							resetDrag()
							props.onSheetChange(next[event.key])
						}
					}}
				>
					<span />
				</button>
				<div
					className='results-header'
					onPointerDown={startDrag}
					onPointerMove={moveDrag}
					onPointerUp={event => finishDrag(event)}
					onPointerCancel={event => finishDrag(event, true)}
					onLostPointerCapture={event => finishDrag(event, true)}
				>
					<div className='result-heading'>
						<div className='result-title-line'>
							<h2>
								<span
									className='result-name'
									title={props.savedPlace?.name || props.brand.name}
								>
									{props.savedPlace?.name || props.brand.name}
								</span>
								<span className='result-count' aria-live='polite'>
									{props.status === 'ready'
										? props.places.length
										: props.status === 'loading'
											? '검색 중'
											: '연결 확인'}
								</span>
							</h2>
							{!props.savedPlace && props.categoryBrandCount === undefined && (
								<SaveButton
									className='result-save'
									aria-pressed={props.isFavorite}
									aria-label={`${props.brand.name} 검색어 ${props.isFavorite ? '저장 해제' : '저장'}`}
									title={
										props.isFavorite ? '즐겨찾기에서 해제' : '즐겨찾기에 저장'
									}
									onClick={props.onToggleFavorite}
								/>
							)}
						</div>
						<p className='result-context'>
							{props.savedPlace
								? '저장한 매장 · 저장 당시 정보'
								: props.preview
									? '화면 미리보기 · 매장과 위치는 예시예요'
									: `${props.locationName} 기준 · ${props.categoryBrandCount !== undefined ? `${props.categoryBrandCount}개 브랜드 함께 검색` : '직선거리순'}`}
						</p>
					</div>
					<div className='result-controls'>
						{!props.savedPlace && (
							<label className='radius-label'>
								<select
									value={props.radius}
									aria-label='검색 반경'
									onChange={event => props.onRadius(Number(event.target.value))}
								>
									<option value={1000}>1km 이내</option>
									<option value={3000}>3km 이내</option>
									<option value={5000}>5km 이내</option>
								</select>
								<Icon name='chevron' className='small down' />
							</label>
						)}
						<button
							className='desktop-list-toggle'
							aria-label={
								props.desktopListExpanded
									? '즐겨찾기 다시 보기'
									: '데스크톱 매장 목록 크게 보기'
							}
							aria-expanded={props.desktopListExpanded}
							aria-controls='places-content'
							onClick={props.onDesktopListToggle}
						>
							{props.desktopListExpanded ? '즐겨찾기 보기' : '목록 크게'}
						</button>
					</div>
					<div className='sheet-actions'>
						{open && (
							<button
								className='sheet-expand'
								aria-label={
									props.sheet === 'expanded'
										? '매장 목록 줄이기'
										: '매장 목록 크게 보기'
								}
								aria-expanded={props.sheet === 'expanded'}
								aria-controls='places-content'
								onClick={() => {
									resetDrag()
									props.onSheetChange(
										props.sheet === 'expanded' ? 'peek' : 'expanded',
									)
								}}
							>
								{props.sheet === 'expanded' ? '목록 줄이기' : '목록 크게'}
							</button>
						)}
						<button
							className='sheet-toggle'
							aria-expanded={open}
							aria-controls='places-content'
							onClick={toggle}
						>
							{open ? '지도 보기' : '목록 보기'}
							<Icon
								name={open ? 'pin' : 'chevron'}
								className={`small ${open ? '' : 'up'}`}
							/>
						</button>
					</div>
				</div>
				<div id='places-content' className='results-body'>
					{!!props.failedBrandCount && (
						<p className='category-search-warning' role='status'>
							{props.failedBrandCount}개 브랜드의 검색을 완료하지 못했어요.
							확인된 결과를 표시해요.
							<button className='text-button' onClick={props.onRetry}>
								다시 찾기
							</button>
						</p>
					)}
					{props.savedPlace && (
						<button
							className='saved-search-return'
							onClick={props.onBackToSearch}
						>
							<Icon name='search' />
							{props.brand.name} 주변 검색으로 돌아가기
						</button>
					)}
					<div
						ref={list}
						className='place-list'
						aria-busy={props.status === 'loading'}
					>
						{props.status === 'loading' && (
							<div className='loading-state' role='status'>
								<p className='loading-caption'>
									가까운 {props.brand.name} 매장을 찾고 있어요
								</p>
								<div className='skeleton' />
								<div className='skeleton' />
								<div className='skeleton' />
							</div>
						)}
						{props.status === 'error' && (
							<div className='empty-state' role='status'>
								<div className='empty-symbol'>
									<Icon name='refresh' />
								</div>
								<h3>잠시 연결이 어려워요</h3>
								<p>{props.error}</p>
								<button className='retry-button' onClick={props.onRetry}>
									다시 찾기
								</button>
							</div>
						)}
						{props.status === 'ready' && !props.places.length && (
							<div className='empty-state empty-search-state' role='status'>
								<div className='empty-symbol'>
									<Icon name='pin' />
								</div>
								<h3>
									{props.failedBrandCount
										? '검색을 완료한 브랜드에는 매장이 없어요'
										: '주변에 등록된 매장이 없어요'}
								</h3>
								<p>
									{nextRadius
										? '반경을 넓혀 같은 지역에서 다시 찾아보세요.'
										: '다른 지역이나 검색어로 찾아보세요.'}
								</p>
								<div className='empty-search-actions'>
									{nextRadius && (
										<button
											className='retry-button'
											onClick={() => {
												props.onRadius(nextRadius)
												if (list.current) list.current.scrollTop = 0
												panel.current
													?.querySelector<HTMLSelectElement>('select')
													?.focus({ preventScroll: true })
											}}
										>
											{nextRadius / 1000}km로 넓혀 찾기
										</button>
									)}
									<button
										className={nextRadius ? 'text-button' : 'retry-button'}
										onClick={props.onRegion}
									>
										다른 지역 찾기
									</button>
								</div>
							</div>
						)}
						{props.places.map((place, i) => (
							<PlaceCard
								key={place.id}
								place={place}
								showBrand={props.categoryBrandCount !== undefined}
								index={i}
								selected={props.selectedId === place.id}
								onActivate={() => props.onSelect(place.id)}
								saved={props.savedPlaceIds.has(placeFavoriteId(place))}
								onToggleSaved={() => props.onTogglePlace(place)}
							/>
						))}
					</div>
					<div className='data-note'>
						<Icon name='info' className='small' />
						<span>
							{props.preview
								? '화면 미리보기 · 매장과 위치는 예시 데이터예요'
								: '검색 중심과의 직선거리 · 제공된 매장만 표시돼요'}
						</span>
					</div>
				</div>
			</section>
		</>
	)
}

function PlaceCard({
	place,
	showBrand,
	index,
	selected,
	onActivate,
	saved,
	onToggleSaved,
}: {
	place: Place
	showBrand: boolean
	index: number
	selected: boolean
	onActivate: () => void
	saved: boolean
	onToggleSaved: () => void
}) {
	return (
		<article
			className={`place-card ${selected ? 'selected' : ''}`}
			data-place={place.id}
		>
			<div className='place-card-heading'>
				<button
					className='place-select'
					aria-label={`${place.name}, ${formatDistance(place.distance)}, 지도에서 선택`}
					aria-pressed={selected}
					aria-controls='map'
					onClick={onActivate}
				>
					{showBrand && place.brand ? (
						<BrandMark brand={place.brand} />
					) : (
						<span className='place-number'>{index + 1}</span>
					)}
					<span className='place-name' title={place.name}>
						{place.name}
					</span>
					<span className='place-distance'>
						{formatDistance(place.distance)}
					</span>
				</button>
				{place.source !== 'preview' && (
					<SaveButton
						className='place-save'
						aria-pressed={saved}
						aria-label={`${place.name} 매장 ${saved ? '저장 해제' : '저장'}`}
						onClick={onToggleSaved}
						title={saved ? '이 매장 저장 해제' : '이 매장만 저장'}
					/>
				)}
			</div>
			<p className='place-address' title={place.address}>
				{place.address || '주소 정보 미등록 · 지도에서 위치 확인'}
			</p>
		</article>
	)
}
