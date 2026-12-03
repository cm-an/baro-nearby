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
	return (
		<section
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
					검색 위치에서 <strong>{formatDistance(place.distance)}</strong>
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
	const shownVisit = visit || latestTravelVisit(place)
	const note = visit ? visit.note : place.note
	return (
		<section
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
