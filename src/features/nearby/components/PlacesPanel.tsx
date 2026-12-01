'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import Icon from '@components/Icon'
import { formatDistance } from '../model/search'
import type { Brand, Place, PlaceFavorite } from '../model/types'
import { placeFavoriteId } from '../model/favorites'
import type { SearchResult } from '../hooks/useNearbyPlaces'
import PlaceDetailsDialog from './PlaceDetailsDialog'

export type SheetState = 'collapsed' | 'peek' | 'expanded'

export type PlacesPanelProps = SearchResult & {
	brand: Brand
	preview: boolean
	locationName: string
	radius: number
	selectedId: string | null
	sheet: SheetState
	onSheetChange: (state: SheetState) => void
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
	notify: (message: string) => void
}

export default function PlacesPanel(props: PlacesPanelProps) {
	const panel = useRef<HTMLElement>(null)
	const list = useRef<HTMLDivElement>(null)
	const [details, setDetails] = useState<Place | null>(null)
	useEffect(() => {
		if (props.savedPlace) setDetails(props.places[0] || null)
	}, [props.savedPlace, props.places])
	const drag = useRef<{
		id: number
		y: number
		height: number
		min: number
		max: number
		lastY: number
		lastTime: number
		velocity: number
		moved: boolean
	} | null>(null)
	const suppressClick = useRef(false)
	const open = props.sheet !== 'collapsed'
	function toggle() {
		props.onSheetChange(open ? 'collapsed' : 'peek')
	}
	function startDrag(event: PointerEvent<HTMLButtonElement>) {
		if (!event.isPrimary || event.button !== 0) return
		const element = panel.current!
		const min = 90 + parseFloat(getComputedStyle(element).paddingBottom)
		const max = Math.max(
			min,
			parseFloat(
				getComputedStyle(element).getPropertyValue('--sheet-max-height'),
			),
		)
		drag.current = {
			id: event.pointerId,
			y: event.clientY,
			height: element.getBoundingClientRect().height,
			min,
			max,
			lastY: event.clientY,
			lastTime: event.timeStamp,
			velocity: 0,
			moved: false,
		}
		suppressClick.current = false
		event.currentTarget.setPointerCapture(event.pointerId)
	}
	function moveDrag(event: PointerEvent<HTMLButtonElement>) {
		const gesture = drag.current
		if (!gesture || gesture.id !== event.pointerId) return
		if (Math.abs(event.clientY - gesture.y) < 6 && !gesture.moved) return
		gesture.moved = true
		const elapsed = event.timeStamp - gesture.lastTime
		if (elapsed > 0)
			gesture.velocity = (gesture.lastY - event.clientY) / elapsed
		gesture.lastY = event.clientY
		gesture.lastTime = event.timeStamp
		panel.current!.dataset.dragging = 'true'
		panel.current!.style.setProperty(
			'--sheet-drag-height',
			`${Math.max(gesture.min, Math.min(gesture.max, gesture.height + gesture.y - event.clientY))}px`,
		)
	}
	function finishDrag(
		event: PointerEvent<HTMLButtonElement>,
		cancelled = false,
	) {
		const gesture = drag.current
		if (!gesture || gesture.id !== event.pointerId) return
		drag.current = null
		suppressClick.current = gesture.moved
		panel.current!.style.removeProperty('--sheet-drag-height')
		delete panel.current!.dataset.dragging
		if (!cancelled && gesture.moved) {
			const states: SheetState[] = ['collapsed', 'peek', 'expanded']
			const heights = [
				gesture.min,
				Math.max(gesture.min, Math.min(gesture.max, window.innerHeight * 0.42)),
				Math.max(gesture.min, Math.min(gesture.max, window.innerHeight * 0.72)),
			]
			const delta = gesture.y - event.clientY
			const velocity =
				event.timeStamp - gesture.lastTime < 100 ? gesture.velocity : 0
			const projected = Math.max(
				gesture.min,
				Math.min(gesture.max, gesture.height + delta + velocity * 140),
			)
			let index = heights.reduce(
				(best, height, i) =>
					Math.abs(height - projected) < Math.abs(heights[best] - projected)
						? i
						: best,
				0,
			)
			const previous = states.indexOf(props.sheet)
			if (index === previous && Math.abs(delta) > 40)
				index = Math.max(0, Math.min(2, previous + (delta > 0 ? 1 : -1)))
			props.onSheetChange(states[index])
		}
		if (event.currentTarget.hasPointerCapture(event.pointerId))
			event.currentTarget.releasePointerCapture(event.pointerId)
	}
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
			<section
				ref={panel}
				className='results-panel'
				aria-label='검색 결과'
				data-state={props.sheet}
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
					onClick={() => {
						if (suppressClick.current) {
							suppressClick.current = false
							return
						}
						toggle()
					}}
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
							props.onSheetChange(next[event.key])
						}
					}}
				>
					<span />
				</button>
				<div className='results-header'>
					<div>
						<div className='eyebrow'>
							{props.savedPlace
								? '저장한 매장 · 저장 당시 정보'
								: props.preview
									? '화면 미리보기 · 매장과 위치는 예시예요'
									: `${props.locationName} 기준 · 직선거리순`}
						</div>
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
							{!props.savedPlace && (
								<button
									className='result-save'
									aria-pressed={props.isFavorite}
									aria-label={`${props.brand.name} 검색어 ${props.isFavorite ? '저장 해제' : '저장'}`}
									title={
										props.isFavorite ? '즐겨찾기에서 해제' : '즐겨찾기에 저장'
									}
									onClick={props.onToggleFavorite}
								>
									<Icon name='star' />
								</button>
							)}
						</div>
					</div>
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
						className='sheet-toggle'
						aria-expanded={open}
						aria-controls='places-content'
						onClick={toggle}
					>
						{open ? '지도 크게 보기' : '목록 보기'}
						<Icon name='chevron' className={`small ${open ? 'down' : 'up'}`} />
					</button>
				</div>
				<div id='places-content' className='results-body'>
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
							<div className='empty-state' role='status'>
								<div className='empty-symbol'>
									<Icon name='pin' />
								</div>
								<h3>주변에 등록된 매장이 없어요</h3>
								<p>검색 반경을 넓히거나 다른 지역에서 찾아보세요.</p>
								<button className='retry-button' onClick={props.onRegion}>
									다른 지역 찾기
								</button>
							</div>
						)}
						{props.places.map((place, i) => (
							<PlaceCard
								key={place.id}
								place={place}
								index={i}
								selected={props.selectedId === place.id}
								onSelect={() => props.onSelect(place.id)}
								onDetails={() => setDetails(place)}
								saved={props.savedPlaceIds.has(placeFavoriteId(place))}
								onToggleSaved={() => props.onTogglePlace(place)}
								notify={props.notify}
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
			{details && (
				<PlaceDetailsDialog
					place={details}
					brand={props.brand}
					locationName={props.locationName}
					saved={props.savedPlaceIds.has(placeFavoriteId(details))}
					onToggleSaved={() => props.onTogglePlace(details)}
					snapshot={!!props.savedPlace}
					onClose={() => setDetails(null)}
					onShowMap={() => {
						props.onSelect(details.id)
						props.onSheetChange('collapsed')
						setDetails(null)
					}}
				/>
			)}
		</>
	)
}

function PlaceCard({
	place,
	index,
	selected,
	onSelect,
	onDetails,
	saved,
	onToggleSaved,
	notify,
}: {
	place: Place
	index: number
	selected: boolean
	onSelect: () => void
	onDetails: () => void
	saved: boolean
	onToggleSaved: () => void
	notify: (message: string) => void
}) {
	const phone = place.phone.replace(/[^\d+]/g, '')
	return (
		<article
			className={`place-card ${selected ? 'selected' : ''}`}
			data-place={place.id}
		>
			<div className='place-card-heading'>
				<button
					className='place-select'
					aria-label={`${place.name}, ${formatDistance(place.distance)}, 지도에서 보기`}
					aria-pressed={selected}
					onClick={onSelect}
				>
					<span className='place-number'>{index + 1}</span>
					<span className='place-name'>{place.name}</span>
					<span className='place-distance'>
						{formatDistance(place.distance)}
					</span>
				</button>
				{place.source !== 'preview' && (
					<button
						className='place-save'
						aria-pressed={saved}
						aria-label={`${place.name} 매장 ${saved ? '저장 해제' : '저장'}`}
						onClick={onToggleSaved}
						title={saved ? '이 매장 저장 해제' : '이 매장만 저장'}
					>
						<Icon name='star' />
					</button>
				)}
			</div>
			<p className='place-address'>
				{place.address || '주소 정보 미등록 · 지도에서 위치 확인'}
			</p>
			{selected && (
				<div className='place-actions'>
					{place.source === 'preview' ? (
						<>
							<button
								className='place-link primary'
								onClick={() =>
									notify('실제 매장 검색을 연결한 후 사용할 수 있어요.')
								}
							>
								<Icon name='route' />
								길찾기
							</button>
							<span className='preview-place-note'>
								실제 장소가 아닌 예시예요
							</span>
						</>
					) : (
						<>
							<a
								className='place-link primary'
								href={`https://map.kakao.com/link/to/${encodeURIComponent(place.name)},${place.lat},${place.lng}`}
								target='_blank'
								rel='noopener noreferrer'
							>
								<Icon name='route' />
								길찾기
							</a>
							{phone && (
								<a className='place-link' href={`tel:${phone}`}>
									<Icon name='phone' />
									전화
								</a>
							)}
						</>
					)}
					<button
						className='place-link'
						aria-haspopup='dialog'
						onClick={onDetails}
					>
						매장 정보
					</button>
				</div>
			)}
		</article>
	)
}
