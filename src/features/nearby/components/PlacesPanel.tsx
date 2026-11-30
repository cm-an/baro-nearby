'use client'

import { useEffect, useRef } from 'react'
import Icon from '@components/Icon'
import { formatDistance } from '../model/search'
import type { Brand, Place } from '../model/types'
import type { SearchResult } from '../hooks/useNearbyPlaces'

export type PlacesPanelProps = SearchResult & {
	brand: Brand
	preview: boolean
	locationName: string
	radius: number
	selectedId: string | null
	expanded: boolean
	onExpand: () => void
	onRadius: (radius: number) => void
	onSelect: (id: string) => void
	onRegion: () => void
	onRetry: () => void
	notify: (message: string) => void
}

export default function PlacesPanel(props: PlacesPanelProps) {
	const list = useRef<HTMLDivElement>(null)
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
	}, [props.selectedId])

	return (
		<section className='results-panel' aria-label='검색 결과'>
			<button
				className='sheet-handle'
				aria-label={props.expanded ? '매장 목록 줄이기' : '매장 목록 넓게 보기'}
				aria-expanded={props.expanded}
				onClick={props.onExpand}
			>
				<span />
			</button>
			<div className='results-header'>
				<div>
					<div className='eyebrow'>
						{props.preview
							? '화면 미리보기 · 매장과 위치는 예시예요'
							: `${props.locationName} 기준 · 직선거리순`}
					</div>
					<h2>
						{props.brand.name}
						<span className='result-count'>
							{props.status === 'ready' ? props.places.length : ''}
						</span>
					</h2>
				</div>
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
			</div>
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
		</section>
	)
}

function PlaceCard({
	place,
	index,
	selected,
	onSelect,
	notify,
}: {
	place: Place
	index: number
	selected: boolean
	onSelect: () => void
	notify: (message: string) => void
}) {
	const phone = place.phone.replace(/[^\d+]/g, '')
	return (
		<article
			className={`place-card ${selected ? 'selected' : ''}`}
			data-place={place.id}
		>
			<button
				className='place-select'
				aria-label={`${place.name}, ${formatDistance(place.distance)}, 지도에서 보기`}
				aria-pressed={selected}
				onClick={onSelect}
			>
				<span className='place-number'>{index + 1}</span>
				<span className='place-summary'>
					<span className='place-name'>{place.name}</span>
					<span className='place-address'>
						{place.address || '주소 정보 미등록 · 지도에서 위치 확인'}
					</span>
				</span>
				<span className='place-distance'>{formatDistance(place.distance)}</span>
			</button>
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
							<a
								className='place-link'
								href={
									place.source === 'kakao'
										? `https://map.kakao.com/link/map/${encodeURIComponent(place.id)}`
										: `https://www.openstreetmap.org/${place.id}`
								}
								target='_blank'
								rel='noopener noreferrer'
							>
								매장 정보
							</a>
							{phone && (
								<a className='place-link' href={`tel:${phone}`}>
									<Icon name='phone' />
									전화
								</a>
							)}
						</>
					)}
				</div>
			)}
		</article>
	)
}
