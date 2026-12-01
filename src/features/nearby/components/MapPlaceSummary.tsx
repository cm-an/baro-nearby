import Icon from '@components/Icon'
import { formatDistance } from '../model/search'
import type { Brand, Place } from '../model/types'
import BrandMark from './BrandMark'

export default function MapPlaceSummary({
	place,
	brand,
	onDetails,
	onClear,
}: {
	place: Place
	brand: Brand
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
			<button
				type='button'
				className='map-summary-details'
				aria-haspopup='dialog'
				aria-label={`${place.name} 자세히 보기`}
				onClick={onDetails}
			>
				자세히 보기
			</button>
		</section>
	)
}
