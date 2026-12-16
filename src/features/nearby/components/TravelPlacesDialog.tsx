'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import Icon from '@components/Icon'
import Modal from '@components/Modal'
import type { LocationPoint, MapController } from '../model/types'
import {
	MAX_TRAVEL_PLACES,
	MAX_TRAVEL_PLACE_NOTE,
	MAX_TRAVEL_VISITS,
	todayTravelDate,
	isTravelDate,
	formatTravelVisitDate,
	sortedTravelVisits,
	EMPTY_TRAVEL_PLACE_FILTERS,
	UNMATCHED_TRAVEL_REGION,
	type TravelPlaceFilters,
	type TravelPlace,
	type TravelVisit,
} from '../model/travelPlaces'
import type { TravelIndex } from '../model/travel'
import type { TravelGroup } from '../model/travelGroups'
import { TRAVEL_WRITE_CONFLICT_MESSAGE } from '../model/travelCloud'

type SaveResult = string | null | Promise<string | null>
type LatestPlaceResult = { place: TravelPlace } | { error: string }
type LoadLatestPlace = (id: string) => Promise<LatestPlaceResult>

type Props = {
	travelGroups?: TravelGroup[]
	groupsReadOnly?: boolean
	initialGroupId?: string
	items: TravelPlace[]
	filteredItems: TravelPlace[]
	index: TravelIndex
	filters: TravelPlaceFilters
	regionsLoading: boolean
	regionsError: boolean
	onFiltersChange: (filters: TravelPlaceFilters) => void
	onShowResults: () => void
	initialId: string | null
	initialVisitId?: string
	readOnly: boolean
	warning: string
	accountStorage?: boolean
	onRetrySync?: () => void
	onLoadLatest?: LoadLatestPlace
	timelineDefault: boolean
	onTimelineDefaultChange: (checked: boolean) => void
	findLocations?: MapController['findLocations']
	onSave: (
		place: TravelPlace,
		initialVisit?: TravelVisit,
		original?: TravelPlace | null,
		groupId?: string,
	) => SaveResult
	onRemove: (id: string) => SaveResult
	onSaveVisit: (
		placeId: string,
		visit: TravelVisit,
		original?: TravelVisit | null,
	) => SaveResult
	onRemoveVisit: (placeId: string, visitId: string) => SaveResult
	onShowMap: (id: string) => void
	onClose: () => void
}

export default function TravelPlacesDialog(props: Props) {
	const [view, setView] = useState<'list' | 'detail' | 'edit' | 'visit'>(
		props.initialVisitId ? 'visit' : props.initialId ? 'detail' : 'list',
	)
	const [id, setId] = useState(props.initialId)
	const [visitId, setVisitId] = useState<string | undefined>(
		props.initialVisitId,
	)
	const [deleteVisitId, setDeleteVisitId] = useState<string | null>(null)
	const [confirmDelete, setConfirmDelete] = useState(false)
	const [message, setMessage] = useState('')
	const [copied, setCopied] = useState('')
	const item = props.items.find(place => place.id === id)
	const lastItem = useRef(item)
	useEffect(() => {
		if (item) lastItem.current = item
	}, [item])
	// An explicit refresh may reveal a remote deletion. Keep the open editor
	// mounted so its draft and fixed original are not lost in that case.
	const editorItem =
		item || (lastItem.current?.id === id ? lastItem.current : undefined)
	const visit = editorItem?.visits?.find(v => v.id === visitId)
	const title =
		view === 'visit'
			? visit
				? '방문 기록 수정'
				: '방문 기록 추가'
			: view === 'edit'
				? item
					? '장소 기록 수정'
					: '주소·메모 추가'
				: view === 'detail' && item
					? item.name
					: '기록한 장소'
	return (
		<Modal
			title={title}
			kicker='나의 여행 지도'
			className='travel-places-dialog place-details-dialog'
			onClose={props.onClose}
			footer={
				props.accountStorage
					? '장소와 방문 기록을 내 계정에 저장해요.'
					: '장소와 방문 기록은 이 브라우저에만 보관돼요.'
			}
		>
			<div className='location-dialog-content travel-places-content'>
				{props.warning && (
					<div className='travel-warning' role='status'>
						<p>{props.warning}</p>
						{props.onRetrySync && (
							<button
								type='button'
								className='text-button'
								onClick={props.onRetrySync}
							>
								동기화 다시 시도
							</button>
						)}
					</div>
				)}
				{view === 'visit' && editorItem ? (
					<TravelVisitEditor
						key={visitId || 'new-visit'}
						place={editorItem}
						initial={visit}
						readOnly={props.readOnly}
						onSave={async (value, original) => {
							const error = await props.onSaveVisit(
								editorItem.id,
								value,
								original,
							)
							if (!error) {
								setView('detail')
								setVisitId(undefined)
							}
							return error
						}}
						onLoadLatest={props.onLoadLatest}
						onBack={() => setView('detail')}
					/>
				) : view === 'edit' ? (
					<TravelPlaceEditor
						key={id || 'new'}
						initial={editorItem}
						travelGroups={props.travelGroups}
						groupsReadOnly={props.groupsReadOnly}
						initialGroupId={props.initialGroupId}
						findLocations={props.findLocations}
						readOnly={props.readOnly}
						onSave={props.onSave}
						onLoadLatest={props.onLoadLatest}
						timelineDefault={props.timelineDefault}
						onTimelineDefaultChange={props.onTimelineDefaultChange}
						onBack={() => setView(item ? 'detail' : 'list')}
					/>
				) : view === 'detail' && item ? (
					<>
						<button
							className='text-button travel-entry-back'
							onClick={() => {
								setView('list')
								setConfirmDelete(false)
								setMessage('')
							}}
						>
							<Icon name='chevron' />
							장소 목록
						</button>
						<p className='saved-place-notice'>직접 기록한 여행 장소예요.</p>
						<dl className='place-details-info'>
							<div>
								<dt>
									<Icon name='pin' />
									주소
								</dt>
								<dd>
									<p className='place-details-address'>{item.address}</p>
									<button
										className='place-details-copy'
										onClick={async () => {
											try {
												await navigator.clipboard.writeText(item.address)
												setCopied('주소를 복사했어요.')
											} catch {
												setCopied('주소를 길게 누르거나 선택해 복사해주세요.')
											}
										}}
									>
										주소 복사
									</button>
									<p className='place-details-copy-status' role='status'>
										{copied}
									</p>
								</dd>
							</div>
						</dl>
						{item.note.trim() && (
							<section
								className='travel-entry-note'
								aria-label='여행 장소 메모'
							>
								<h3>내 메모</h3>
								<p>{item.note}</p>
							</section>
						)}
						<button
							className='travel-entry-secondary travel-add-visit'
							disabled={
								props.readOnly ||
								(item.visits?.length || 0) >= MAX_TRAVEL_VISITS
							}
							onClick={() => {
								setVisitId(undefined)
								setView('visit')
							}}
						>
							<Icon name='plus' /> 방문 기록 추가
						</button>
						{!!item.visits?.length && (
							<section className='travel-visit-history' aria-label='방문 기록'>
								<h3>
									방문 기록 <span>{item.visits.length}회</span>
								</h3>
								<ul>
									{sortedTravelVisits(item).map(visit => (
										<li key={visit.id}>
											<time dateTime={visit.date}>
												{formatTravelVisitDate(visit.date)}
											</time>
											{visit.note && <p>{visit.note}</p>}
											{visit.inTimeline === false && (
												<span className='travel-visit-visibility'>
													타임라인에서 숨김
												</span>
											)}
											{deleteVisitId === visit.id ? (
												<div
													className='location-delete-confirm'
													role='group'
													aria-label='방문 기록 삭제 확인'
												>
													<p>이 방문 기록만 삭제할까요?</p>
													<button
														disabled={props.readOnly}
														onClick={async () => {
															const error = await props.onRemoveVisit(
																item.id,
																visit.id,
															)
															if (error) setMessage(error)
															else setDeleteVisitId(null)
														}}
													>
														방문 기록 삭제하기
													</button>
													<button onClick={() => setDeleteVisitId(null)}>
														취소
													</button>
												</div>
											) : (
												<div className='travel-visit-actions'>
													<button
														className='text-button'
														disabled={props.readOnly}
														aria-label={`${visit.date} 방문 기록 수정`}
														onClick={() => {
															setVisitId(visit.id)
															setView('visit')
														}}
													>
														수정
													</button>
													<button
														className='text-button location-delete'
														disabled={props.readOnly}
														aria-label={`${visit.date} 방문 기록 삭제`}
														onClick={() => setDeleteVisitId(visit.id)}
													>
														삭제
													</button>
												</div>
											)}
										</li>
									))}
								</ul>
							</section>
						)}
						<div className='travel-entry-actions'>
							<button
								className='location-save-button'
								onClick={() => props.onShowMap(item.id)}
							>
								<Icon name='pin' />
								지도에서 보기
							</button>
							<button
								className='travel-entry-secondary'
								disabled={props.readOnly}
								onClick={() => setView('edit')}
							>
								주소·메모 수정
							</button>
						</div>
						{!confirmDelete ? (
							<button
								className='text-button location-delete'
								disabled={props.readOnly}
								onClick={() => setConfirmDelete(true)}
							>
								이 장소 기록 삭제
							</button>
						) : (
							<div
								className='location-delete-confirm'
								role='group'
								aria-label='여행 장소 삭제 확인'
							>
								<p>이 장소와 연결된 메모·방문 기록을 모두 삭제할까요?</p>
								<button
									disabled={props.readOnly}
									onClick={async () => {
										const error = await props.onRemove(item.id)
										if (error) setMessage(error)
										else {
											setView('list')
											setId(null)
											setConfirmDelete(false)
										}
									}}
								>
									삭제하기
								</button>
								<button onClick={() => setConfirmDelete(false)}>취소</button>
							</div>
						)}
						{message && (
							<p className='location-error' role='alert'>
								{message}
							</p>
						)}
					</>
				) : (
					<>
						<div className='travel-places-toolbar'>
							<h3>
								저장한 장소 <span>{props.items.length}곳</span>
							</h3>
							<button
								className='text-button travel-add-place'
								aria-label='주소·메모 추가'
								disabled={
									props.readOnly || props.items.length >= MAX_TRAVEL_PLACES
								}
								onClick={() => {
									setId(null)
									setView('edit')
								}}
							>
								<Icon name='plus' />
								장소 추가
							</button>
						</div>
						<TravelPlaceSearch {...props} />
						{props.filteredItems.length ? (
							<ul className='travel-place-list'>
								{props.filteredItems.map(place => (
									<li key={place.id}>
										<button
											onClick={() => {
												setId(place.id)
												setView('detail')
												setCopied('')
												setMessage('')
											}}
											aria-label={`${place.name} 여행 장소 상세 보기`}
										>
											<Icon name='pin' />
											<span>
												<strong>{place.name}</strong>
												<small>{place.address}</small>
												{place.note && (
													<span className='travel-place-note-preview'>
														{place.note}
													</span>
												)}
											</span>
											<Icon name='chevron' />
										</button>
									</li>
								))}
							</ul>
						) : (
							<p className='travel-places-empty'>
								{props.items.length
									? '조건에 맞는 장소가 없어요. 검색어나 지역을 바꿔보세요.'
									: '아직 기록한 장소가 없어요. 주소를 검색하고 첫 메모를 남겨보세요.'}
							</p>
						)}
					</>
				)}
			</div>
		</Modal>
	)
}

type SearchProps = Pick<
	Props,
	| 'items'
	| 'filteredItems'
	| 'index'
	| 'filters'
	| 'regionsLoading'
	| 'regionsError'
	| 'onFiltersChange'
	| 'onShowResults'
>

export function TravelPlaceSearch(props: SearchProps) {
	const inputId = useId()
	const form = useForm<TravelPlaceFilters>({ defaultValues: props.filters })
	useEffect(() => {
		const current = form.getValues()
		if (
			current.query !== props.filters.query ||
			current.provinceId !== props.filters.provinceId ||
			current.districtId !== props.filters.districtId
		)
			form.reset(props.filters)
	}, [props.filters, form])
	const provinces = props.index.children.get(null) || []
	const districts = props.index.children.get(props.filters.provinceId) || []
	const active = !!(
		props.filters.query.trim() ||
		props.filters.provinceId ||
		props.filters.districtId
	)
	return (
		<form
			className='travel-place-search'
			role='search'
			aria-label='저장한 여행 장소 검색·필터'
			onSubmit={form.handleSubmit(props.onShowResults)}
		>
			<label htmlFor={`${inputId}-query`}>저장한 장소 검색</label>
			<div className='location-search-input'>
				<Icon name='search' />
				<input
					id={`${inputId}-query`}
					type='search'
					placeholder='이름·주소·메모 검색'
					maxLength={100}
					autoComplete='off'
					enterKeyHint='search'
					{...form.register('query', {
						onChange: event =>
							props.onFiltersChange({
								...props.filters,
								query: event.target.value,
							}),
					})}
				/>
			</div>
			<div className='travel-place-region-filters'>
				<label htmlFor={`${inputId}-province`}>
					시·도
					<select
						id={`${inputId}-province`}
						{...form.register('provinceId', {
							onChange: event =>
								props.onFiltersChange({
									...props.filters,
									provinceId: event.target.value,
									districtId: '',
								}),
						})}
					>
						<option value=''>전체 지역</option>
						{provinces.map(region => (
							<option key={region.id} value={region.id}>
								{region.name}
							</option>
						))}
						<option value={UNMATCHED_TRAVEL_REGION}>지역 미확인</option>
					</select>
				</label>
				<label htmlFor={`${inputId}-district`}>
					시·군·구
					<select
						id={`${inputId}-district`}
						disabled={!districts.length}
						{...form.register('districtId', {
							onChange: event =>
								props.onFiltersChange({
									...props.filters,
									districtId: event.target.value,
								}),
						})}
					>
						<option value=''>전체 시·군·구</option>
						{districts.map(region => (
							<option key={region.id} value={region.id}>
								{region.name}
							</option>
						))}
					</select>
				</label>
			</div>
			<div className='travel-place-search-status'>
				<p role='status'>
					검색 결과 <strong>{props.filteredItems.length}곳</strong> / 전체{' '}
					{props.items.length}곳
				</p>
				<button
					type='button'
					className='text-button'
					disabled={!active}
					onClick={() => props.onFiltersChange(EMPTY_TRAVEL_PLACE_FILTERS)}
				>
					초기화
				</button>
			</div>
			{(props.regionsLoading || props.regionsError) && (
				<p className='location-help' role='status'>
					{props.regionsLoading
						? '지역 정보를 확인 중이에요. 확인된 장소부터 지역 필터에 반영돼요.'
						: '일부 지역 정보를 확인하지 못했어요. 지역 미확인에서도 장소를 볼 수 있어요.'}
				</p>
			)}
			<button
				className='location-save-button'
				type='submit'
				disabled={!props.filteredItems.length}
			>
				지도에서 {props.filteredItems.length}곳 보기
			</button>
		</form>
	)
}

function TravelConflictReview<T>({
	onLoad,
	onUseLatest,
	render,
	disabled,
}: {
	onLoad: () => Promise<{ value: T } | { error: string }>
	onUseLatest: (value: T) => void
	render: (value: T) => ReactNode
	disabled: boolean
}) {
	const [latest, setLatest] = useState<T | null>(null)
	const [loading, setLoading] = useState(false)
	const [message, setMessage] = useState('')
	return (
		<div
			className='travel-warning'
			role='region'
			aria-label='다른 기기의 최신 기록'
		>
			<p>입력은 그대로 두고 다른 기기의 최신 내용을 먼저 확인하세요.</p>
			<button
				type='button'
				className='text-button'
				disabled={loading || disabled}
				onClick={async () => {
					setLoading(true)
					setMessage('')
					try {
						const result = await onLoad()
						if ('error' in result) {
							setLatest(null)
							setMessage(result.error)
						} else setLatest(result.value)
					} catch {
						setMessage(
							'최신 기록을 불러오지 못했어요. 입력을 유지했으니 다시 시도해주세요.',
						)
					} finally {
						setLoading(false)
					}
				}}
			>
				{loading ? '최신 기록 확인 중…' : '최신 기록 확인'}
			</button>
			{message && (
				<p className='location-error' role='alert'>
					{message}
				</p>
			)}
			{latest && (
				<>
					{render(latest)}
					<p>
						아래 버튼을 누르면 현재 입력이 최신 내용으로 초기화돼요. 확인한
						내용을 기준으로 다시 수정할 수 있어요.
					</p>
					<button
						type='button'
						className='text-button'
						disabled={loading || disabled}
						onClick={() => onUseLatest(latest)}
					>
						최신 내용으로 다시 작성 (현재 입력 초기화)
					</button>
				</>
			)}
		</div>
	)
}

function TravelVisitEditor({
	place,
	initial,
	readOnly,
	onSave,
	onLoadLatest,
	onBack,
}: {
	place: TravelPlace
	initial?: TravelVisit
	readOnly: boolean
	onSave: (visit: TravelVisit, original: TravelVisit | null) => SaveResult
	onLoadLatest?: LoadLatestPlace
	onBack: () => void
}) {
	const original = useRef(initial ?? null)
	const [id] = useState(() => initial?.id || crypto.randomUUID())
	const [message, setMessage] = useState('')
	const inputId = useId()
	const today = todayTravelDate()
	const form = useForm<{ date: string; note: string; inTimeline: boolean }>({
		defaultValues: {
			date: initial?.date || '',
			note: initial?.note || '',
			inTimeline: initial?.inTimeline !== false,
		},
	})
	return (
		<form
			className='travel-visit-editor'
			noValidate
			onSubmit={form.handleSubmit(async value => {
				setMessage((await onSave({ ...value, id }, original.current)) || '')
			})}
		>
			<button
				type='button'
				className='text-button travel-entry-back'
				onClick={onBack}
			>
				<Icon name='chevron' />
				장소 상세
			</button>
			<p className='travel-visit-place-name'>{place.name}</p>
			<label htmlFor={`${inputId}-date`}>방문 날짜</label>
			<div className='travel-visit-date-input'>
				<input
					id={`${inputId}-date`}
					type='date'
					max={today}
					aria-invalid={!!form.formState.errors.date}
					aria-describedby={
						form.formState.errors.date ? `${inputId}-date-error` : undefined
					}
					{...form.register('date', {
						required: '방문 날짜를 선택해주세요.',
						validate: date =>
							(isTravelDate(date) && date <= todayTravelDate()) ||
							'오늘 또는 이전 날짜를 선택해주세요.',
					})}
				/>
				<button
					type='button'
					className='travel-entry-secondary'
					onClick={() =>
						form.setValue('date', todayTravelDate(), {
							shouldValidate: true,
							shouldDirty: true,
						})
					}
				>
					오늘
				</button>
			</div>
			{form.formState.errors.date && (
				<p className='location-error' id={`${inputId}-date-error`} role='alert'>
					{form.formState.errors.date.message}
				</p>
			)}
			<label className='travel-timeline-choice'>
				<input
					type='checkbox'
					disabled={readOnly || form.formState.isSubmitting}
					{...form.register('inTimeline')}
				/>
				<span>타임라인에 추가</span>
			</label>
			<label htmlFor={`${inputId}-note`}>이번 방문 메모 (선택)</label>
			<textarea
				id={`${inputId}-note`}
				rows={4}
				maxLength={MAX_TRAVEL_PLACE_NOTE}
				placeholder='이번에 기억하고 싶은 일을 남겨보세요.'
				disabled={readOnly || form.formState.isSubmitting}
				{...form.register('note', { maxLength: MAX_TRAVEL_PLACE_NOTE })}
			/>
			{message && (
				<p className='location-error' role='alert'>
					{message}
				</p>
			)}
			{message === TRAVEL_WRITE_CONFLICT_MESSAGE && onLoadLatest && (
				<TravelConflictReview<TravelVisit>
					disabled={form.formState.isSubmitting}
					onLoad={async () => {
						const result = await onLoadLatest(place.id)
						if ('error' in result) return result
						const latest = result.place.visits?.find(visit => visit.id === id)
						return latest
							? { value: latest }
							: {
									error:
										'다른 기기에서 방문 기록이 삭제됐어요. 현재 입력은 유지돼요.',
								}
					}}
					onUseLatest={latest => {
						original.current = structuredClone(latest)
						form.reset({
							date: latest.date,
							note: latest.note,
							inTimeline: latest.inTimeline !== false,
						})
						setMessage('')
					}}
					render={latest => (
						<dl className='place-details-info'>
							<div>
								<dt>방문 날짜</dt>
								<dd>{formatTravelVisitDate(latest.date)}</dd>
							</div>
							{latest.note && (
								<div>
									<dt>방문 메모</dt>
									<dd>{latest.note}</dd>
								</div>
							)}
							<div>
								<dt>타임라인</dt>
								<dd>{latest.inTimeline !== false ? '표시' : '숨김'}</dd>
							</div>
						</dl>
					)}
				/>
			)}
			<button
				type='submit'
				className='location-save-button'
				disabled={readOnly || form.formState.isSubmitting}
			>
				{original.current ? '방문 기록 수정' : '방문 기록 저장'}
			</button>
		</form>
	)
}

function TravelPlaceEditor({
	initial,
	travelGroups = [],
	groupsReadOnly = false,
	initialGroupId,
	findLocations,
	readOnly,
	onSave,
	onLoadLatest,
	onBack,
	timelineDefault,
	onTimelineDefaultChange,
}: {
	travelGroups?: TravelGroup[]
	groupsReadOnly?: boolean
	initialGroupId?: string
	initial?: TravelPlace
	findLocations?: MapController['findLocations']
	readOnly: boolean
	onSave: Props['onSave']
	onLoadLatest?: LoadLatestPlace
	onBack: () => void
	timelineDefault: boolean
	onTimelineDefaultChange: Props['onTimelineDefaultChange']
}) {
	const original = useRef(initial ?? null)
	const [id] = useState(() => initial?.id || crypto.randomUUID())
	const [firstVisitId] = useState(() => crypto.randomUUID())
	const [point, setPoint] = useState<LocationPoint | null>(initial || null)
	const [results, setResults] = useState<LocationPoint[]>([])
	const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>(
		'idle',
	)
	const [message, setMessage] = useState('')
	const pending = useRef<AbortController | null>(null)
	const searching = useForm({
		defaultValues: { query: initial?.address || '' },
	})
	const form = useForm({
		defaultValues: {
			name: initial?.name || '',
			groupId: initialGroupId || '',
			note: initial?.note || '',
			date: '',
			inTimeline: timelineDefault,
		},
	})
	const note = form.watch('note')
	const date = form.watch('date')
	useEffect(() => {
		if (!initial && !form.getFieldState('inTimeline').isDirty)
			form.setValue('inTimeline', timelineDefault)
	}, [timelineDefault, initial, form])
	useEffect(() => () => pending.current?.abort(), [])
	function cancelSearch() {
		pending.current?.abort()
		pending.current = null
		setResults([])
		setStatus('idle')
		setMessage('')
	}
	async function search(query: string) {
		cancelSearch()
		setPoint(null)
		if (!findLocations || readOnly) return
		const controller = new AbortController()
		pending.current = controller
		setStatus('loading')
		const timeout = setTimeout(() => controller.abort('timeout'), 12000)
		try {
			const points = await findLocations(query.trim(), controller.signal)
			if (controller.signal.aborted || pending.current !== controller) return
			setResults(points.filter(candidate => !!candidate.address))
			setStatus('ready')
		} catch (error) {
			if (
				pending.current !== controller ||
				(controller.signal.aborted && controller.signal.reason !== 'timeout')
			)
				return
			setStatus('error')
			setMessage(
				controller.signal.reason === 'timeout'
					? '주소 검색 응답이 늦어요. 다시 검색해주세요.'
					: error instanceof Error
						? error.message
						: '주소를 찾지 못했어요. 다시 시도해주세요.',
			)
		} finally {
			clearTimeout(timeout)
		}
	}
	return (
		<>
			<button className='text-button travel-entry-back' onClick={onBack}>
				<Icon name='chevron' />
				{initial ? '상세 정보로' : '장소 목록으로'}
			</button>
			<form
				className='location-search-form'
				role='search'
				onSubmit={searching.handleSubmit(({ query }) => search(query))}
			>
				<label htmlFor='travel-place-query'>주소 검색</label>
				<div className='location-search-input'>
					<Icon name='search' />
					<input
						id='travel-place-query'
						type='search'
						autoFocus={!initial}
						placeholder='주소나 장소 이름을 입력하세요'
						maxLength={100}
						enterKeyHint='search'
						autoComplete='off'
						disabled={!findLocations || readOnly}
						aria-invalid={!!searching.formState.errors.query}
						{...searching.register('query', {
							validate: value =>
								!!value.trim() || '주소나 장소 이름을 입력해주세요.',
							onChange: () => {
								cancelSearch()
								setPoint(null)
							},
						})}
					/>
					<button
						type='submit'
						disabled={!findLocations || readOnly || status === 'loading'}
					>
						검색
					</button>
				</div>
				{searching.formState.errors.query && (
					<p className='location-error' role='alert'>
						{searching.formState.errors.query.message}
					</p>
				)}
			</form>
			{!findLocations && (
				<p className='location-help'>
					주소 검색을 사용할 수 없어요. 카카오 지도가 준비된 뒤 다시 열어주세요.
					기존 기록은 계속 볼 수 있어요.
				</p>
			)}
			{status === 'loading' && (
				<p className='location-help' role='status'>
					주소를 찾고 있어요…
				</p>
			)}
			{status === 'ready' && !results.length && (
				<p className='location-help' role='status'>
					검색 결과가 없어요. 도로명 주소나 다른 장소 이름으로 검색해주세요.
				</p>
			)}
			{!!results.length && (
				<div
					className='location-candidates'
					aria-label='여행 장소 주소 검색 결과'
				>
					{results.map((candidate, index) => (
						<button
							key={`${candidate.lat}:${candidate.lng}:${index}`}
							onClick={() => {
								cancelSearch()
								setPoint(candidate)
								if (!form.getValues('name').trim())
									form.setValue('name', candidate.name.slice(0, 80))
							}}
						>
							<Icon name='pin' />
							<span>
								<strong>{candidate.name}</strong>
								<small>{candidate.address}</small>
							</span>
							<span className='location-pick-label'>선택</span>
						</button>
					))}
				</div>
			)}
			{point && (
				<div className='location-picked' aria-label='기록할 주소'>
					<Icon name='pin' />
					<div>
						<strong>{point.name}</strong>
						<p>{point.address}</p>
					</div>
				</div>
			)}
			<form
				className='location-name-form travel-entry-form'
				noValidate
				onSubmit={form.handleSubmit(
					async ({ name, note, date, inTimeline, groupId }) => {
						if (!point || readOnly) return
						const error = await onSave(
							{
								...point,
								id,
								name: name.trim() || point.name.slice(0, 80),
								note,
							},
							!initial && date
								? { id: firstVisitId, date, note: '', inTimeline }
								: undefined,
							original.current,
							!initial ? groupId || undefined : undefined,
						)
						if (error) setMessage(error)
					},
				)}
			>
				{!initial && travelGroups.length > 0 && (
					<div className='travel-new-place-group'>
						<label htmlFor='travel-place-group'>여행 묶음</label>
						<select
							id='travel-place-group'
							disabled={readOnly || form.formState.isSubmitting}
							{...form.register('groupId')}
						>
							<option value=''>묶지 않음</option>
							{travelGroups.map(group => (
								<option
									key={group.id}
									value={group.id}
									disabled={groupsReadOnly}
								>
									{group.name}
								</option>
							))}
						</select>
						{groupsReadOnly && (
							<p className='travel-group-help'>
								묶음 연결을 사용할 수 없어요. ‘묶지 않음’을 선택하면 장소만
								저장할 수 있어요.
							</p>
						)}
					</div>
				)}
				<label htmlFor='travel-place-name'>
					장소 이름 <span className='travel-field-optional'>(선택)</span>
				</label>
				<input
					id='travel-place-name'
					autoFocus={!!initial}
					maxLength={80}
					placeholder='비워두면 검색한 장소 이름을 사용해요'
					disabled={readOnly || form.formState.isSubmitting}
					{...form.register('name', { maxLength: 80 })}
				/>
				{!initial && (
					<>
						<label htmlFor='travel-place-date'>
							방문 날짜 <span className='travel-field-optional'>(선택)</span>
						</label>
						<div className='travel-visit-date-input'>
							<input
								id='travel-place-date'
								type='date'
								max={todayTravelDate()}
								disabled={readOnly || form.formState.isSubmitting}
								aria-invalid={!!form.formState.errors.date}
								aria-describedby={
									form.formState.errors.date
										? 'travel-place-date-error'
										: undefined
								}
								{...form.register('date', {
									validate: value =>
										!value ||
										(isTravelDate(value) && value <= todayTravelDate()) ||
										'오늘 또는 이전 날짜를 선택해주세요.',
								})}
							/>
							<button
								type='button'
								className='travel-entry-secondary'
								disabled={readOnly || form.formState.isSubmitting}
								onClick={() =>
									form.setValue('date', todayTravelDate(), {
										shouldValidate: true,
										shouldDirty: true,
									})
								}
							>
								오늘
							</button>
							<button
								type='button'
								className='text-button'
								disabled={readOnly || !date}
								onClick={() =>
									form.setValue('date', '', {
										shouldValidate: true,
										shouldDirty: true,
									})
								}
							>
								날짜 지우기
							</button>
						</div>
						{form.formState.errors.date && (
							<p
								className='location-error'
								id='travel-place-date-error'
								role='alert'
							>
								{form.formState.errors.date.message}
							</p>
						)}
						<label className='travel-timeline-choice'>
							<input
								type='checkbox'
								disabled={readOnly || !date}
								aria-describedby='travel-place-timeline-help'
								{...form.register('inTimeline', {
									onChange: event =>
										onTimelineDefaultChange(event.target.checked),
								})}
							/>
							<span>타임라인에 추가</span>
						</label>
						<p id='travel-place-timeline-help' className='location-help'>
							{date
								? '마지막 체크 상태를 다음 장소 추가에도 사용해요.'
								: '방문 날짜를 선택하면 사용할 수 있어요. 마지막 체크 상태는 유지돼요.'}
						</p>
					</>
				)}
				<label htmlFor='travel-place-note'>
					내 메모 <span className='travel-field-optional'>(선택)</span>
				</label>
				<textarea
					id='travel-place-note'
					rows={5}
					maxLength={MAX_TRAVEL_PLACE_NOTE}
					placeholder='방문했을 때 기억하고 싶은 내용을 남겨보세요.'
					disabled={readOnly || form.formState.isSubmitting}
					{...form.register('note', { maxLength: MAX_TRAVEL_PLACE_NOTE })}
				/>
				<p className='travel-entry-note-count'>
					{note.length.toLocaleString()} / 1,000
				</p>
				{!point && (
					<p className='location-help'>
						검색 결과에서 정확한 주소를 선택해주세요.
					</p>
				)}
				{message && (
					<p className='location-error' role='alert'>
						{message}
					</p>
				)}
				{message === TRAVEL_WRITE_CONFLICT_MESSAGE && onLoadLatest && (
					<TravelConflictReview<TravelPlace>
						disabled={form.formState.isSubmitting}
						onLoad={async () => {
							const result = await onLoadLatest(id)
							return 'error' in result ? result : { value: result.place }
						}}
						onUseLatest={latest => {
							original.current = structuredClone(latest)
							cancelSearch()
							setPoint(latest)
							searching.reset({ query: latest.address })
							form.reset({
								name: latest.name,
								note: latest.note,
								date: '',
								inTimeline: timelineDefault,
							})
						}}
						render={latest => (
							<dl className='place-details-info'>
								<div>
									<dt>장소 이름</dt>
									<dd>{latest.name}</dd>
								</div>
								<div>
									<dt>주소</dt>
									<dd>{latest.address}</dd>
								</div>
								{latest.note && (
									<div>
										<dt>메모</dt>
										<dd>{latest.note}</dd>
									</div>
								)}
							</dl>
						)}
					/>
				)}
				<button
					type='submit'
					className='location-save-button'
					disabled={
						!point ||
						readOnly ||
						status === 'loading' ||
						form.formState.isSubmitting
					}
				>
					저장하고 지도에서 보기
				</button>
			</form>
		</>
	)
}
