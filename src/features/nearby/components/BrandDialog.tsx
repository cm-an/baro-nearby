'use client'

import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import Icon from '@components/Icon'
import Modal from '@components/Modal'
import { BRANDS, CATEGORIES } from '../model/catalog'
import type { Brand, CategoryId } from '../model/types'
import BrandMark from './BrandMark'

export type BrandDialogProps = {
	editing: boolean
	favorites: string[]
	onToggle: (id: string) => void
	onMove: (id: string, delta: number) => void
	onChoose: (brand: Brand) => void
	onClose: () => void
}

export default function BrandDialog({
	editing,
	favorites,
	onToggle,
	onMove,
	onChoose,
	onClose,
}: BrandDialogProps) {
	const [category, setCategory] = useState<CategoryId>('all')
	const [editMode, setEditMode] = useState(editing)
	const { register, control } = useForm<{ query: string }>({
		defaultValues: { query: '' },
	})
	const query = useWatch({ control, name: 'query' }).trim().toLowerCase()
	const available = editMode
		? favorites.flatMap(id => BRANDS.filter(b => b.id === id))
		: BRANDS
	const brands = available.filter(
		b =>
			(category === 'all' || b.category === category) &&
			[b.name, b.id, b.query].some(v => v.toLowerCase().includes(query)),
	)

	return (
		<Modal
			title={editMode ? '즐겨찾기 편집' : '브랜드 둘러보기'}
			kicker='나만의 빠른 검색'
			onClose={onClose}
			footer='즐겨찾기는 이 기기에 저장돼요. 로그인은 필요 없어요.'
		>
			<p className='dialog-intro'>
				{editMode
					? '순서를 바꾸거나 별표를 눌러 즐겨찾기를 정리하세요.'
					: '자주 찾는 브랜드는 별표를 눌러 저장하세요.'}
			</p>
			<div className='brand-filter'>
				<Icon name='search' />
				<input
					type='search'
					placeholder='브랜드 이름 찾기'
					aria-label='브랜드 목록에서 찾기'
					autoComplete='off'
					{...register('query')}
				/>
			</div>
			{!editMode && (
				<div className='category-tabs' aria-label='브랜드 카테고리'>
					{CATEGORIES.map(c => (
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
			)}
			<div className='brand-list'>
				{brands.map(b => (
					<div key={b.id} className='brand-row'>
						<button
							className='brand-row-main'
							aria-label={`주변 ${b.name} 검색`}
							onClick={() => onChoose(b)}
						>
							<BrandMark brand={b} />
							<span className='brand-row-copy'>
								<span className='brand-row-name'>{b.name}</span>
								<span className='brand-row-desc'>{b.description}</span>
							</span>
						</button>
						{editMode && (
							<span className='move-buttons'>
								<button
									className='move-button up'
									aria-label={`${b.name} 앞으로 이동`}
									disabled={favorites[0] === b.id}
									onClick={() => onMove(b.id, -1)}
								>
									<Icon name='chevron' />
								</button>
								<button
									className='move-button down'
									aria-label={`${b.name} 뒤로 이동`}
									disabled={favorites.at(-1) === b.id}
									onClick={() => onMove(b.id, 1)}
								>
									<Icon name='chevron' />
								</button>
							</span>
						)}
						<button
							className='star-toggle'
							aria-label={`${b.name} 즐겨찾기 ${favorites.includes(b.id) ? '해제' : '추가'}`}
							aria-pressed={favorites.includes(b.id)}
							onClick={() => onToggle(b.id)}
						>
							<Icon name='star' />
						</button>
					</div>
				))}
				{!brands.length && (
					<div className='empty-state'>
						<h3>
							{editMode && !favorites.length
								? '아직 즐겨찾는 브랜드가 없어요'
								: '일치하는 브랜드가 없어요'}
						</h3>
						<p>
							{editMode
								? '브랜드 둘러보기에서 자주 찾는 곳을 추가하세요.'
								: '목록에 없는 장소는 홈 검색창에서 직접 찾아보세요.'}
						</p>
						{editMode && (
							<button
								className='retry-button'
								onClick={() => setEditMode(false)}
							>
								브랜드 둘러보기
							</button>
						)}
					</div>
				)}
			</div>
		</Modal>
	)
}
