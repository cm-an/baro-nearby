'use client'

import { useEffect, useRef, useState } from 'react'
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
	readOnly: boolean
	warning: string
	summary: (item: SearchShortcut) => string
	onSave: (
		item: SearchShortcut,
		original: SearchShortcut | null,
	) => Promise<string | null>
	onChoose: (item: SearchShortcut) => void
	onRemove: (id: string) => Promise<string | null>
	onClose: () => void
}

export default function SearchShortcutsDialog(props: Props) {
	const [draft, setDraft] = useState<SearchShortcut | null>(() =>
		props.create ? { ...props.current, id: crypto.randomUUID() } : null,
	)
	const [message, setMessage] = useState('')
	const original = useRef<SearchShortcut | null>(null)
	const pending = useRef(false)
	const [busy, setBusy] = useState(false)
	const [confirmDelete, setConfirmDelete] = useState(false)
	const { register, handleSubmit, reset, setFocus } = useForm<{ name: string }>(
		{ defaultValues: { name: props.create ? props.current.name : '' } },
	)
	useEffect(() => {
		if (draft) setFocus('name')
	}, [draft, setFocus])
	const editing = !!original.current
	function start(item?: SearchShortcut) {
		original.current = item ? structuredClone(item) : null
		const next = item
			? structuredClone(item)
			: { ...props.current, id: crypto.randomUUID() }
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
			onClose={() => {
				if (!pending.current) props.onClose()
			}}
			footer={
				props.readOnly
					? props.warning
					: props.storageAvailable
						? '검색 조합은 이 브라우저에만 보관돼요.'
						: '기기에 저장할 수 없어 이번 방문에서만 유지돼요.'
			}
		>
			<div className='shortcuts-dialog-content'>
				{props.readOnly && (
					<p className='location-error' role='alert'>
						{props.warning}
					</p>
				)}
				{draft ? (
					<>
						<button
							className='text-button shortcut-back'
							disabled={busy}
							onClick={() => {
								setDraft(null)
								original.current = null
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
								disabled={busy || props.readOnly}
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
							onSubmit={handleSubmit(async ({ name }) => {
								if (pending.current || props.readOnly) return
								pending.current = true
								setBusy(true)
								try {
									const error = await props.onSave(
										{ ...draft, name },
										original.current,
									)
									if (error) setMessage(error)
								} finally {
									pending.current = false
									setBusy(false)
								}
							})}
						>
							<label htmlFor='shortcut-name'>검색 조합 이름</label>
							<input
								id='shortcut-name'
								disabled={busy || props.readOnly}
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
							<button
								type='submit'
								className='location-save-button'
								disabled={busy || props.readOnly}
							>
								{editing ? '변경 내용 저장' : '검색 조합 저장'}
							</button>
						</form>
						{editing &&
							(!confirmDelete ? (
								<button
									className='text-button location-delete'
									disabled={busy || props.readOnly}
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
									<button
										disabled={busy}
										onClick={() => setConfirmDelete(false)}
									>
										취소
									</button>
									<button
										disabled={busy || props.readOnly}
										onClick={async () => {
											if (pending.current || props.readOnly) return
											pending.current = true
											setBusy(true)
											try {
												const error = await props.onRemove(draft.id)
												if (error) {
													setMessage(error)
													return
												}
												original.current = null
												setDraft(null)
												setConfirmDelete(false)
												setMessage('')
											} finally {
												pending.current = false
												setBusy(false)
											}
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
							disabled={!props.canSaveCurrent || props.readOnly}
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
									disabled={props.readOnly}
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
