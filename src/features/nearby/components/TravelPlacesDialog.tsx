'use client'

import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import Icon from '@components/Icon'
import Modal from '@components/Modal'
import type { LocationPoint, MapController } from '../model/types'
import {
	MAX_TRAVEL_PLACES,
	MAX_TRAVEL_PLACE_NOTE,
	type TravelPlace,
} from '../model/travelPlaces'

type Props = {
	items: TravelPlace[]
	initialId: string | null
	readOnly: boolean
	warning: string
	findLocations?: MapController['findLocations']
	onSave: (place: TravelPlace) => string | null
	onRemove: (id: string) => string | null
	onShowMap: (id: string) => void
	onClose: () => void
}

export default function TravelPlacesDialog(props: Props) {
	const [view, setView] = useState<'list' | 'detail' | 'edit'>(
		props.initialId ? 'detail' : 'list',
	)
	const [id, setId] = useState(props.initialId)
	const [confirmDelete, setConfirmDelete] = useState(false)
	const [message, setMessage] = useState('')
	const [copied, setCopied] = useState('')
	const item = props.items.find(place => place.id === id)
	const title =
		view === 'edit'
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
			footer='주소와 메모는 이 브라우저에만 보관돼요.'
		>
			<div className='location-dialog-content travel-places-content'>
				{props.warning && (
					<p className='travel-warning' role='status'>
						{props.warning}
					</p>
				)}
				{view === 'edit' ? (
					<TravelPlaceEditor
						key={id || 'new'}
						initial={item}
						findLocations={props.findLocations}
						readOnly={props.readOnly}
						onSave={props.onSave}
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
						<section className='travel-entry-note' aria-label='여행 장소 메모'>
							<h3>내 메모</h3>
							<p>{item.note || '아직 남긴 메모가 없어요.'}</p>
						</section>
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
								<p>이 장소의 주소와 메모를 삭제할까요?</p>
								<button
									onClick={() => {
										const error = props.onRemove(item.id)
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
						<p className='travel-places-intro'>
							기억하고 싶은 장소에 주소와 메모를 남겨보세요. 지도 마커를 누르면
							기록을 다시 볼 수 있어요.
						</p>
						<button
							className='location-save-button'
							disabled={
								props.readOnly || props.items.length >= MAX_TRAVEL_PLACES
							}
							onClick={() => {
								setId(null)
								setView('edit')
							}}
						>
							<Icon name='plus' />
							주소·메모 추가
						</button>
						<div className='location-section-heading'>
							<h3>저장한 장소</h3>
							<span>
								{props.items.length} / {MAX_TRAVEL_PLACES}
							</span>
						</div>
						{props.items.length ? (
							<ul className='travel-place-list'>
								{props.items.map(place => (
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
								아직 기록한 장소가 없어요.
								<br />
								주소를 검색하고 첫 메모를 남겨보세요.
							</p>
						)}
					</>
				)}
			</div>
		</Modal>
	)
}

function TravelPlaceEditor({
	initial,
	findLocations,
	readOnly,
	onSave,
	onBack,
}: {
	initial?: TravelPlace
	findLocations?: MapController['findLocations']
	readOnly: boolean
	onSave: Props['onSave']
	onBack: () => void
}) {
	const [id] = useState(() => initial?.id || crypto.randomUUID())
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
		defaultValues: { name: initial?.name || '', note: initial?.note || '' },
	})
	const note = form.watch('note')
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
				onSubmit={form.handleSubmit(({ name, note }) => {
					if (!point || readOnly) return
					const error = onSave({
						...point,
						id,
						name: name.trim() || point.name.slice(0, 80),
						note,
					})
					if (error) setMessage(error)
				})}
			>
				<label htmlFor='travel-place-name'>
					장소 이름 <span className='travel-field-optional'>(선택)</span>
				</label>
				<input
					id='travel-place-name'
					autoFocus={!!initial}
					maxLength={80}
					placeholder='비워두면 검색한 장소 이름을 사용해요'
					disabled={readOnly}
					{...form.register('name', { maxLength: 80 })}
				/>
				<label htmlFor='travel-place-note'>
					내 메모 <span className='travel-field-optional'>(선택)</span>
				</label>
				<textarea
					id='travel-place-note'
					rows={5}
					maxLength={MAX_TRAVEL_PLACE_NOTE}
					placeholder='방문했을 때 기억하고 싶은 내용을 남겨보세요.'
					disabled={readOnly}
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
				<button
					type='submit'
					className='location-save-button'
					disabled={!point || readOnly || status === 'loading'}
				>
					저장하고 지도에서 보기
				</button>
			</form>
		</>
	)
}
