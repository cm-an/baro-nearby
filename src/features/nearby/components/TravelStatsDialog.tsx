'use client'

import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import Icon from '@components/Icon'
import Modal from '@components/Modal'
import {
	travelColor,
	type RegionFeature,
	type TravelIndex,
} from '../model/travel'
import {
	todayTravelDate,
	travelPlaceDistrictMap,
	type TravelPlace,
} from '../model/travelPlaces'
import {
	buildTravelStats,
	travelStatsYears,
	type TravelStatsPeriod,
} from '../model/travelStats'

type Props = {
	index: TravelIndex
	items: TravelPlace[]
	districtFeatures: RegionFeature[] | null
	regionsError: boolean
	recordStatus: 'ready' | 'cached' | 'loading' | 'unavailable'
	recordNotice: string
	refreshing: boolean
	lastSyncedAt: number | null
	accountStorage: boolean
	onRetryRecords?: () => void
	onRetryRegions: () => void
	onClose: () => void
}

export default function TravelStatsDialog(props: Props) {
	const [today, setToday] = useState(() => todayTravelDate())
	const [selection, setSelection] = useState<TravelStatsPeriod>('current')
	useEffect(() => {
		const update = () => setToday(todayTravelDate())
		const midnight = new Date()
		midnight.setHours(24, 0, 0, 0)
		const timer = setTimeout(update, midnight.getTime() - Date.now() + 100)
		window.addEventListener('focus', update)
		document.addEventListener('visibilitychange', update)
		return () => {
			clearTimeout(timer)
			window.removeEventListener('focus', update)
			document.removeEventListener('visibilitychange', update)
		}
	}, [today])
	const recordsReady =
		props.recordStatus === 'ready' || props.recordStatus === 'cached'
	const years = useMemo(
		() => (recordsReady ? travelStatsYears(props.items, today) : []),
		[recordsReady, props.items, today],
	)
	const [currentYear, ...pastYears] = years
	// Discard a removed year only after a complete refresh, so it cannot
	// silently become selected again if a later edit restores that year.
	const period =
		typeof selection === 'number' && !pastYears.includes(selection)
			? 'current'
			: selection
	if (recordsReady && selection !== period) setSelection(period)
	const districts = useMemo(
		() =>
			recordsReady && props.districtFeatures
				? travelPlaceDistrictMap(
						props.index,
						props.districtFeatures,
						props.items,
					)
				: new Map<string, string>(),
		[recordsReady, props.index, props.districtFeatures, props.items],
	)
	const stats = useMemo(
		() =>
			recordsReady
				? buildTravelStats(props.index, props.items, districts, today, period)
				: null,
		[recordsReady, props.index, props.items, districts, today, period],
	)
	const regionsReady = props.districtFeatures !== null
	return (
		<Modal
			title='여행 통계'
			kicker='전체 여행 기록 기준'
			className='travel-stats-dialog'
			onClose={props.onClose}
		>
			{stats && (
				<div className='travel-stats-period'>
					<div className='travel-stats-picker'>
						<select
							aria-label='통계 기간'
							value={period}
							onChange={event => {
								const value = event.currentTarget.value
								setSelection(
									value === 'current' || value === 'all'
										? value
										: Number(value),
								)
							}}
						>
							<option value='all'>전체 기간</option>
							<option value='current'>{currentYear}년 (올해)</option>
							{pastYears.map(year => (
								<option key={year} value={year}>
									{year}년
								</option>
							))}
						</select>
						<Icon name='chevron' className='small down' />
					</div>
					<span>
						{stats.startDate
							? `${stats.startDate.replaceAll('-', '.')} — ${stats.endDate.replaceAll('-', '.')}`
							: `${stats.endDate.replaceAll('-', '.')}까지`}
					</span>
				</div>
			)}
			<div className='travel-stats-content'>
				{props.recordStatus === 'cached' && (
					<div className='travel-stats-notice' role='status'>
						<p>마지막으로 저장된 기록으로 계산했어요.</p>
						{props.lastSyncedAt !== null && (
							<p>
								기록 확인:{' '}
								{new Date(props.lastSyncedAt).toLocaleString('ko-KR')}
							</p>
						)}
						<p>{props.recordNotice || '계정의 최신 기록을 확인하고 있어요.'}</p>
						{props.onRetryRecords && !props.refreshing && (
							<button className='text-button' onClick={props.onRetryRecords}>
								기록 다시 불러오기
							</button>
						)}
					</div>
				)}
				{!stats ? (
					<div className='travel-stats-empty' role='status'>
						<p>
							{props.recordStatus === 'unavailable'
								? '여행 기록을 불러오지 못했어요.'
								: '여행 기록을 불러오고 있어요.'}
						</p>
						{props.recordNotice && <p>{props.recordNotice}</p>}
						{props.recordStatus === 'unavailable' && props.onRetryRecords && (
							<button className='text-button' onClick={props.onRetryRecords}>
								기록 다시 불러오기
							</button>
						)}
					</div>
				) : (
					<>
						{props.recordStatus === 'ready' && props.recordNotice && (
							<p className='travel-stats-notice' role='status'>
								{props.recordNotice}
							</p>
						)}
						<dl
							className='travel-stats-summary'
							aria-live='polite'
							aria-atomic='true'
						>
							<div>
								<dt>방문한 지역</dt>
								<dd>
									<strong data-testid='travel-stats-districts'>
										{regionsReady ? stats.visitedDistrictCount : '—'}
									</strong>
									<span>개 시·군·구</span>
								</dd>
							</div>
							<div>
								<dt>방문한 장소</dt>
								<dd>
									<strong data-testid='travel-stats-places'>
										{stats.visitedPlaceCount}
									</strong>
									<span>곳</span>
								</dd>
							</div>
						</dl>
						{regionsReady && stats.unknownRegionPlaceCount > 0 && (
							<p className='travel-stats-help'>
								방문 장소 중 {stats.unknownRegionPlaceCount}곳은 지역을 확인하지
								못해 장소 수에만 포함했어요.
							</p>
						)}
						{stats.undatedPlaceCount > 0 && (
							<p className='travel-stats-help'>
								방문 날짜가 없는 장소 {stats.undatedPlaceCount}곳은 통계에
								포함하지 않았어요.
							</p>
						)}
						{!stats.visitedPlaceCount && (
							<p className='travel-stats-empty'>
								{period === 'current' && years.length > 1
									? '올해 방문 기록은 아직 없어요. 다른 연도나 전체 기간을 선택해 보세요.'
									: '방문 날짜가 있는 장소가 아직 없어요. 장소에 방문 기록을 남겨보세요.'}
							</p>
						)}
						{regionsReady ? (
							<section aria-label='시도별 방문 비율'>
								<div className='travel-stats-section-title'>
									<h3>시·도별 방문 비율</h3>
									<p>각 시·도에서 방문한 시·군·구의 비율이에요.</p>
								</div>
								<ul className='travel-stats-provinces'>
									{stats.provinceRows.map(row => (
										<li key={row.provinceId}>
											<div className='travel-stats-province-title'>
												<h4>{row.name}</h4>
												<strong>
													{row.percentage.toLocaleString('ko-KR', {
														maximumFractionDigits: 1,
													})}
													%
												</strong>
											</div>
											<meter
												min={0}
												max={100}
												value={row.percentage}
												aria-label={`${row.name} 방문 비율`}
												style={
													{
														'--travel-stats-color': travelColor(
															row.provinceId as Parameters<
																typeof travelColor
															>[0],
														).fill,
													} as CSSProperties
												}
											/>
											<p>
												{row.visitedDistrictCount} / {row.totalDistrictCount}개
												시·군·구<span>방문 장소 {row.visitedPlaceCount}곳</span>
											</p>
										</li>
									))}
								</ul>
							</section>
						) : (
							<div className='travel-stats-notice' role='status'>
								<p>
									{props.regionsError
										? '지역 경계를 모두 불러오지 못했어요.'
										: '지역별 통계를 준비하고 있어요.'}
								</p>
								<p>
									방문 장소 수는 확인할 수 있어요. 지역 통계는 경계를 모두
									불러온 뒤 표시해요.
								</p>
								{props.regionsError && (
									<button
										className='text-button'
										onClick={props.onRetryRegions}
									>
										지역 다시 불러오기
									</button>
								)}
							</div>
						)}
					</>
				)}
				<details className='travel-stats-criteria'>
					<summary>통계는 이렇게 계산해요</summary>
					<ul>
						<li>
							기기 날짜 기준으로 오늘까지의 방문을 집계해요. 올해와 방문 기록이
							있는 연도를 선택할 수 있어요.
						</li>
						<li>
							선택한 기간에 같은 장소나 시·군·구를 여러 번 방문해도 한 번만
							세요. 전체 기간은 첫 방문일부터 오늘까지예요.
						</li>
						<li>
							타임라인에서 숨긴 방문도 포함해요. 여행 묶음·검색·지도 필터는
							통계에 영향을 주지 않아요.
						</li>
						<li>
							방문 날짜 없이 지도에 색칠한 지역이나 여행 묶음의 기간만으로는
							방문 여부를 판단하지 않아요.
						</li>
						<li>
							지역은 장소의 현재 저장 위치로 계산해요. 위치를 수정하면 이전
							방문의 지역 통계도 바뀌어요.
						</li>
						<li>
							{props.accountStorage
								? '계정에서 모두 불러온 여행 기록으로 계산해요. 다른 기기의 변경은 동기화 후 반영돼요.'
								: '이 브라우저에 저장된 여행 기록으로 계산해요.'}
						</li>
					</ul>
				</details>
			</div>
		</Modal>
	)
}
