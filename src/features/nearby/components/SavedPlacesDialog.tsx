'use client'

import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import Modal from '@components/Modal'
import Icon from '@components/Icon'
import {
	PLACE_NOTE_LIMIT,
	PLACE_TAG_COUNT,
	PLACE_TAG_LIMIT,
	validatePlaceNotes,
} from '../model/favorites'
import type { PlaceFavorite } from '../model/types'

type Props = {
	items: PlaceFavorite[]
	initialId: string | null
	storageAvailable: boolean
	storageLabel?: string
	readOnly?: boolean
	onSave: (
		id: string,
		note: string,
		tags: string[],
		original?: PlaceFavorite,
	) => string | null | Promise<string | null>
	onChoose: (item: PlaceFavorite) => void
	onReorder: () => void
	onClose: () => void
}
const normalized = (text: string) => text.normalize('NFC').trim().toLowerCase()
const tagParts = (text: string) =>
	text
		.split(/[,\n]/)
		.map(tag => tag.trim())
		.filter(Boolean)

export default function SavedPlacesDialog(props: Props) {
	const initial = props.items.find(item => item.id === props.initialId)
	const [editingId, setEditingId] = useState<string | null>(initial?.id || null)
	const [original, setOriginal] = useState<PlaceFavorite | null>(
		initial || null,
	)
	const [tags, setTags] = useState(initial?.tags || [])
	const [tagFilter, setTagFilter] = useState<string | null>(null)
	const [message, setMessage] = useState('')
	const form = useForm<{ note: string; tag: string }>({
		defaultValues: { note: initial?.note || '', tag: '' },
	})
	const filtering = useForm<{ query: string }>({ defaultValues: { query: '' } })
	const query = normalized(
		useWatch({ control: filtering.control, name: 'query' }) || '',
	)
	const note = useWatch({ control: form.control, name: 'note' }) || ''
	const tagInput = useWatch({ control: form.control, name: 'tag' }) || ''
	const editing = editingId
		? props.items.find(item => item.id === editingId) || original
		: null
	const allTags = [
		...new Map(
			props.items.flatMap(item =>
				(item.tags || []).map(tag => [normalized(tag), tag] as const),
			),
		).values(),
	]
	const suggestions = [
		...new Set([...allTags, '방문 예정', '주차 편함', '자주 가는 곳']),
	]
		.filter(tag => !tags.some(saved => normalized(saved) === normalized(tag)))
		.slice(0, 8)
	const shown = props.items.filter(
		item =>
			(tagFilter === null ||
				(tagFilter === '' && !item.tags?.length) ||
				item.tags?.some(tag => normalized(tag) === tagFilter)) &&
			[
				item.name,
				item.place.address,
				item.note || '',
				...(item.tags || []),
			].some(text => normalized(text).includes(query)),
	)
	useEffect(() => {
		if (editingId) form.setFocus('note')
	}, [editingId, form.setFocus])
	function start(item: PlaceFavorite) {
		setOriginal(item)
		form.reset({ note: item.note || '', tag: '' })
		setTags(item.tags || [])
		setMessage('')
		setEditingId(item.id)
	}
	function addTags(values = tagParts(tagInput)) {
		if (!values.length) return
		try {
			setTags(validatePlaceNotes('', [...tags, ...values]).tags)
			form.setValue('tag', '')
			setMessage('')
		} catch (error) {
			setMessage(
				error instanceof Error ? error.message : '태그를 확인해주세요.',
			)
		}
	}
	return (
		<Modal
			title={editing ? '매장 메모·태그' : '저장한 매장 관리'}
			kicker='나만의 장소 기록'
			className='saved-places-dialog'
			onClose={props.onClose}
			footer={
				props.storageLabel ||
				(props.storageAvailable
					? '내 메모와 태그는 이 브라우저에만 저장돼요.'
					: '기기에 저장하지 못해 이번 방문에서만 유지돼요.')
			}
		>
			<div className='saved-places-content'>
				{editing ? (
					<>
						<button
							className='text-button shortcut-back'
							onClick={() => {
								setEditingId(null)
								setMessage('')
							}}
						>
							저장한 매장 목록
						</button>
						<div className='place-notes-heading'>
							<h3>{editing.name}</h3>
							<p>{editing.place.roadAddress || editing.place.address}</p>
						</div>
						<form
							className='place-notes-form'
							onSubmit={form.handleSubmit(async ({ note, tag }) => {
								const error = await props.onSave(
									editing.id,
									note,
									[...tags, ...tagParts(tag)],
									original || editing,
								)
								if (error) setMessage(error)
								else {
									setEditingId(null)
									setMessage('')
								}
							})}
						>
							<label htmlFor='place-note'>메모</label>
							<textarea
								id='place-note'
								maxLength={PLACE_NOTE_LIMIT}
								rows={4}
								placeholder='다음에 방문할 때 기억하고 싶은 내용을 적어보세요.'
								{...form.register('note', { onChange: () => setMessage('') })}
							/>
							<p className='place-note-count'>
								{note.length}/{PLACE_NOTE_LIMIT}
							</p>
							<label htmlFor='place-tag'>
								태그{' '}
								<span>
									최대 {PLACE_TAG_COUNT}개 · 각 {PLACE_TAG_LIMIT}글자
								</span>
							</label>
							<div className='place-tag-input'>
								<input
									id='place-tag'
									placeholder='태그 입력 후 추가'
									maxLength={100}
									autoComplete='off'
									{...form.register('tag', { onChange: () => setMessage('') })}
									onKeyDown={event => {
										if (
											(event.key === 'Enter' || event.key === ',') &&
											!event.nativeEvent.isComposing
										) {
											event.preventDefault()
											addTags()
										}
									}}
								/>
								<button type='button' onClick={() => addTags()}>
									추가
								</button>
							</div>
							<p className='place-notes-hint'>
								Enter나 쉼표로 추가할 수 있어요. 입력 중인 태그도 저장할 때
								반영돼요.
							</p>
							<div className='place-tags' aria-label='붙인 태그'>
								{tags.map(tag => (
									<button
										type='button'
										key={tag}
										aria-label={`${tag} 태그 삭제`}
										onClick={() => {
											setTags(tags.filter(saved => saved !== tag))
											setMessage('')
										}}
									>
										#{tag}
										<Icon name='close' className='small' />
									</button>
								))}
							</div>
							{!!suggestions.length && (
								<div className='place-tag-suggestions'>
									<span>빠르게 추가</span>
									{suggestions.map(tag => (
										<button
											type='button'
											key={tag}
											onClick={() => addTags([tag])}
										>
											+ {tag}
										</button>
									))}
								</div>
							)}
							{message && (
								<p className='location-error' role='alert'>
									{message}
								</p>
							)}
							<button
								type='submit'
								className='location-save-button'
								disabled={props.readOnly || form.formState.isSubmitting}
							>
								메모·태그 저장
							</button>
							<button
								type='button'
								className='text-button place-notes-cancel'
								onClick={() => {
									setEditingId(null)
									setMessage('')
								}}
							>
								취소
							</button>
							<p className='place-notes-hint'>
								매장을 저장 해제하면 메모와 태그도 함께 삭제돼요.
							</p>
						</form>
					</>
				) : (
					<>
						<form
							className='group-brand-search saved-place-search'
							onSubmit={event => event.preventDefault()}
						>
							<Icon name='search' />
							<input
								type='search'
								aria-label='저장한 매장 검색'
								placeholder='매장·주소·메모·태그로 찾기'
								{...filtering.register('query')}
							/>
						</form>
						<div
							className='place-tag-filters'
							aria-label='저장한 매장 태그 필터'
						>
							<button
								aria-pressed={tagFilter === null}
								onClick={() => setTagFilter(null)}
							>
								전체 {props.items.length}
							</button>
							<button
								aria-pressed={tagFilter === ''}
								onClick={() => setTagFilter('')}
							>
								태그 없음
							</button>
							{allTags.map(tag => (
								<button
									key={normalized(tag)}
									aria-pressed={tagFilter === normalized(tag)}
									onClick={() => setTagFilter(normalized(tag))}
								>
									#{tag}
								</button>
							))}
						</div>
						<div className='saved-places-heading'>
							<span>{shown.length}개 매장</span>
							<button className='text-button' onClick={props.onReorder}>
								순서 편집
							</button>
						</div>
						{shown.map(item => (
							<article className='saved-place-entry' key={item.id}>
								<div className='saved-place-entry-heading'>
									<button
										className='shortcut-choose'
										onClick={() => props.onChoose(item)}
										aria-label={`${item.name} 저장 매장 열기`}
									>
										<strong>{item.name}</strong>
										<span>{item.place.roadAddress || item.place.address}</span>
									</button>
									<button
										className='text-button'
										aria-label={`${item.name} 메모·태그 수정`}
										onClick={() => start(item)}
									>
										메모·태그
									</button>
								</div>
								{!!item.tags?.length && (
									<div className='place-tags read-only'>
										{item.tags.map(tag => (
											<span key={tag}>#{tag}</span>
										))}
									</div>
								)}
								{item.note && (
									<p className='saved-place-note-preview'>{item.note}</p>
								)}
							</article>
						))}
						{!shown.length && (
							<div className='empty-state'>
								<h3>
									{props.items.length
										? '조건에 맞는 매장이 없어요'
										: '아직 저장한 매장이 없어요'}
								</h3>
								<p>
									{props.items.length
										? '다른 태그나 검색어로 찾아보세요.'
										: '검색 결과의 별표로 개별 매장을 저장해주세요.'}
								</p>
								{!!props.items.length && (
									<button
										className='retry-button'
										onClick={() => {
											setTagFilter(null)
											filtering.reset({ query: '' })
										}}
									>
										전체 매장 보기
									</button>
								)}
							</div>
						)}
					</>
				)}
			</div>
		</Modal>
	)
}
