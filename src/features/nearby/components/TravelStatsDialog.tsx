'use client'

import {
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type CSSProperties,
} from 'react'
import Icon from '@components/Icon'
import Modal from '@components/Modal'
import {
	travelColor,
	type RegionFeature,
	type TravelColorId,
	type TravelIndex,
	type TravelRecord,
} from '../model/travel'
import {
	todayTravelDate,
	travelPlaceDistrictMap,
	type TravelPlace,
} from '../model/travelPlaces'
import {
	buildTravelStats,
	travelStatsMapVisits,
	travelStatsYears,
	type TravelProvinceStats,
	type TravelStatsPeriod,
} from '../model/travelStats'

type Props = {
	index: TravelIndex
	items: TravelPlace[]
	record: TravelRecord
	districtFeatures: RegionFeature[] | null
	regionsError: boolean
	recordStatus: 'ready' | 'cached' | 'loading' | 'unavailable'
	recordNotice: string
	refreshing: boolean
	lastSyncedAt: number | null
	accountStorage: boolean
	onRetryRecords?: () => void
	onRetryRegions: () => void
	onSelectDistrict: (districtId: string) => void
	onClose: () => void
}

function DistrictList({
	row,
	visited,
	onSelectDistrict,
}: {
	row: TravelProvinceStats
	visited: boolean
	onSelectDistrict: Props['onSelectDistrict']
}) {
	const label = visited ? '방문한 시군구' : '미방문 시군구'
	const districts = visited ? row.visitedDistricts : row.unvisitedDistricts
	return (
		<div className='travel-stats-district-group' data-visited={visited}>
			<h5>
				{label} <span>{districts.length}개</span>
			</h5>
			{districts.length ? (
				<ul aria-label={label}>
					{districts.map(district => (
						<li key={district.id}>
							<button
								type='button'
								aria-label={`${row.name} ${district.name} 지도에서 보기`}
								onClick={() => onSelectDistrict(district.id)}
							>
								{district.name}
								<Icon name='chevron' className='small' />
							</button>
						</li>
					))}
				</ul>
			) : (
				<p>
					{visited ? '방문한 시군구가 없어요.' : '모든 시군구를 방문했어요.'}
				</p>
			)}
		</div>
	)
}

function ProvinceRow({
	row,
	expanded,
	onToggle,
	onSelectDistrict,
}: {
	row: TravelProvinceStats
	expanded: boolean
	onToggle: () => void
	onSelectDistrict: Props['onSelectDistrict']
}) {
	const id = useId()
	const item = useRef<HTMLLIElement>(null)
	useLayoutEffect(() => {
		if (!expanded || !item.current) return
		// Closing the previous province can move this row above the scroll area.
		const container = item.current.closest('.travel-stats-content')
		if (!container) return
		const bounds = container.getBoundingClientRect()
		const { top, bottom } = item.current.getBoundingClientRect()
		if (top < bounds.top || bottom > bounds.bottom)
			item.current.scrollIntoView({ block: 'start' })
	}, [expanded])
	return (
		<li ref={item}>
			<div className='travel-stats-province' data-expanded={expanded}>
				<div className='travel-stats-province-title'>
					<h4>
						<button
							type='button'
							aria-label={`${row.name} 시군구 보기`}
							aria-expanded={expanded}
							aria-controls={id}
							aria-describedby={`${id}-counts`}
							onClick={onToggle}
						>
							{row.name}
						</button>
					</h4>
					<strong>
						{row.percentage.toLocaleString('ko-KR', {
							maximumFractionDigits: 1,
						})}
						%
					</strong>
					<Icon name='chevron' className='small' />
				</div>
				<meter
					min={0}
					max={100}
					value={row.percentage}
					aria-label={`${row.name} 방문 비율`}
					style={
						{
							'--travel-stats-color': travelColor(
								row.provinceId as TravelColorId,
							).fill,
						} as CSSProperties
					}
				/>
				<p id={`${id}-counts`}>
					{row.visitedDistrictCount} / {row.totalDistrictCount}개 시·군·구
					<span>방문 장소 {row.visitedPlaceCount}곳</span>
				</p>
			</div>
			<section
				id={id}
				aria-label={`${row.name} 시군구`}
				className='travel-stats-districts'
				hidden={!expanded}
			>
				{expanded &&
					(row.totalDistrictCount ? (
						<>
							<p className='travel-stats-map-hint'>
								시군구를 누르면 지도로 이동해요.
							</p>
							<DistrictList
								row={row}
								visited
								onSelectDistrict={onSelectDistrict}
							/>
							<DistrictList
								row={row}
								visited={false}
								onSelectDistrict={onSelectDistrict}
							/>
						</>
					) : (
						<p>시군구 정보가 없어요.</p>
					))}
			</section>
		</li>
	)
}

export default function TravelStatsDialog(props: Props) {
	const [today, setToday] = useState(() => todayTravelDate())
	const [selection, setSelection] = useState<TravelStatsPeriod>('current')
	const [expandedProvince, setExpandedProvince] = useState<string | null>(null)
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
	const mapVisits = useMemo(
		() => travelStatsMapVisits(props.index, props.record),
		[props.index, props.record],
	)
	const hasUndatedMarks = [...mapVisits.values()].includes(null)
	const years = useMemo(
		() => (recordsReady ? travelStatsYears(props.items, today, mapVisits) : []),
		[recordsReady, props.items, today, mapVisits],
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
				? buildTravelStats(
						props.index,
						props.items,
						districts,
						today,
						period,
						mapVisits,
					)
				: null,
		[
			recordsReady,
			props.index,
			props.items,
			districts,
			today,
			period,
			mapVisits,
		],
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
						{stats.startDate && !(period === 'all' && hasUndatedMarks)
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
									<strong key={period} data-testid='travel-stats-districts'>
										{regionsReady ? stats.visitedDistrictCount : '—'}
									</strong>
									<span>개 시·군·구</span>
								</dd>
							</div>
							<div>
								<dt>방문한 장소</dt>
								<dd>
									<strong key={period} data-testid='travel-stats-places'>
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
						{hasUndatedMarks && (
							<p className='travel-stats-help'>
								{period === 'all'
									? '날짜 없이 방문 표시한 지역도 포함했어요.'
									: '날짜 없는 방문 표시는 ‘전체 기간’에만 반영돼요.'}
							</p>
						)}
						{regionsReady &&
							!stats.visitedDistrictCount &&
							!stats.visitedPlaceCount &&
							!hasUndatedMarks && (
								<p className='travel-stats-empty'>
									{period === 'current' && years.length > 1
										? '올해 방문 기록은 아직 없어요. 다른 연도나 전체 기간을 선택해 보세요.'
										: '지도에서 지역을 골라 ‘방문’을 누르거나 장소에 방문 날짜를 남겨보세요.'}
								</p>
							)}
						{regionsReady ? (
							<section aria-label='시도별 방문 비율'>
								<div className='travel-stats-section-title'>
									<h3>시·도별 방문 비율</h3>
									<p>시·도를 눌러 방문한 시군구를 확인하세요.</p>
								</div>
								<ul className='travel-stats-provinces'>
									{stats.provinceRows.map(row => (
										<ProvinceRow
											key={row.provinceId}
											row={row}
											onSelectDistrict={props.onSelectDistrict}
											expanded={expandedProvince === row.provinceId}
											onToggle={() =>
												setExpandedProvince(
													expandedProvince === row.provinceId
														? null
														: row.provinceId,
												)
											}
										/>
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
							‘방문’을 누르면 오늘 날짜로 기록돼요. 다른 날짜를 고르려면
							지도에서 시·군·구를 선택하고 달력 버튼을 누르세요. 날짜가 없는
							방문은 전체 기간에만 포함해요.
						</li>
						<li>
							같은 시·군·구를 여러 해에 방문하면 각 연도에 한 번씩, 전체
							기간에는 한 번만 세요. 지도와 장소에 같은 지역을 기록해도 중복으로
							세지 않아요. 장소는 방문 날짜가 있는 곳만 한 번씩 세요.
						</li>
						<li>
							타임라인에서 숨긴 방문도 포함해요. 여행 묶음·검색·지도 필터는
							통계에 영향을 주지 않아요.
						</li>
						<li>
							장소의 지역은 현재 저장 위치로 계산해요. 위치를 수정하면 이전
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
