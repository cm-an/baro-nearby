'use client'

import { useLayoutEffect, useRef } from 'react'
import Icon from '@components/Icon'
import SaveButton from '@components/SaveButton'
import { formatDistance } from '../model/search'
import type { Brand, Place } from '../model/types'
import BrandMark from './BrandMark'
import {
	formatTravelVisitDate,
	latestTravelVisit,
	type TravelPlace,
	type TravelVisit,
} from '../model/travelPlaces'

function useSummaryEntrance(placeId: string) {
	const ref = useRef<HTMLElement>(null)
	useLayoutEffect(() => {
		const surface = ref.current
		if (
			!surface ||
			typeof surface.animate !== 'function' ||
			typeof window.matchMedia !== 'function' ||
			typeof CSS === 'undefined' ||
			typeof CSS.supports !== 'function' ||
			!CSS.supports('translate', '0 6px')
		)
			return
		const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
		if (
			motion.matches ||
			typeof motion.addEventListener !== 'function' ||
			typeof motion.removeEventListener !== 'function'
		)
			return
		// Animate only this selection, not the map engine's reattached overlay.
		// Independent translate keeps the card's translateX(-50%) anchor intact.
		const animation = surface.animate(
			[
				{ opacity: 0, translate: '0 6px' },
				{ opacity: 1, translate: '0 0' },
			],
			{
				duration: 180,
				easing:
					getComputedStyle(surface).getPropertyValue('--ease-out').trim() ||
					'cubic-bezier(0.2, 0.8, 0.2, 1)',
				fill: 'none',
			},
		)
		const cancelReducedMotion = () => {
			if (motion.matches) animation.cancel()
		}
		motion.addEventListener('change', cancelReducedMotion)
		return () => {
			animation.cancel()
			motion.removeEventListener('change', cancelReducedMotion)
		}
	}, [placeId])
	return ref
}

export default function MapPlaceSummary({
	place,
	brand,
	saved,
	onToggleSaved,
	onDetails,
	onClear,
}: {
	place: Place
	brand: Brand
	saved: boolean
	onToggleSaved: () => void
	onDetails: () => void
	onClear: () => void
}) {
	const surface = useSummaryEntrance(place.id)
	return (
		<section
			ref={surface}
			className='map-place-summary'
			aria-label={`${place.name} 요약`}
			onKeyDown={event => {
				if (event.key === 'Escape') {
					event.preventDefault()
					event.stopPropagation()
					onClear()
				}
			}}
		>
			<div className='map-summary-heading'>
				<BrandMark brand={brand} />
				<div className='map-summary-name'>
					<p>
						{place.source === 'preview'
							? '예시 매장'
							: place.categoryName?.split(' > ').pop() || brand.name}
					</p>
					<h3 title={place.name}>{place.name}</h3>
				</div>
				<button
					type='button'
					className='map-summary-close'
					aria-label='매장 선택 해제'
					onClick={onClear}
				>
					<Icon name='close' />
				</button>
			</div>
			<div className='map-summary-body'>
				<p className='map-summary-distance'>
					<Icon name='locate' className='small' />
					<span className='map-distance-origin'>검색 위치에서</span>
					<strong>{formatDistance(place.distance)}</strong>
					<span>직선거리</span>
				</p>
				<p
					className='map-summary-address'
					title={place.roadAddress || place.address}
				>
					{place.roadAddress || place.address || '주소 정보가 없어요'}
				</p>
			</div>
			<div className='map-summary-actions'>
				<button
					type='button'
					className='map-summary-details'
					aria-haspopup='dialog'
					aria-label={`${place.name} 자세히 보기`}
					onClick={onDetails}
				>
					자세히 보기
				</button>
				{place.source !== 'preview' && (
					<SaveButton
						className='map-summary-save'
						aria-pressed={saved}
						aria-label={`${place.name} 매장 ${saved ? '저장 해제' : '저장'}`}
						title={saved ? '이 매장 저장 해제' : '이 매장만 저장'}
						onClick={onToggleSaved}
					/>
				)}
			</div>
		</section>
	)
}

export function TravelPlaceSummary({
	place,
	visit,
	onDetails,
	onClear,
}: {
	place: TravelPlace
	visit?: TravelVisit
	onDetails: () => void
	onClear: () => void
}) {
	const surface = useSummaryEntrance(place.id)
	const shownVisit = visit || latestTravelVisit(place)
	const note = visit ? visit.note : place.note
	return (
		<section
			ref={surface}
			id='travel-place-summary'
			className='map-place-summary travel-place-summary'
			aria-label={`${place.name} 여행 장소 요약`}
			onKeyDown={event => {
				if (event.key === 'Escape') {
					event.preventDefault()
					event.stopPropagation()
					onClear()
				}
			}}
		>
			<div className='map-summary-heading'>
				<span className='travel-summary-symbol'>
					<Icon name='pin' />
				</span>
				<div className='map-summary-name'>
					<p>기록한 여행 장소</p>
					<h3 title={place.name}>{place.name}</h3>
				</div>
				<button
					type='button'
					className='map-summary-close'
					aria-label='여행 장소 선택 해제'
					onClick={onClear}
				>
					<Icon name='close' />
				</button>
			</div>
			<div className='map-summary-body'>
				<p className='map-summary-address' title={place.address}>
					{place.address}
				</p>
				{shownVisit && (
					<p className='travel-summary-date'>
						{visit ? '방문' : '최근 방문'}{' '}
						<time dateTime={shownVisit.date}>
							{formatTravelVisitDate(shownVisit.date)}
						</time>
					</p>
				)}
				{note.trim() && <p className='travel-summary-note'>{note}</p>}
			</div>
			<div className='map-summary-actions'>
				<button
					type='button'
					className='map-summary-details'
					aria-haspopup='dialog'
					aria-label={`${place.name} 여행 장소 자세히 보기`}
					onClick={onDetails}
				>
					자세히 보기
				</button>
			</div>
		</section>
	)
}
