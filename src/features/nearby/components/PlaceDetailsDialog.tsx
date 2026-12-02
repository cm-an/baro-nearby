'use client'

import { useState } from 'react'
import Icon from '@components/Icon'
import SaveButton from '@components/SaveButton'
import Modal from '@components/Modal'
import { formatDistance } from '../model/search'
import type { Brand, Place, PlaceFavorite } from '../model/types'
import BrandMark from './BrandMark'

export default function PlaceDetailsDialog({
	place,
	brand,
	locationName,
	onClose,
	onShowMap,
	saved = false,
	onToggleSaved,
	snapshot = false,
	favorite,
	onEditNotes,
}: {
	place: Place
	brand: Brand
	locationName: string
	onClose: () => void
	onShowMap: () => void
	saved?: boolean
	onToggleSaved?: () => void
	snapshot?: boolean
	favorite?: PlaceFavorite
	onEditNotes?: () => void
}) {
	const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>(
		'idle',
	)
	const preview = place.source === 'preview'
	const phone = place.phone.replace(/[^\d+]/g, '')
	const address = place.roadAddress || place.address
	const sourceUrl =
		place.source === 'kakao'
			? `https://map.kakao.com/link/map/${encodeURIComponent(place.id)}`
			: place.source === 'osm'
				? `https://www.openstreetmap.org/${place.id}`
				: undefined

	async function copyAddress() {
		try {
			await navigator.clipboard.writeText(address)
			setCopyState('copied')
		} catch {
			setCopyState('error')
		}
	}

	return (
		<Modal
			title={place.name}
			kicker='매장 정보'
			className='place-details-dialog'
			onClose={onClose}
		>
			<div className='place-details-content'>
				{snapshot && (
					<p className='saved-place-notice'>
						저장 당시의 매장 정보예요. 주소·전화번호는 변경되었을 수 있어요.
					</p>
				)}
				<div className='place-details-summary'>
					<BrandMark brand={brand} />
					<div>
						<p className='place-details-category'>
							{place.categoryName || brand.name}
						</p>
						<p className='place-details-distance'>
							{locationName}에서{' '}
							<strong>{formatDistance(place.distance)}</strong>
							<span>직선거리</span>
						</p>
					</div>
				</div>
				{!preview && onToggleSaved && (
					<SaveButton
						className='place-detail-save'
						aria-pressed={saved}
						onClick={onToggleSaved}
					>
						{saved ? '이 매장 저장 해제' : '이 매장만 저장'}
					</SaveButton>
				)}
				{preview && (
					<p className='place-details-preview'>
						화면 확인용 예시 매장이에요. 실제 매장 정보가 아닙니다.
					</p>
				)}
				{favorite && onEditNotes && (
					<section className='place-personal-notes' aria-label='내 메모와 태그'>
						<div>
							<h3>내 메모·태그</h3>
							<button className='text-button' onClick={onEditNotes}>
								{favorite.note || favorite.tags?.length
									? '메모·태그 수정'
									: '메모·태그 추가'}
							</button>
						</div>
						{!!favorite.tags?.length && (
							<div className='place-tags read-only'>
								{favorite.tags.map(tag => (
									<span key={tag}>#{tag}</span>
								))}
							</div>
						)}
						{favorite.note ? (
							<p className='place-personal-note'>{favorite.note}</p>
						) : (
							<p className='place-notes-hint'>
								기억하고 싶은 내용을 메모로 남겨보세요.
							</p>
						)}
					</section>
				)}
				<dl className='place-details-info'>
					<div>
						<dt>
							<Icon name='pin' />
							{place.roadAddress ? '도로명 주소' : '주소'}
						</dt>
						<dd>
							<p className='place-details-address'>
								{address || '등록된 주소가 없어요.'}
							</p>
							{place.lotAddress && place.lotAddress !== address && (
								<p className='place-details-lot'>지번 {place.lotAddress}</p>
							)}
							{address && !preview && (
								<button className='place-details-copy' onClick={copyAddress}>
									{copyState === 'copied' ? '복사 완료' : '주소 복사'}
								</button>
							)}
							<p className='place-details-copy-status' role='status'>
								{copyState === 'copied'
									? '주소를 복사했어요.'
									: copyState === 'error'
										? '주소를 길게 누르거나 선택해 복사해 주세요.'
										: ''}
							</p>
						</dd>
					</div>
					<div>
						<dt>
							<Icon name='phone' />
							전화번호
						</dt>
						<dd>
							{phone && !preview ? (
								<a href={`tel:${phone}`}>{place.phone}</a>
							) : (
								'등록된 전화번호가 없어요.'
							)}
						</dd>
					</div>
				</dl>
				{!preview && (
					<p className='place-details-note'>
						{place.source === 'kakao'
							? '카카오맵 제공 정보'
							: 'OpenStreetMap 제공 정보'}
						. 영업시간·휴무일·사진·리뷰는 이 화면에서 제공하지 않아요.
					</p>
				)}
				{sourceUrl && (
					<a
						className='place-details-source'
						href={sourceUrl}
						target='_blank'
						rel='noopener noreferrer'
					>
						{place.source === 'kakao' ? '카카오맵' : 'OpenStreetMap'}에서 더
						보기 (새 창)
					</a>
				)}
			</div>
			<div className='place-details-actions'>
				<button onClick={onShowMap} aria-label='지도에서 보기'>
					<Icon name='pin' />
					지도 보기
				</button>
				{!preview && (
					<a
						href={`https://map.kakao.com/link/to/${encodeURIComponent(place.name)},${place.lat},${place.lng}`}
						target='_blank'
						rel='noopener noreferrer'
						aria-label='길찾기 (새 창)'
					>
						<Icon name='route' />
						길찾기
					</a>
				)}
				{phone && !preview && (
					<a href={`tel:${phone}`}>
						<Icon name='phone' />
						전화하기
					</a>
				)}
			</div>
		</Modal>
	)
}
