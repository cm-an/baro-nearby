'use client'

import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import Icon from '@components/Icon'
import Modal from '@components/Modal'
import { useBrandSuggestions } from '../hooks/useBrandSuggestions'
import { createSearchFavorite, isPlaceFavorite } from '../model/favorites'
import type { Brand, Category, CategoryId, Favorite } from '../model/types'
import BrandMark from './BrandMark'
import { BrandSuggestionStatus } from './BrandSearch'

export type BrandDialogProps = {
	brands: Brand[]
	categories: Category[]
	catalogStale: boolean
	onRetryCatalog: () => void
	editing: boolean
	favorites: Favorite[]
	storageAvailable: boolean
	storageLabel?: string
	readOnly?: boolean
	onToggle: (favorite: Favorite) => void
	onSaveQuery: (brand: Brand) => Brand | null | Promise<Brand | null>
	onMove: (id: string, delta: number) => void
	onChoose: (favorite: Favorite) => void
	onChooseCategory: (category: Category) => void
	onClose: () => void
}

export default function BrandDialog({
	brands: catalogBrands,
	categories,
	catalogStale,
	onRetryCatalog,
	editing,
	favorites,
	storageAvailable,
	storageLabel,
	readOnly,
	onToggle,
	onSaveQuery,
	onMove,
	onChoose,
	onChooseCategory,
	onClose,
}: BrandDialogProps) {
	const [category, setCategory] = useState<CategoryId>('all')
	const [editMode, setEditMode] = useState(editing)
	const {
		register,
		control,
		reset,
		handleSubmit,
		formState: { errors },
	} = useForm<{ query: string }>({
		defaultValues: { query: '' },
	})
	const query = useWatch({ control, name: 'query' })
		.normalize('NFC')
		.trim()
		.replace(/\s+/g, ' ')
	const suggest = !editMode && category === 'all'
	const suggestions = useBrandSuggestions(
		suggest ? query : '',
		catalogBrands,
		favorites,
	)
	const available: Favorite[] = editMode ? favorites : catalogBrands
	const saved = new Set(favorites.map(brand => brand.id))
	const brands: Favorite[] = suggest
		? suggestions.items
		: available.filter(b => {
				const search = isPlaceFavorite(b) ? b.brand : b
				return (
					(category === 'all' || search.category === category) &&
					[
						b.name,
						b.id,
						search.query,
						isPlaceFavorite(b) ? b.place.address : '',
					].some(v => v.toLowerCase().includes(query.toLowerCase()))
				)
			})

	return (
		<Modal
			title={editMode ? '즐겨찾기 편집' : '자주 찾는 곳 추가'}
			kicker='나만의 빠른 검색'
			className={editing ? 'favorites-edit-dialog' : ''}
			onClose={onClose}
			footer={
				storageLabel ||
				(storageAvailable
					? '검색은 현재 지역에서 다시 찾고, 매장은 저장한 위치로 열어요. 이 브라우저에만 저장돼요.'
					: '저장 공간을 사용할 수 없어 이번 방문에서만 유지돼요.')
			}
		>
			<p className='dialog-intro'>
				{editMode
					? '순서를 바꾸거나 별표를 눌러 즐겨찾기를 정리하세요.'
					: '브랜드도 동네 가게도, 이름을 입력하고 저장하세요.'}
			</p>
			{!storageAvailable && (
				<p className='favorite-form-error' role='status'>
					기기에 저장하지 못했어요. 이번 방문에서만 사용할 수 있어요.
				</p>
			)}
			<form
				className={editMode ? 'brand-filter' : 'brand-filter with-save'}
				onSubmit={
					editMode
						? event => event.preventDefault()
						: handleSubmit(async ({ query }) => {
								const search =
									suggestions.exact ||
									createSearchFavorite(query, catalogBrands)
								if (!search) return
								const favorite = await onSaveQuery(search)
								if (favorite) onChoose(favorite)
							})
				}
			>
				<Icon name='search' />
				<input
					type='search'
					placeholder={
						editMode ? '저장한 검색·매장 찾기' : '브랜드·가게 이름 입력'
					}
					aria-label={editMode ? '즐겨찾기에서 찾기' : '추가할 검색어'}
					maxLength={60}
					aria-invalid={!!errors.query}
					aria-describedby={errors.query ? 'favorite-query-error' : undefined}
					autoComplete='off'
					{...register('query', {
						validate: value =>
							editMode ||
							!!createSearchFavorite(value, catalogBrands) ||
							'1~60글자의 가게 이름이나 검색어를 입력해 주세요.',
					})}
				/>
				{!editMode && (
					<button
						className='save-query-button'
						type='submit'
						disabled={!query || readOnly}
					>
						저장하고 검색
					</button>
				)}
			</form>
			{errors.query && (
				<p
					className='favorite-form-error'
					id='favorite-query-error'
					role='alert'
				>
					{errors.query.message}
				</p>
			)}
			{!editMode && (
				<>
					{catalogStale && (
						<p className='favorite-form-error' role='status'>
							목록을 업데이트하지 못해 저장된 목록을 보여드려요.{' '}
							<button className='text-button' onClick={onRetryCatalog}>
								다시 불러오기
							</button>
						</p>
					)}
					<div className='category-tabs' aria-label='브랜드 카테고리'>
						{categories.map(c => (
							<button
								key={c.id}
								className='category-tab'
								aria-pressed={category === c.id}
								onClick={() => setCategory(c.id)}
							>
								{c.name}
							</button>
						))}
					</div>
					{category !== 'all' && categories.some(c => c.id === category) && (
						<button
							className='category-search-all'
							onClick={() =>
								onChooseCategory(categories.find(c => c.id === category)!)
							}
						>
							<Icon name='search' />
							{categories.find(c => c.id === category)!.name} 매장 한 번에 찾기
							<span>
								{catalogBrands.filter(b => b.category === category).length}개
								브랜드
							</span>
						</button>
					)}
				</>
			)}
			<div className='brand-list' key={category + query}>
				{brands.map(b => (
					<div key={b.id} className='brand-row'>
						<button
							className='brand-row-main'
							aria-label={
								isPlaceFavorite(b)
									? `저장한 매장 ${b.name} 열기`
									: `주변 ${b.name} 검색`
							}
							onClick={() => onChoose(b)}
						>
							<BrandMark brand={isPlaceFavorite(b) ? b.brand : b} />
							<span className='brand-row-copy'>
								<span className='brand-row-name'>{b.name}</span>
								<span className='brand-row-desc'>
									{isPlaceFavorite(b)
										? `저장한 매장 · ${b.place.address || '위치 저장됨'}`
										: `주변 검색 · ${b.description || b.query}`}
								</span>
							</span>
						</button>
						{editMode && (
							<span className='move-buttons'>
								<button
									className='move-button up'
									aria-label={`${b.name} 앞으로 이동`}
									disabled={readOnly || favorites[0]?.id === b.id}
									onClick={() => onMove(b.id, -1)}
								>
									<Icon name='chevron' />
								</button>
								<button
									className='move-button down'
									aria-label={`${b.name} 뒤로 이동`}
									disabled={readOnly || favorites.at(-1)?.id === b.id}
									onClick={() => onMove(b.id, 1)}
								>
									<Icon name='chevron' />
								</button>
							</span>
						)}
						<button
							className='star-toggle'
							aria-label={`${b.name} 즐겨찾기 ${saved.has(b.id) ? '해제' : '추가'}`}
							aria-pressed={saved.has(b.id)}
							onClick={() => onToggle(b)}
							disabled={readOnly}
						>
							<Icon name='star' />
						</button>
					</div>
				))}
				<BrandSuggestionStatus {...suggestions} />
				{!brands.length && suggestions.status === 'ready' && (
					<div className='empty-state'>
						<h3>
							{editMode && !favorites.length
								? '아직 저장한 검색이나 매장이 없어요'
								: '목록에 일치하는 이름이 없어요'}
						</h3>
						<p>
							{editMode
								? '자주 찾는 곳 추가에서 가게 이름을 저장하세요.'
								: '일반 가게도 위에서 이름을 입력해 저장할 수 있어요.'}
						</p>
						{editMode && (
							<button
								className='retry-button'
								onClick={() => {
									reset()
									setEditMode(false)
								}}
							>
								자주 찾는 곳 추가
							</button>
						)}
					</div>
				)}
			</div>
		</Modal>
	)
}
