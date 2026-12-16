'use client'

import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import Modal from '@components/Modal'
import Icon from '@components/Icon'
import {
	MAX_DISTRICT_VISIT_DATES,
	sameDistrictHistory,
	type DistrictDateChange,
} from '../model/travel'
import { isTravelDate, todayTravelDate } from '../model/travelPlaces'

type Props = {
	province: string
	district: string
	original: string[] | undefined
	current: string[] | undefined
	clear?: boolean
	disabled: boolean
	warning: string
	onSave: (change: DistrictDateChange) => Promise<string | null>
	onClose: () => void
}

// A visit is a calendar day. Keep its weekday independent of the device zone.
const weekday = (date: string) => '일월화수목금토'[new Date(date).getUTCDay()]
const displayDate = (value: string) => value.replaceAll('-', '.')

export default function TravelDistrictDateDialog({
	province,
	district,
	original,
	current,
	clear,
	disabled,
	warning: storageWarning,
	onSave,
	onClose,
}: Props) {
	const inputId = useId()
	const dates = original ?? []
	const today = todayTravelDate()
	const [editing, setEditing] = useState(dates.at(-1))
	const [confirmation, setConfirmation] = useState<Extract<
		DistrictDateChange,
		{ kind: 'remove' | 'clear' }
	> | null>(clear ? { kind: 'clear' } : null)
	const historyList = useRef<HTMLUListElement>(null)
	const pendingRemoval = useRef<string | null>(null)
	const cancelRemoval = useRef<HTMLButtonElement>(null)
	useLayoutEffect(() => {
		// Keep the user's place in a long list when they cancel a deletion.
		if (confirmation?.kind === 'remove') {
			cancelRemoval.current?.focus({ preventScroll: true })
		} else if (pendingRemoval.current) {
			const row = historyList.current?.querySelector<HTMLButtonElement>(
				`button[data-remove-date="${pendingRemoval.current}"]`,
			)
			row?.focus()
			pendingRemoval.current = null
		}
	}, [confirmation])
	const [message, setMessage] = useState('')
	const [saving, setSaving] = useState(false)
	const form = useForm<{ date: string }>({
		defaultValues: { date: original === undefined ? today : (editing ?? '') },
	})
	const { errors, isSubmitting } = form.formState
	const changed = !sameDistrictHistory(original, current)
	const busy = saving || isSubmitting
	const blocked = disabled || changed || busy
	const warning =
		message ||
		(disabled && !busy && storageWarning) ||
		(changed && !busy
			? '다른 탭이나 기기에서 방문 기록을 변경했어요. 창을 닫고 최신 기록을 확인해주세요.'
			: errors.date?.message)
	function selectDate(value?: string) {
		setMessage('')
		setEditing(value)
		form.resetField('date', {
			defaultValue: value ?? (dates.includes(today) ? '' : today),
		})
		form.setFocus('date')
	}
	async function save(change: DistrictDateChange) {
		if (blocked) return
		setSaving(true)
		setMessage('')
		try {
			const error = await onSave(change)
			if (error) setMessage(error)
			else onClose()
		} finally {
			setSaving(false)
		}
	}
	const limitReached = dates.length >= MAX_DISTRICT_VISIT_DATES
	return (
		<Modal
			title={clear ? `${district} 방문 표시 해제` : `${district} 방문 날짜`}
			kicker={province}
			className='travel-district-date-dialog place-details-dialog'
			onClose={() => {
				if (!busy) onClose()
			}}
		>
			{confirmation ? (
				<div className='travel-district-date-form'>
					<p>
						{confirmation.kind === 'clear'
							? `이 지역에 기록한 방문 날짜 ${dates.length}개를 모두 지우고 방문 표시를 해제할까요?`
							: `${displayDate(confirmation.original)} 방문 기록만 삭제할까요?`}
					</p>
					<p className='location-help'>
						저장한 장소와 장소별 방문 기록은 그대로 남아요.
					</p>
					{warning && (
						<p role='alert' className='location-error'>
							{warning}
						</p>
					)}
					<div className='travel-district-date-actions'>
						<button
							ref={cancelRemoval}
							type='button'
							className='travel-entry-secondary'
							disabled={busy}
							onClick={() => {
								if (clear || changed) onClose()
								else {
									setConfirmation(null)
									setMessage('')
								}
							}}
						>
							취소
						</button>
						<button
							type='button'
							className='location-save-button district-date-remove'
							disabled={blocked}
							onClick={() => void save(confirmation)}
						>
							{busy ? '저장 중…' : clear ? '방문 표시 해제' : '삭제'}
						</button>
					</div>
				</div>
			) : (
				<form
					className='travel-district-date-form'
					noValidate
					onSubmit={form.handleSubmit(async ({ date }) => {
						if (blocked) return
						if (date === editing) return onClose()
						await save(
							editing
								? { kind: 'edit', original: editing, date }
								: { kind: 'add', date },
						)
					})}
				>
					{dates.length > 0 && (
						<div className='district-history-pane'>
							<div className='district-history-heading'>
								<h3>
									방문 기록 <span>{dates.length}일</span>
								</h3>
								<button
									type='button'
									aria-pressed={!editing}
									disabled={blocked || limitReached}
									onClick={() => selectDate()}
								>
									<Icon name='plus' />
									날짜 추가
								</button>
							</div>
							{limitReached && (
								<p className='location-help'>
									지역별 한도인 {MAX_DISTRICT_VISIT_DATES}일을 모두 기록했어요.
								</p>
							)}
							<ul
								ref={historyList}
								className='district-history'
								aria-label='기록한 방문일'
							>
								{dates
									.slice()
									.reverse()
									.map(date => (
										<li key={date}>
											<button
												type='button'
												aria-label={`${displayDate(date)} 수정`}
												aria-pressed={date === editing}
												disabled={blocked}
												onClick={() => selectDate(date)}
											>
												<time dateTime={date}>
													{displayDate(date)} <span>{weekday(date)}요일</span>
												</time>
												<Icon
													name={date === editing ? 'check' : 'pencil'}
													className='small'
												/>
											</button>
											{dates.length > 1 && (
												<button
													type='button'
													aria-label={`${displayDate(date)} 삭제`}
													title='방문 날짜 삭제'
													data-remove-date={date}
													disabled={blocked}
													onClick={() => {
														pendingRemoval.current = date
														form.clearErrors()
														setMessage('')
														setConfirmation({ kind: 'remove', original: date })
													}}
												>
													<Icon name='trash' className='small' />
												</button>
											)}
										</li>
									))}
							</ul>
						</div>
					)}
					<div className='district-date-editor'>
						<label htmlFor={inputId}>방문 날짜</label>
						<div className='travel-visit-date-input'>
							<input
								id={inputId}
								type='date'
								max={today}
								disabled={busy}
								aria-invalid={!!errors.date}
								aria-describedby={`${inputId}-help`}
								{...form.register('date', {
									required: '방문 날짜를 선택해주세요.',
									validate: date => {
										if (!isTravelDate(date) || date > todayTravelDate())
											return '오늘 또는 이전 날짜를 선택해주세요.'
										if (date !== editing && dates.includes(date))
											return '이미 기록한 날짜예요. 다른 날짜를 선택해주세요.'
										return true
									},
									onChange: () => setMessage(''),
								})}
							/>
							<button
								type='button'
								className='travel-entry-secondary'
								disabled={blocked}
								onClick={() => {
									setMessage('')
									form.setValue('date', todayTravelDate(), {
										shouldValidate: true,
										shouldDirty: true,
									})
								}}
							>
								오늘
							</button>
						</div>
						<p
							key={editing ?? 'add'}
							id={`${inputId}-help`}
							className={warning ? 'location-error' : 'location-help'}
							role={warning ? 'alert' : undefined}
						>
							{warning ||
								(editing
									? `${displayDate(editing)} 방문 날짜를 수정해요.`
									: dates.length
										? '기존 기록에 새 방문 날짜를 추가해요.'
										: '저장하면 지도에 방문 표시가 되고 여행 통계에 반영돼요.')}
						</p>
						<div className='travel-district-date-actions'>
							<button
								type='button'
								className='travel-entry-secondary'
								disabled={busy}
								onClick={onClose}
							>
								{changed && message && current?.includes(form.getValues('date'))
									? '닫기'
									: '취소'}
							</button>
							<button
								type='submit'
								className='location-save-button'
								disabled={blocked}
							>
								{busy ? '저장 중…' : '저장'}
							</button>
						</div>
					</div>
				</form>
			)}
		</Modal>
	)
}
