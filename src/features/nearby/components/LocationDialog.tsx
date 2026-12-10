'use client'

import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import Icon from '@components/Icon'
import Modal from '@components/Modal'
import { REGIONS } from '../model/catalog'
import type {
	Coordinate,
	LocationPoint,
	MapController,
	SavedLocation,
} from '../model/types'

type Props = {
	locations: SavedLocation[]
	activeId?: string
	storageAvailable: boolean
	storageLabel?: string
	readOnly?: boolean
	current: LocationPoint
	getMapCenter?: () => Coordinate
	findLocations?: MapController['findLocations']
	locating: boolean
	onLocate: () => void
	onChoose: (point: LocationPoint, savedId?: string) => void
	onSave: (
		location: SavedLocation,
		original?: SavedLocation | null,
	) => string | null | Promise<string | null>
	onRemove: (id: string) => void | string | null | Promise<string | null>
	onClose: () => void
}

export default function LocationDialog(props: Props) {
	const [form, setForm] = useState<{ id: string; editing: boolean } | null>(
		null,
	)
	const [point, setPoint] = useState<LocationPoint | null>(null)
	const [results, setResults] = useState<LocationPoint[]>([])
	const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>(
		'idle',
	)
	const [message, setMessage] = useState('')
	const [confirmDelete, setConfirmDelete] = useState(false)
	const pending = useRef<AbortController | null>(null)
	const original = useRef<SavedLocation | null>(null)
	const naming = useForm<{ name: string }>({ defaultValues: { name: '' } })
	const searching = useForm<{ query: string }>({ defaultValues: { query: '' } })
	useEffect(() => () => pending.current?.abort(), [])
	useEffect(() => {
		if (!form) return
		if (!form.editing && props.findLocations) searching.setFocus('query')
		else naming.setFocus('name')
	}, [form, naming.setFocus, searching.setFocus, props.findLocations])
	function cancelSearch() {
		pending.current?.abort()
		pending.current = null
		setStatus('idle')
		setResults([])
		setMessage('')
	}
	function start(name: string, existing?: SavedLocation) {
		original.current = existing ? { ...existing } : null
		cancelSearch()
		setConfirmDelete(false)
		naming.reset({ name })
		searching.reset({ query: '' })
		setPoint(existing || null)
		setForm({ id: existing?.id || crypto.randomUUID(), editing: !!existing })
	}
	function back() {
		cancelSearch()
		setForm(null)
	}
	async function search(query: string) {
		cancelSearch()
		setPoint(null)
		if (!props.findLocations) return
		const controller = new AbortController()
		pending.current = controller
		setStatus('loading')
		const timeout = setTimeout(() => controller.abort('timeout'), 12000)
		try {
			const points = await props.findLocations(query, controller.signal)
			if (controller.signal.aborted || pending.current !== controller) return
			setResults(points)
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
					? '검색 응답이 늦어지고 있어요. 다시 검색해주세요.'
					: error instanceof Error
						? error.message
						: '위치를 검색하지 못했어요. 다시 시도해주세요.',
			)
		} finally {
			clearTimeout(timeout)
		}
	}
	function pick(next: LocationPoint) {
		cancelSearch()
		searching.clearErrors('query')
		setPoint(next)
	}
	return (
		<Modal
			title='검색 지역 바꾸기'
			kicker='어디에서 찾을까요?'
			className='location-dialog'
			onClose={props.onClose}
			footer={
				props.storageLabel ||
				(props.storageAvailable
					? '저장한 위치는 이 브라우저에만 보관돼요.'
					: '기기에 저장할 수 없어 이번 방문에서만 유지돼요.')
			}
		>
			<div className='location-dialog-content'>
				{!form ? (
					<>
						<button
							className='region-locate'
							onClick={props.onLocate}
							disabled={props.locating}
						>
							<Icon name='locate' />
							{props.locating ? '현재 위치 확인 중…' : '현재 내 위치 사용'}
						</button>
						<div className='location-section-heading'>
							<h3>저장한 위치</h3>
							<button
								className='text-button'
								onClick={() => start('')}
								disabled={props.locations.length >= 20}
							>
								새 위치 저장
							</button>
						</div>
						<div className='saved-locations'>
							{props.locations.map(item => (
								<div className='saved-location-row' key={item.id}>
									<button
										className='saved-location-choose'
										aria-label={`${item.name} 위치에서 검색`}
										aria-pressed={props.activeId === item.id}
										onClick={() => props.onChoose(item, item.id)}
									>
										<span className='saved-location-icon'>
											<Icon name='pin' />
										</span>
										<span>
											<strong>{item.name}</strong>
											<small>{item.address || '지도에서 선택한 위치'}</small>
										</span>
									</button>
									<button
										className='text-button saved-location-edit'
										aria-label={`${item.name} 위치 편집`}
										onClick={() => start(item.name, item)}
									>
										편집
									</button>
								</div>
							))}
							{!props.locations.length && (
								<p className='location-help'>
									집이나 회사를 저장하면 다시 입력하지 않고 선택할 수 있어요.
								</p>
							)}
						</div>
						<div className='location-presets'>
							{['집', '회사']
								.filter(
									name => !props.locations.some(item => item.name === name),
								)
								.map(name => (
									<button
										key={name}
										onClick={() => start(name)}
										disabled={props.locations.length >= 20}
									>
										<Icon name='plus' />
										{name} 등록
									</button>
								))}
						</div>
						{props.locations.length >= 20 && (
							<p className='location-help'>
								위치는 최대 20개까지 저장할 수 있어요. 기존 위치를 편집하거나
								삭제해주세요.
							</p>
						)}
						<div className='location-section-heading'>
							<h3>다른 지역</h3>
						</div>
						<div className='region-grid'>
							{REGIONS.map(region => (
								<button
									key={region.name}
									className='region-item'
									onClick={() =>
										props.onChoose({ ...region, address: region.sub })
									}
								>
									{region.name}
									<span>{region.sub}</span>
								</button>
							))}
						</div>
					</>
				) : (
					<>
						<button className='location-back text-button' onClick={back}>
							<Icon name='chevron' />
							저장한 위치 목록으로
						</button>
						<h3 className='location-form-heading'>
							{form.editing ? '저장한 위치 편집' : '새 위치 저장'}
						</h3>
						<form
							className='location-search-form'
							role='search'
							onSubmit={searching.handleSubmit(({ query }) =>
								search(query.trim()),
							)}
						>
							<label htmlFor='location-query'>주소나 장소로 위치 찾기</label>
							<div className='location-search-input'>
								<Icon name='search' />
								<input
									id='location-query'
									type='search'
									placeholder='주소, 건물, 역 이름 검색'
									maxLength={100}
									autoComplete='off'
									enterKeyHint='search'
									disabled={!props.findLocations}
									aria-invalid={!!searching.formState.errors.query}
									{...searching.register('query', {
										required: '주소나 장소 이름을 입력해주세요.',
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
									disabled={!props.findLocations || status === 'loading'}
								>
									검색
								</button>
							</div>
						</form>
						{searching.formState.errors.query && (
							<p className='location-error' role='alert'>
								{searching.formState.errors.query.message}
							</p>
						)}
						{!props.findLocations && (
							<p className='location-help'>
								주소 검색을 사용할 수 없어요. 현재 검색 위치나 지도 중심을
								선택해주세요.
							</p>
						)}
						<div className='location-point-options'>
							<button onClick={() => pick(props.current)}>
								<Icon name='locate' />
								<span>
									현재 검색 위치 사용<small>{props.current.name}</small>
								</span>
							</button>
							<button
								disabled={!props.getMapCenter}
								onClick={() => {
									const center = props.getMapCenter?.()
									if (center)
										pick({ ...center, name: '현재 지도 중심', address: '' })
								}}
							>
								<Icon name='pin' />
								<span>
									현재 지도 중심 사용<small>지도의 가운데 지점</small>
								</span>
							</button>
						</div>
						{status === 'loading' && (
							<p className='location-help' role='status'>
								위치를 찾고 있어요…
							</p>
						)}
						{status === 'ready' && !results.length && (
							<p className='location-help' role='status'>
								검색 결과가 없어요. 도로명 주소나 다른 장소 이름을 입력해주세요.
							</p>
						)}
						{!!results.length && (
							<div className='location-candidates' aria-label='위치 검색 결과'>
								{results.map((item, index) => (
									<button
										key={`${item.lat}:${item.lng}:${index}`}
										onClick={() => pick(item)}
									>
										<Icon name='pin' />
										<span>
											<strong>{item.name}</strong>
											<small>{item.address}</small>
										</span>
										<span className='location-pick-label'>선택</span>
									</button>
								))}
							</div>
						)}
						{point && (
							<div className='location-picked' aria-label='저장할 위치'>
								<Icon name='pin' />
								<div>
									<strong>{point.name}</strong>
									<p>
										{point.address || '현재 지도의 가운데 지점을 저장해요.'}
									</p>
								</div>
							</div>
						)}
						<form
							className='location-name-form'
							onSubmit={naming.handleSubmit(async ({ name }) => {
								if (!point) return
								const error = await props.onSave(
									{
										...point,
										id: form.id,
										name,
									},
									original.current,
								)
								if (error) setMessage(error)
							})}
						>
							<label htmlFor='location-name'>위치 이름</label>
							<input
								id='location-name'
								placeholder='집, 회사, 부모님 댁'
								maxLength={20}
								autoComplete='off'
								aria-invalid={!!naming.formState.errors.name}
								{...naming.register('name', {
									required: '위치 이름을 입력해주세요.',
									validate: name =>
										!!name.trim() || '위치 이름을 입력해주세요.',
								})}
							/>
							{naming.formState.errors.name && (
								<p className='location-error' role='alert'>
									{naming.formState.errors.name.message}
								</p>
							)}
							{message && (
								<p className='location-error' role='alert'>
									{message}
								</p>
							)}
							<button
								className='location-save-button'
								type='submit'
								disabled={
									props.readOnly ||
									naming.formState.isSubmitting ||
									!point ||
									status === 'loading'
								}
							>
								저장하고 이 위치에서 검색
							</button>
						</form>
						{form.editing &&
							(!confirmDelete ? (
								<button
									className='text-button location-delete'
									onClick={() => setConfirmDelete(true)}
								>
									이 위치 삭제
								</button>
							) : (
								<div
									className='location-delete-confirm'
									role='group'
									aria-label='위치 삭제 확인'
								>
									<p>저장한 위치를 삭제할까요?</p>
									<button
										disabled={props.readOnly}
										onClick={async () => {
											const error = await props.onRemove(form.id)
											if (error) setMessage(error)
											else back()
										}}
									>
										삭제하기
									</button>
									<button onClick={() => setConfirmDelete(false)}>취소</button>
								</div>
							))}
					</>
				)}
			</div>
		</Modal>
	)
}
