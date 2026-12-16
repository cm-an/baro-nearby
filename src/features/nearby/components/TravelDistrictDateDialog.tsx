'use client'

import { useId, useState } from 'react'
import { useForm } from 'react-hook-form'
import Modal from '@components/Modal'
import { isTravelDate, todayTravelDate } from '../model/travelPlaces'

type Props = {
	province: string
	district: string
	original: string | null | undefined
	current: string | null | undefined
	disabled: boolean
	warning: string
	onSave: (date: string) => Promise<string | null>
	onClose: () => void
}

export default function TravelDistrictDateDialog({
	province,
	district,
	original,
	current,
	disabled,
	warning: storageWarning,
	onSave,
	onClose,
}: Props) {
	const inputId = useId()
	const [message, setMessage] = useState('')
	const form = useForm<{ date: string }>({
		defaultValues: {
			date: original === undefined ? todayTravelDate() : (original ?? ''),
		},
	})
	const { errors, isSubmitting } = form.formState
	const changed = original !== current
	const blocked = disabled || changed || isSubmitting
	const warning =
		message ||
		(disabled && !isSubmitting && storageWarning) ||
		(changed && !isSubmitting
			? '다른 탭이나 기기에서 방문 기록을 변경했어요. 창을 닫고 최신 기록을 확인해주세요.'
			: errors.date?.message)
	return (
		<Modal
			title={`${district} 방문 날짜`}
			kicker={province}
			className='travel-district-date-dialog place-details-dialog'
			onClose={() => {
				if (!isSubmitting) onClose()
			}}
		>
			<form
				className='travel-district-date-form'
				noValidate
				onSubmit={form.handleSubmit(async ({ date }) => {
					if (blocked) return
					setMessage('')
					const error = date === original ? null : await onSave(date)
					if (error) setMessage(error)
					else onClose()
				})}
			>
				<label htmlFor={inputId}>방문 날짜</label>
				<div className='travel-visit-date-input'>
					<input
						id={inputId}
						type='date'
						max={todayTravelDate()}
						disabled={isSubmitting}
						aria-invalid={!!errors.date}
						aria-describedby={`${inputId}-help`}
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
						disabled={isSubmitting}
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
				<p
					id={`${inputId}-help`}
					className={warning ? 'location-error' : 'location-help'}
					role={warning ? 'alert' : undefined}
				>
					{warning ||
						(original === undefined
							? '저장하면 지도에 방문 표시가 되고 여행 통계에 반영돼요.'
							: '선택한 날짜를 기준으로 여행 통계가 바뀌어요.')}
				</p>
				<div className='travel-district-date-actions'>
					<button
						type='button'
						className='travel-entry-secondary'
						disabled={isSubmitting}
						onClick={onClose}
					>
						{changed && message && current === form.getValues('date')
							? '닫기'
							: '취소'}
					</button>
					<button
						type='submit'
						className='location-save-button'
						disabled={blocked}
					>
						{isSubmitting ? '저장 중…' : '저장'}
					</button>
				</div>
			</form>
		</Modal>
	)
}
