'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { useWatch, type UseFormReturn } from 'react-hook-form'
import Icon from '@components/Icon'
import { useBrandSuggestions } from '../hooks/useBrandSuggestions'
import { createSearchFavorite } from '../model/favorites'
import type { Brand, Favorite } from '../model/types'
import BrandMark from './BrandMark'

export function BrandSuggestionStatus({
	status,
	request,
}: Pick<ReturnType<typeof useBrandSuggestions>, 'status' | 'request'>) {
	if (status === 'ready') return null
	return (
		<div className='franchise-status' role='status'>
			{status === 'loading' ? (
				'브랜드를 찾고 있어요…'
			) : (
				<>
					{status === 'error' && '브랜드를 불러오지 못했어요.'}
					<button type='button' className='text-button' onClick={request}>
						{status === 'more' ? '브랜드 더 보기' : '다시 시도'}
					</button>
				</>
			)}
		</div>
	)
}

export default function BrandSearch({
	form,
	brands,
	favorites,
	onChoose,
	notify,
}: {
	form: UseFormReturn<{ query: string }>
	brands: Brand[]
	favorites: Favorite[]
	onChoose: (brand: Brand) => void
	notify: (message: string) => void
}) {
	const { register, control, handleSubmit, setFocus } = form
	const [open, setOpen] = useState(false)
	const query = useWatch({ control, name: 'query' }).trim()
	const visible = open && !!query
	const suggestions = useBrandSuggestions(
		visible ? query : '',
		brands,
		favorites,
	)
	const field = useRef<HTMLFormElement>(null)
	const list = useRef<HTMLDivElement>(null)

	// 짧은 화면에서는 검색 패널 자체가 스크롤된다. 제안 목록은 입력칸 아래에서
	// 보이는 영역 안에 놓고, 모바일 키보드가 열릴 때도 높이를 다시 맞춘다.
	useLayoutEffect(() => {
		if (!visible) return
		const form = field.current!
		const panel = list.current!
		const viewport = window.visualViewport
		function align() {
			const rect = form.getBoundingClientRect()
			const top = rect.bottom + 6
			const bottom = viewport
				? viewport.height + viewport.offsetTop
				: window.innerHeight
			panel.style.top = top + 'px'
			panel.style.left = rect.left + 'px'
			panel.style.width = rect.width + 'px'
			panel.style.maxHeight = Math.min(360, bottom - top - 12) + 'px'
		}
		function dismiss(event: Event) {
			if (!form.contains(event.target as Node)) setOpen(false)
		}
		align()
		document.addEventListener('pointerdown', dismiss)
		document.addEventListener('focusin', dismiss)
		window.addEventListener('resize', align)
		window.addEventListener('scroll', align, true)
		viewport?.addEventListener('resize', align)
		viewport?.addEventListener('scroll', align)
		return () => {
			document.removeEventListener('pointerdown', dismiss)
			document.removeEventListener('focusin', dismiss)
			window.removeEventListener('resize', align)
			window.removeEventListener('scroll', align, true)
			viewport?.removeEventListener('resize', align)
			viewport?.removeEventListener('scroll', align)
		}
	}, [visible, query])

	function select(brand: Brand) {
		setOpen(false)
		onChoose(brand)
	}
	return (
		<form
			ref={field}
			className='search-box'
			role='search'
			onSubmit={handleSubmit(({ query }) => {
				if (!query.trim()) return setFocus('query')
				const search = suggestions.exact || createSearchFavorite(query, brands)
				if (search) select(search)
				else notify('1~60글자의 가게 이름이나 검색어를 입력해 주세요.')
			})}
			onKeyDown={event => {
				if (!visible || event.nativeEvent.isComposing) return
				if (event.key === 'Escape') {
					event.preventDefault()
					setFocus('query')
					setOpen(false)
				}
				if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
					const buttons = [...list.current!.querySelectorAll('button')]
					const index = buttons.indexOf(event.target as HTMLButtonElement)
					event.preventDefault()
					if (event.key === 'ArrowUp' && index === 0) setFocus('query')
					else
						buttons[
							event.key === 'ArrowDown'
								? index + 1
								: index < 0
									? buttons.length - 1
									: index - 1
						]?.focus()
				}
			}}
		>
			<Icon name='search' />
			<input
				type='search'
				placeholder='브랜드나 장소를 찾아보세요'
				aria-label='주변에서 찾을 브랜드나 장소'
				aria-controls={visible ? 'brand-suggestions' : undefined}
				maxLength={60}
				autoComplete='off'
				enterKeyHint='search'
				onFocus={() => setOpen(true)}
				onClick={() => setOpen(true)}
				{...register('query', { onChange: () => setOpen(true) })}
			/>
			<button type='submit' className='search-submit' aria-label='장소 검색'>
				검색
			</button>
			{visible && (
				<div
					id='brand-suggestions'
					className='brand-suggestions'
					role='group'
					aria-label='브랜드 제안'
					ref={list}
					key={query}
				>
					{suggestions.items.map(brand => (
						<button
							key={brand.id}
							type='button'
							className='brand-row-main'
							aria-label={'주변 ' + brand.name + ' 검색'}
							onClick={() => select(brand)}
						>
							<BrandMark brand={brand} />
							<span className='brand-row-copy'>
								<span className='brand-row-name'>{brand.name}</span>
								<span className='brand-row-desc'>
									{brand.description || brand.query}
								</span>
							</span>
							<Icon name='chevron' className='small' />
						</button>
					))}
					{suggestions.status === 'ready' && (
						<p
							role='status'
							className={
								suggestions.items.length ? 'sr-only' : 'franchise-status'
							}
						>
							{suggestions.items.length
								? '추천 브랜드 ' +
									suggestions.items.length +
									'개. 방향키로 선택하세요.'
								: '일치하는 브랜드가 없어요. 검색을 눌러 장소를 찾아보세요.'}
						</p>
					)}
					<BrandSuggestionStatus {...suggestions} />
				</div>
			)}
		</form>
	)
}
