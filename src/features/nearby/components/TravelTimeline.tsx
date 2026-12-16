'use client'

import { useId, useMemo, useState, type ReactNode } from 'react'
import Icon from '@components/Icon'
import type { TravelIndex } from '../model/travel'
import {
	formatTravelVisitDate,
	travelTimelineEntries,
	type TravelPlace,
	type TravelPlaceFilters,
} from '../model/travelPlaces'
import { TravelPlaceSearch } from './TravelPlacesDialog'

type Props = {
	groupControls?: ReactNode
	groupName?: string
	items: TravelPlace[]
	filteredItems: TravelPlace[]
	index: TravelIndex
	filters: TravelPlaceFilters
	regionsLoading: boolean
	regionsError: boolean
	readOnly: boolean
	mobile: boolean
	onFiltersChange: (filters: TravelPlaceFilters) => void
	onShowResults: (places: TravelPlace[]) => void
	onOpenPlace: (placeId: string, visitId: string) => void
	onEditVisit: (placeId: string, visitId: string) => void
	onOpenPlaces: () => void
	onOpenStats: () => void
}

export default function TravelTimeline(props: Props) {
	const [filtersOpen, setFiltersOpen] = useState(false)
	const filtersId = useId()
	const filtersActive = !!(
		props.filters.query.trim() ||
		props.filters.provinceId ||
		props.filters.districtId
	)
	const entries = useMemo(
		() => travelTimelineEntries(props.filteredItems, props.filters.query),
		[props.filteredItems, props.filters.query],
	)
	const matchingPlaces = [
		...new Map(entries.map(entry => [entry.place.id, entry.place])).values(),
	]
	const groups = new Map<string, typeof entries>()
	for (const entry of entries) {
		const group = groups.get(entry.visit.date) || []
		group.push(entry)
		groups.set(entry.visit.date, group)
	}
	return (
		<section
			className='travel-timeline'
			id='travel-timeline-panel'
			aria-label='방문 타임라인'
		>
			<div className='travel-timeline-layout'>
				<aside className='travel-timeline-search'>
					{props.groupControls}
					<div className='timeline-heading'>
						<h2>{props.groupName || '방문 기록'}</h2>
						<button
							className='travel-timeline-stats text-button'
							aria-label='여행 통계'
							onClick={props.onOpenStats}
						>
							<Icon name='chart' />
							여행 통계
						</button>
					</div>
					<button
						className='travel-timeline-filter-toggle text-button'
						aria-expanded={filtersOpen}
						aria-controls={filtersId}
						onClick={() => setFiltersOpen(open => !open)}
					>
						<Icon name='search' />
						검색·지역 필터{filtersActive ? ' · 적용 중' : ''}
						<Icon name='chevron' className='small' />
					</button>
					<div
						className='timeline-filters'
						id={filtersId}
						hidden={props.mobile && !filtersOpen}
					>
						<TravelPlaceSearch
							{...props}
							items={props.items.filter(place =>
								place.visits?.some(visit => visit.inTimeline !== false),
							)}
							filteredItems={matchingPlaces}
							onShowResults={() => props.onShowResults(matchingPlaces)}
						/>
					</div>
					<button
						className='travel-entry-secondary'
						onClick={props.onOpenPlaces}
						aria-label='장소에서 방문 기록 추가'
					>
						<Icon name='plus' />
						기록 추가
					</button>
				</aside>
				<div className='travel-timeline-entries'>
					<p className='travel-timeline-count' role='status'>
						{entries.length > 0 && (
							<>
								방문한 날 <strong>{groups.size}일</strong>
								<span>
									방문 기록 <strong>{entries.length}건</strong>
								</span>
							</>
						)}
					</p>
					{groups.size ? (
						[...groups].map(([date, group]) => (
							<section
								className='travel-timeline-day'
								key={date}
								aria-label={formatTravelVisitDate(date)}
							>
								<h3>
									<time dateTime={date}>{formatTravelVisitDate(date)}</time>
								</h3>
								<ul>
									{group.map(({ place, visit }) => (
										<li key={`${place.id}-${visit.id}`}>
											<button
												className='travel-timeline-place'
												aria-label={`${place.name} ${visit.date} 방문 지도에서 보기`}
												onClick={() => props.onOpenPlace(place.id, visit.id)}
											>
												<strong>{place.name}</strong>
												<span>{place.address}</span>
												{visit.note && <p>{visit.note}</p>}
												<span className='travel-timeline-map-link'>
													<Icon name='pin' />
													지도에서 보기
												</span>
											</button>
											<button
												className='text-button travel-timeline-edit'
												disabled={props.readOnly}
												aria-label={`${place.name} ${visit.date} 방문 기록 수정`}
												onClick={() => props.onEditVisit(place.id, visit.id)}
											>
												수정
											</button>
										</li>
									))}
								</ul>
							</section>
						))
					) : (
						<div className='travel-places-empty'>
							<Icon name='calendar' />
							<h3>
								{filtersActive
									? '검색 결과가 없어요'
									: '타임라인이 비어 있어요'}
							</h3>
							<p>
								{props.items.some(place =>
									place.visits?.some(visit => visit.inTimeline !== false),
								)
									? '검색어나 지역을 바꿔보세요.'
									: props.groupName
										? '이 여행 기간에 타임라인에 추가한 방문 기록이 없어요.'
										: '기록 추가에서 장소를 고르고 방문 날짜와 ‘타임라인에 추가’를 선택하세요.'}
							</p>
						</div>
					)}
				</div>
			</div>
		</section>
	)
}
