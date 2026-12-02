'use client'

import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import Icon from '@components/Icon'
import Modal from '@components/Modal'
import type { SearchShortcut } from '../model/searchShortcuts'

type Props = {
	items: SearchShortcut[]
	current: SearchShortcut
	create: boolean
	canSaveCurrent: boolean
	storageAvailable: boolean
	summary: (item: SearchShortcut) => string
	onSave: (item: SearchShortcut) => string | null
	onChoose: (item: SearchShortcut) => void
	onRemove: (id: string) => void
	onClose: () => void
}

export default function SearchShortcutsDialog(props: Props) {
	const [draft, setDraft] = useState<SearchShortcut | null>(() =>
		props.create ? { ...props.current, id: crypto.randomUUID() } : null,
	)
	const [message, setMessage] = useState('')
	const [confirmDelete, setConfirmDelete] = useState(false)
	const { register, handleSubmit, reset, setFocus } = useForm<{ name: string }>(
		{ defaultValues: { name: props.create ? props.current.name : '' } },
	)
	useEffect(() => {
		if (draft) setFocus('name')
	}, [draft, setFocus])
	const editing = !!draft && props.items.some(item => item.id === draft.id)
	function start(item?: SearchShortcut) {
		const next = item || { ...props.current, id: crypto.randomUUID() }
		reset({ name: next.name })
		setMessage('')
		setConfirmDelete(false)
		setDraft(next)
	}
	return (
		<Modal
			title={
				draft
					? editing
						? '검색 조합 수정'
						: '검색 조합 저장'
					: '검색 조합 관리'
			}
			kicker='자주 쓰는 조건을 한 번에'
			className='shortcuts-dialog'
			onClose={props.onClose}
			footer={
				props.storageAvailable
					? '검색 조합은 이 브라우저에만 보관돼요.'
					: '기기에 저장할 수 없어 이번 방문에서만 유지돼요.'
			}
		>
			<div className='shortcuts-dialog-content'>
				{draft ? (
					<>
						<button
							className='text-button shortcut-back'
							onClick={() => {
								setDraft(null)
								setMessage('')
								setConfirmDelete(false)
							}}
						>
							검색 조합 목록
						</button>
						<div className='shortcut-conditions'>
							<Icon name='search' />
							<div>
								<strong>저장할 검색 조건</strong>
								<p>{props.summary(draft)}</p>
							</div>
						</div>
						<p className='shortcut-hint'>
							위치는 저장한 좌표를 사용해요. 집·회사에 연결된 조합은 해당 위치를
							변경하면 함께 바뀌어요.
						</p>
						{editing && props.canSaveCurrent && (
							<button
								className='shortcut-replace'
								onClick={() => {
									setDraft({ ...props.current, id: draft.id, name: draft.name })
									setMessage('')
								}}
							>
								현재 검색 조건으로 교체
							</button>
						)}
						<form
							className='location-name-form'
							onSubmit={handleSubmit(({ name }) => {
								const error = props.onSave({ ...draft, name })
								if (error) setMessage(error)
							})}
						>
							<label htmlFor='shortcut-name'>검색 조합 이름</label>
							<input
								id='shortcut-name'
								maxLength={20}
								placeholder='예: 회사 편의점'
								autoComplete='off'
								aria-invalid={!!message}
								aria-describedby={message ? 'shortcut-error' : undefined}
								{...register('name', { onChange: () => setMessage('') })}
							/>
							{message && (
								<p id='shortcut-error' className='location-error' role='alert'>
									{message}
								</p>
							)}
							<button type='submit' className='location-save-button'>
								{editing ? '변경 내용 저장' : '검색 조합 저장'}
							</button>
						</form>
						{editing &&
							(!confirmDelete ? (
								<button
									className='text-button location-delete'
									onClick={() => setConfirmDelete(true)}
								>
									이 검색 조합 삭제
								</button>
							) : (
								<div
									className='location-delete-confirm'
									role='group'
									aria-label='검색 조합 삭제 확인'
								>
									<p>‘{draft.name}’ 검색 조합을 삭제할까요?</p>
									<button onClick={() => setConfirmDelete(false)}>취소</button>
									<button
										onClick={() => {
											props.onRemove(draft.id)
											setDraft(null)
											setConfirmDelete(false)
											setMessage('')
										}}
									>
										삭제하기
									</button>
								</div>
							))}
					</>
				) : (
					<>
						<button
							className='shortcut-create'
							disabled={!props.canSaveCurrent}
							onClick={() => start()}
						>
							<Icon name='plus' />
							현재 조건으로 검색 조합 추가
						</button>
						{!props.canSaveCurrent && (
							<p className='shortcut-hint'>
								브랜드나 카테고리로 주변 매장을 검색한 뒤 저장해주세요.
							</p>
						)}
						{!props.items.length && (
							<p className='shortcut-hint'>
								위치·브랜드 또는 카테고리·반경을 이름으로 묶어두세요.
							</p>
						)}
						{props.items.map(item => (
							<div className='shortcut-manage-row' key={item.id}>
								<button
									className='shortcut-choose'
									onClick={() => props.onChoose(item)}
									aria-label={`${item.name} 검색 조합으로 검색`}
								>
									<strong>{item.name}</strong>
									<span>{props.summary(item)}</span>
								</button>
								<button
									className='text-button'
									aria-label={`${item.name} 검색 조합 수정`}
									onClick={() => start(item)}
								>
									수정
								</button>
							</div>
						))}
					</>
				)}
			</div>
		</Modal>
	)
}
