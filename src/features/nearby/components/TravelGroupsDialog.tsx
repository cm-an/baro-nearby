'use client'

import { useId, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import Modal from '@components/Modal'
import Icon from '@components/Icon'
import {
	isTravelDate,
	todayTravelDate,
	type TravelPlace,
} from '../model/travelPlaces'
import {
	MAX_TRAVEL_GROUPS,
	MAX_TRAVEL_GROUP_NAME,
	type TravelGroup,
} from '../model/travelGroups'

export function TravelGroupSelect({
	items,
	selectedId,
	ready,
	onSelect,
}: {
	items: TravelGroup[]
	selectedId: string | null
	ready: boolean
	onSelect: (id: string | null) => void
}) {
	const inputId = useId()
	return (
		<div className='travel-group-select'>
			<label htmlFor={inputId}>여행 묶음</label>
			<select
				id={inputId}
				aria-label='여행 묶음 선택'
				value={selectedId || ''}
				disabled={!ready}
				onChange={event => onSelect(event.target.value || null)}
			>
				<option value=''>전체 여행</option>
				{items.map(group => (
					<option key={group.id} value={group.id}>
						{group.name}
					</option>
				))}
			</select>
		</div>
	)
}

type Props = {
	items: TravelGroup[]
	places: TravelPlace[]
	selectedId: string | null
	ready: boolean
	readOnly: boolean
	warning: string
	accountStorage: boolean
	onSelect: (id: string | null, savedGroup?: TravelGroup) => void
	onSave: (
		group: TravelGroup,
		original: TravelGroup | null,
	) => Promise<string | null>
	onRemove: (id: string, original: TravelGroup) => Promise<string | null>
	onRefresh: () => void
	guestImport: { count: number; available: boolean; reason: string }
	onImport: () => Promise<string | null>
	onClose: () => void
}

export default function TravelGroupsDialog(props: Props) {
	const [editing, setEditing] = useState<TravelGroup | null | undefined>()
	const [deleting, setDeleting] = useState<TravelGroup | null>(null)
	const [busy, setBusy] = useState(false)
	const [message, setMessage] = useState('')
	const [confirmImport, setConfirmImport] = useState(false)
	return (
		<Modal
			title='여행 묶음'
			kicker='나의 여행 지도'
			className='travel-groups-dialog place-details-dialog'
			onClose={props.onClose}
			footer={
				props.accountStorage
					? '여행 묶음을 내 계정에 저장해요.'
					: '여행 묶음은 이 브라우저에 보관돼요.'
			}
		>
			<div className='travel-groups-content'>
				{props.warning && (
					<div className='travel-warning' role='status'>
						<p>{props.warning}</p>
						<button className='text-button' onClick={props.onRefresh}>
							다시 확인
						</button>
					</div>
				)}
				{editing !== undefined ? (
					<TravelGroupEditor
						key={editing?.id || 'new'}
						initial={editing}
						places={props.places}
						readOnly={props.readOnly || !props.ready}
						onSave={props.onSave}
						onBack={() => setEditing(undefined)}
						onDone={group => {
							props.onSelect(group.id, group)
							props.onClose()
						}}
					/>
				) : (
					<>
						<p className='travel-groups-intro'>
							여행 이름과 기간을 정하고, 함께 다녀온 장소를 모아보세요.
						</p>
						<TravelGroupSelect
							items={props.items}
							selectedId={props.selectedId}
							ready={props.ready}
							onSelect={id => {
								props.onSelect(id)
								props.onClose()
							}}
						/>
						<button
							className='location-save-button'
							disabled={
								props.readOnly ||
								!props.ready ||
								props.items.length >= MAX_TRAVEL_GROUPS
							}
							onClick={() => {
								setEditing(null)
								setMessage('')
							}}
						>
							<Icon name='plus' /> 새 여행 만들기
						</button>
						{props.items.length >= MAX_TRAVEL_GROUPS && (
							<p className='travel-group-help'>
								여행은 최대 {MAX_TRAVEL_GROUPS}개까지 만들 수 있어요.
							</p>
						)}
						{props.items.length ? (
							<ul className='travel-group-list'>
								{props.items.map(group => {
									const count = props.places.filter(place =>
										group.placeIds.includes(place.id),
									).length
									return (
										<li
											key={group.id}
											data-selected={props.selectedId === group.id}
										>
											<button
												className='travel-group-open'
												aria-label={`${group.name} 선택`}
												onClick={() => {
													props.onSelect(group.id)
													props.onClose()
												}}
											>
												<strong>{group.name}</strong>
												<span>
													{group.startDate} ~ {group.endDate}
												</span>
												<span>
													장소 {count}곳
													{props.selectedId === group.id ? ' · 선택됨' : ''}
												</span>
											</button>
											<div className='travel-group-actions'>
												<button
													className='text-button'
													aria-label={`${group.name} 수정`}
													disabled={props.readOnly || busy}
													onClick={() => {
														setEditing(structuredClone(group))
														setMessage('')
													}}
												>
													수정
												</button>
												<button
													className='text-button'
													aria-label={`${group.name} 삭제`}
													disabled={props.readOnly || busy}
													onClick={() => {
														setDeleting(structuredClone(group))
														setMessage('')
													}}
												>
													삭제
												</button>
											</div>
										</li>
									)
								})}
							</ul>
						) : (
							<p className='travel-places-empty'>
								첫 여행을 만들고 기록한 장소를 넣어보세요.
							</p>
						)}
						{deleting && (
							<div
								className='location-delete-confirm'
								role='region'
								aria-label='여행 묶음 삭제 확인'
							>
								<p>
									‘{deleting.name}’ 묶음을 삭제할까요? 장소와 방문 기록은 그대로
									남아요.
								</p>
								<button
									className='text-button'
									disabled={busy}
									onClick={() => setDeleting(null)}
								>
									취소
								</button>
								<button
									className='text-button'
									disabled={busy || props.readOnly}
									onClick={async () => {
										setBusy(true)
										try {
											const error = await props.onRemove(deleting.id, deleting)
											setMessage(
												error ||
													'여행 묶음을 삭제했어요. 장소와 방문 기록은 그대로예요.',
											)
											if (!error) {
												if (props.selectedId === deleting.id)
													props.onSelect(null)
												setDeleting(null)
											}
										} finally {
											setBusy(false)
										}
									}}
								>
									묶음만 삭제
								</button>
							</div>
						)}
						{props.accountStorage && props.guestImport.count > 0 && (
							<section
								className='travel-group-import'
								aria-label='기기 여행 묶음 가져오기'
							>
								<h3>이 기기의 여행 묶음 {props.guestImport.count}개</h3>
								<p>
									{props.guestImport.reason ||
										'계정으로 가져온 장소에 여행 묶음을 연결해요. 기기 원본은 유지돼요.'}
								</p>
								{confirmImport ? (
									<>
										<p>현재 로그인한 계정으로 가져올까요?</p>
										<button
											className='text-button'
											disabled={busy}
											onClick={() => setConfirmImport(false)}
										>
											취소
										</button>
										<button
											className='text-button'
											disabled={
												busy || !props.guestImport.available || props.readOnly
											}
											onClick={async () => {
												setBusy(true)
												try {
													const error = await props.onImport()
													setMessage(
														error ||
															'여행 묶음을 가져왔어요. 기기 원본은 그대로예요.',
													)
													if (!error) setConfirmImport(false)
												} finally {
													setBusy(false)
												}
											}}
										>
											계정으로 묶음 가져오기
										</button>
									</>
								) : (
									<button
										className='text-button'
										disabled={!props.guestImport.available || props.readOnly}
										onClick={() => setConfirmImport(true)}
									>
										기기 여행 묶음 가져오기
									</button>
								)}
							</section>
						)}
						{message && (
							<p className='travel-group-message' role='status'>
								{message}
							</p>
						)}
					</>
				)}
			</div>
		</Modal>
	)
}

function TravelGroupEditor({
	initial,
	places,
	readOnly,
	onSave,
	onBack,
	onDone,
}: {
	initial: TravelGroup | null
	places: TravelPlace[]
	readOnly: boolean
	onSave: Props['onSave']
	onBack: () => void
	onDone: (group: TravelGroup) => void
}) {
	const original = useRef(initial ? structuredClone(initial) : null)
	const [id] = useState(() => initial?.id || crypto.randomUUID())
	const [query, setQuery] = useState('')
	const [message, setMessage] = useState('')
	const prefix = useId()
	const form = useForm<{
		name: string
		startDate: string
		endDate: string
		placeIds: string[]
	}>({
		defaultValues: {
			name: initial?.name || '',
			startDate: initial?.startDate || todayTravelDate(),
			endDate: initial?.endDate || todayTravelDate(),
			placeIds: initial?.placeIds || [],
		},
	})
	const placeIds = form.watch('placeIds')
	const startDate = form.watch('startDate')
	const normalized = query.normalize('NFKC').toLocaleLowerCase().trim()
	const matches = places.filter(place =>
		`${place.name} ${place.address}`
			.normalize('NFKC')
			.toLocaleLowerCase()
			.includes(normalized),
	)
	const disabled = readOnly || form.formState.isSubmitting
	return (
		<form
			className='travel-group-editor location-name-form'
			noValidate
			onSubmit={form.handleSubmit(async value => {
				const error = await onSave(
					{
						...value,
						id,
						name: value.name.trim(),
						placeIds: value.placeIds.filter(placeId =>
							places.some(place => place.id === placeId),
						),
					},
					original.current,
				)
				if (error) setMessage(error)
				else
					onDone({
						...value,
						id,
						name: value.name.trim(),
						placeIds: value.placeIds.filter(placeId =>
							places.some(place => place.id === placeId),
						),
					})
			})}
		>
			<button
				type='button'
				className='text-button travel-entry-back'
				disabled={form.formState.isSubmitting}
				onClick={onBack}
			>
				<Icon name='chevron' /> 여행 목록
			</button>
			<label htmlFor={`${prefix}-name`}>여행 이름</label>
			<input
				id={`${prefix}-name`}
				autoFocus
				maxLength={MAX_TRAVEL_GROUP_NAME}
				disabled={disabled}
				placeholder='예: 강릉 2박 3일'
				aria-invalid={!!form.formState.errors.name}
				aria-describedby={
					form.formState.errors.name ? `${prefix}-name-error` : undefined
				}
				{...form.register('name', {
					validate: value => !!value.trim() || '여행 이름을 입력해주세요.',
					maxLength: MAX_TRAVEL_GROUP_NAME,
				})}
			/>
			{form.formState.errors.name && (
				<p className='location-error' id={`${prefix}-name-error`} role='alert'>
					{form.formState.errors.name.message}
				</p>
			)}
			<div className='travel-group-dates'>
				<div>
					<label htmlFor={`${prefix}-start`}>시작일</label>
					<input
						id={`${prefix}-start`}
						type='date'
						disabled={disabled}
						aria-invalid={!!form.formState.errors.startDate}
						{...form.register('startDate', {
							validate: date => isTravelDate(date) || '시작일을 선택해주세요.',
							onChange: () => {
								if (form.getValues('endDate')) void form.trigger('endDate')
							},
						})}
					/>
				</div>
				<div>
					<label htmlFor={`${prefix}-end`}>종료일</label>
					<input
						id={`${prefix}-end`}
						type='date'
						min={startDate || undefined}
						disabled={disabled}
						aria-invalid={!!form.formState.errors.endDate}
						{...form.register('endDate', {
							validate: date =>
								(isTravelDate(date) && date >= form.getValues('startDate')) ||
								'종료일은 시작일과 같거나 이후여야 해요.',
						})}
					/>
				</div>
			</div>
			{(form.formState.errors.startDate || form.formState.errors.endDate) && (
				<p className='location-error' role='alert'>
					{form.formState.errors.startDate?.message ||
						form.formState.errors.endDate?.message}
				</p>
			)}
			<p className='travel-group-help'>
				지도에는 넣은 장소가 모두 보이고, 타임라인에는 이 기간의 방문 기록만
				보여요. 기존 방문 날짜는 바뀌지 않아요.
			</p>
			<fieldset className='travel-group-place-picker' disabled={disabled}>
				<legend>
					여행에 넣을 장소{' '}
					<span>
						{
							placeIds.filter(placeId =>
								places.some(place => place.id === placeId),
							).length
						}
						곳 선택
					</span>
				</legend>
				<label className='sr-only' htmlFor={`${prefix}-query`}>
					여행에 넣을 장소 검색
				</label>
				<input
					id={`${prefix}-query`}
					type='search'
					value={query}
					onChange={event => setQuery(event.target.value)}
					placeholder='장소 이름이나 주소로 찾기'
				/>
				<div className='travel-group-place-options'>
					{matches.map(place => (
						<label key={place.id}>
							<input
								type='checkbox'
								value={place.id}
								aria-label={`${place.name} 여행에 포함`}
								{...form.register('placeIds')}
							/>
							<span>
								<strong>{place.name}</strong>
								<span>{place.address}</span>
							</span>
						</label>
					))}
					{!matches.length && (
						<p className='travel-group-help'>
							{places.length
								? '조건에 맞는 장소가 없어요.'
								: '아직 기록한 장소가 없어요. 여행을 만든 뒤 새 장소를 추가할 수 있어요.'}
						</p>
					)}
				</div>
			</fieldset>
			{message && (
				<p className='location-error' role='alert'>
					{message}
				</p>
			)}
			<button
				className='location-save-button'
				type='submit'
				disabled={disabled}
			>
				{form.formState.isSubmitting
					? '저장 중…'
					: initial
						? '여행 수정'
						: '여행 만들기'}
			</button>
		</form>
	)
}
