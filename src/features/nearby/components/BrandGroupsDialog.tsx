'use client'

import { useEffect, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import Modal from '@components/Modal'
import Icon from '@components/Icon'
import {
	MAX_GROUP_BRANDS,
	resolveBrandGroup,
	type BrandGroup,
} from '../model/brandGroups'
import type { Brand, Category } from '../model/types'
import BrandMark from './BrandMark'

type Props = {
	items: BrandGroup[]
	brands: Brand[]
	categories: Category[]
	create: boolean
	storageAvailable: boolean
	readOnly: boolean
	warning: string
	catalogStale: boolean
	onRetryCatalog: () => void
	onSave: (
		group: BrandGroup,
		original: BrandGroup | null,
	) => Promise<string | null>
	onChoose: (group: BrandGroup) => void
	onRemove: (id: string) => Promise<string | null>
	onClose: () => void
}

export default function BrandGroupsDialog(props: Props) {
	const [id, setId] = useState<string | null>(() =>
		props.create ? crypto.randomUUID() : null,
	)
	const [selected, setSelected] = useState<Brand[]>([])
	const [category, setCategory] = useState('all')
	const [message, setMessage] = useState('')
	const original = useRef<BrandGroup | null>(null)
	const pending = useRef(false)
	const [busy, setBusy] = useState(false)
	const [confirmDelete, setConfirmDelete] = useState(false)
	const { register, control, reset, handleSubmit, setFocus } = useForm<{
		name: string
		query: string
	}>({ defaultValues: { name: '', query: '' } })
	const query = (useWatch({ control, name: 'query' }) || '')
		.normalize('NFC')
		.trim()
		.toLowerCase()
	const editing = original.current
	const available = props.brands.filter(
		brand =>
			(category === 'all' || brand.category === category) &&
			`${brand.name} ${brand.query}`
				.normalize('NFC')
				.toLowerCase()
				.includes(query),
	)
	useEffect(() => {
		if (id) setFocus('name')
	}, [id, setFocus])
	function start(group?: BrandGroup) {
		original.current = group ? structuredClone(group) : null
		reset({ name: group?.name || '', query: '' })
		setSelected(group ? resolveBrandGroup(group, props.brands).brands : [])
		setCategory('all')
		setMessage('')
		setConfirmDelete(false)
		setId(group?.id || crypto.randomUUID())
	}
	function toggle(brand: Brand) {
		if (busy || props.readOnly) return
		setMessage('')
		if (selected.some(item => item.id === brand.id))
			setSelected(selected.filter(item => item.id !== brand.id))
		else if (selected.length === MAX_GROUP_BRANDS)
			setMessage(`브랜드는 최대 ${MAX_GROUP_BRANDS}개까지 선택할 수 있어요.`)
		else setSelected([...selected, brand])
	}
	return (
		<Modal
			title={
				id
					? editing
						? '브랜드 묶음 수정'
						: '브랜드 묶음 만들기'
					: '나만의 브랜드 묶음'
			}
			kicker='원하는 브랜드만 함께 찾기'
			className='brand-groups-dialog'
			onClose={() => {
				if (!pending.current) props.onClose()
			}}
			footer={
				props.readOnly
					? props.warning
					: props.storageAvailable
						? '현재 위치·반경에서 검색해요. 이 브라우저에만 저장돼요.'
						: '기기에 저장할 수 없어 이번 방문에서만 유지돼요.'
			}
		>
			<div className='brand-groups-content'>
				{props.readOnly && (
					<p className='location-error' role='alert'>
						{props.warning}
					</p>
				)}
				{id ? (
					<form
						className='brand-group-editor'
						onSubmit={handleSubmit(async ({ name }) => {
							if (pending.current || props.readOnly) return
							pending.current = true
							setBusy(true)
							try {
								const error = await props.onSave(
									{ id, name, brands: selected },
									original.current,
								)
								if (error) setMessage(error)
							} finally {
								pending.current = false
								setBusy(false)
							}
						})}
					>
						<div className='group-name-field location-name-form'>
							<label htmlFor='brand-group-name'>묶음 이름</label>
							<input
								id='brand-group-name'
								disabled={busy || props.readOnly}
								maxLength={20}
								autoComplete='off'
								placeholder='예: 내가 좋아하는 카페'
								{...register('name', { onChange: () => setMessage('') })}
							/>
						</div>
						<div className='group-selected' aria-label='선택한 브랜드'>
							{selected.length ? (
								selected.map(brand => (
									<button
										type='button'
										key={brand.id}
										onClick={() => toggle(brand)}
										aria-label={`${brand.name} 선택 해제`}
										disabled={busy || props.readOnly}
									>
										{brand.name}
										<Icon name='close' className='small' />
									</button>
								))
							) : (
								<p>아래에서 함께 검색할 브랜드를 골라주세요.</p>
							)}
						</div>
						<div className='group-brand-search'>
							<Icon name='search' />
							<input
								type='search'
								aria-label='묶음에 추가할 브랜드 찾기'
								placeholder='브랜드 이름으로 찾기'
								autoComplete='off'
								{...register('query')}
							/>
						</div>
						<nav
							className='group-category-filter'
							aria-label='묶음 브랜드 분류'
						>
							{props.categories.map(c => (
								<button
									type='button'
									key={c.id}
									aria-pressed={category === c.id}
									onClick={() => setCategory(c.id)}
								>
									{c.name}
								</button>
							))}
						</nav>
						{props.catalogStale && (
							<p className='shortcut-hint'>
								보관된 브랜드 목록을 표시하고 있어요.{' '}
								<button
									type='button'
									className='text-button'
									onClick={props.onRetryCatalog}
								>
									다시 불러오기
								</button>
							</p>
						)}
						<div className='group-brand-browser'>
							<div className='group-brand-grid'>
								{available.map(brand => (
									<label
										key={brand.id}
										className='group-brand-option'
										data-selected={selected.some(item => item.id === brand.id)}
									>
										<input
											type='checkbox'
											checked={selected.some(item => item.id === brand.id)}
											onChange={() => toggle(brand)}
											aria-label={`${brand.name} 선택`}
											disabled={busy || props.readOnly}
										/>
										<BrandMark brand={brand} />
										<span>{brand.name}</span>
										<span className='group-check' aria-hidden='true'>
											✓
										</span>
									</label>
								))}
							</div>
							{!available.length && (
								<p className='shortcut-hint'>
									해당하는 브랜드가 없어요. 이름이나 분류를 바꿔보세요.
								</p>
							)}
						</div>
						{message && (
							<p className='location-error' role='alert'>
								{message}
							</p>
						)}
						<div className='group-form-actions'>
							<span>
								{selected.length}/{MAX_GROUP_BRANDS}개 선택
							</span>
							<button
								type='submit'
								className='location-save-button'
								disabled={busy || props.readOnly}
							>
								저장하고 검색
							</button>
						</div>
						{editing &&
							(!confirmDelete ? (
								<button
									type='button'
									className='text-button group-delete'
									disabled={busy || props.readOnly}
									onClick={() => setConfirmDelete(true)}
								>
									이 브랜드 묶음 삭제
								</button>
							) : (
								<div
									className='location-delete-confirm'
									role='group'
									aria-label='브랜드 묶음 삭제 확인'
								>
									<p>
										‘{editing.name}’ 묶음을 삭제할까요? 저장한 검색 조합은
										유지돼요.
									</p>
									<button
										type='button'
										disabled={busy}
										onClick={() => setConfirmDelete(false)}
									>
										취소
									</button>
									<button
										type='button'
										disabled={busy || props.readOnly}
										onClick={async () => {
											if (pending.current || props.readOnly) return
											pending.current = true
											setBusy(true)
											try {
												const error = await props.onRemove(editing.id)
												if (error) {
													setMessage(error)
													return
												}
												original.current = null
												setId(null)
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
					</form>
				) : (
					<div className='group-manager'>
						<button
							className='shortcut-create'
							disabled={props.readOnly}
							onClick={() => start()}
						>
							<Icon name='plus' />새 브랜드 묶음 만들기
						</button>
						{!props.items.length && (
							<p className='shortcut-hint'>
								카페·편의점처럼 같은 분류는 물론, 다이소·올리브영처럼 서로 다른
								분류도 함께 묶을 수 있어요.
							</p>
						)}
						{props.items.map(item => (
							<div className='shortcut-manage-row' key={item.id}>
								<button
									className='shortcut-choose'
									aria-label={`${item.name} 브랜드 묶음으로 검색`}
									onClick={() => props.onChoose(item)}
								>
									<strong>{item.name}</strong>
									<span>
										{item.brands.map(brand => brand.name).join(' · ')}
									</span>
								</button>
								<button
									className='text-button'
									aria-label={`${item.name} 브랜드 묶음 수정`}
									disabled={props.readOnly}
									onClick={() => start(item)}
								>
									수정
								</button>
							</div>
						))}
					</div>
				)}
			</div>
		</Modal>
	)
}
