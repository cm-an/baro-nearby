'use client'

import { useEffect, useId, useRef, useState } from 'react'
import Icon from '@components/Icon'
import type { Region, TravelIndex } from '../model/travel'

type Props = {
	index: TravelIndex
	province: Region | null
	district?: Region
	backLabel?: string
	onBack: () => void
	onSelect: (id: string | null) => void
	focusedPlaceName?: string
	compactPlace?: boolean
	onRefit: () => void
}

export default function TravelRegionNavigation({
	index,
	province,
	district,
	backLabel,
	onBack,
	onSelect,
	focusedPlaceName,
	compactPlace,
	onRefit,
}: Props) {
	const [open, setOpen] = useState(false)
	const root = useRef<HTMLDivElement>(null)
	const picker = useRef<HTMLDivElement>(null)
	const trigger = useRef<HTMLButtonElement | null>(null)
	const districtButton = useRef<HTMLButtonElement>(null)
	const pickerId = useId()
	const provinces = index.children.get(null) || []
	const districts = province ? index.children.get(province.id) || [] : []
	useEffect(() => {
		if (!open) return
		function outside(event: globalThis.PointerEvent) {
			if (!root.current?.contains(event.target as Node)) setOpen(false)
		}
		document.addEventListener('pointerdown', outside)
		return () => document.removeEventListener('pointerdown', outside)
	}, [open])
	useEffect(() => {
		if (!open) return
		const list = picker.current?.querySelector(
			province ? '[data-district-list]' : '[data-province-list]',
		)
		const current = list?.querySelector<HTMLButtonElement>(
			'button[aria-current="location"]',
		)
		const target = current || list?.querySelector<HTMLButtonElement>('button')
		target?.focus({ preventScroll: true })
		current?.scrollIntoView({ block: 'nearest' })
		picker.current
			?.querySelector('[data-province-list] button[aria-current="location"]')
			?.scrollIntoView({ block: 'nearest' })
	}, [open, province?.id, district?.id])
	function close() {
		setOpen(false)
		const anchor = trigger.current?.isConnected
			? trigger.current
			: root.current?.querySelector<HTMLButtonElement>(
					'nav button[aria-current="location"]',
				)
		// Compact menus temporarily occupy the breadcrumb row.
		requestAnimationFrame(() => anchor?.focus({ preventScroll: true }))
	}
	function reveal(
		button: HTMLButtonElement,
		id: string | null,
		current: boolean,
	) {
		trigger.current = button
		if (open && current) {
			setOpen(false)
			return
		}
		onSelect(id)
		setOpen(true)
	}
	return (
		<div
			ref={root}
			className='travel-region-navigation'
			onKeyDown={event => {
				if (event.key !== 'Escape' || !open) return
				event.preventDefault()
				event.stopPropagation()
				close()
			}}
			onBlur={event => {
				if (
					event.relatedTarget &&
					!event.currentTarget.contains(event.relatedTarget)
				)
					setOpen(false)
			}}
		>
			<nav className='travel-region-path' aria-label='지도 지역 경로'>
				{backLabel && (
					<button
						type='button'
						className='travel-path-back'
						aria-label={backLabel}
						onClick={() => {
							setOpen(false)
							onBack()
						}}
					>
						<Icon name='chevron' />
					</button>
				)}
				<button
					type='button'
					className='travel-path-country'
					aria-label='전국 지도·시도 선택'
					aria-current={!province ? 'location' : undefined}
					aria-expanded={open && !province}
					aria-controls={pickerId}
					aria-haspopup='dialog'
					onClick={event => reveal(event.currentTarget, null, !province)}
				>
					전국
					{!province && <Icon name='chevron' className='travel-path-expand' />}
				</button>
				{province && (
					<>
						<Icon name='chevron' className='travel-path-separator' />
						<button
							type='button'
							aria-label={`${province.name} 지도·지역 선택`}
							title={province.name}
							aria-current={!district ? 'location' : undefined}
							aria-expanded={open && !district}
							aria-controls={pickerId}
							aria-haspopup='dialog'
							onClick={event =>
								reveal(event.currentTarget, province.id, !district)
							}
						>
							<span>
								{province.name
									.replace(/특별자치도$/, '도')
									.replace(/(특별|광역)시$/, '시')
									.replace(/특별자치시$/, '시')}
							</span>
						</button>
					</>
				)}
				{district && (
					<>
						<Icon name='chevron' className='travel-path-separator' />
						<button
							ref={districtButton}
							type='button'
							aria-label={`${district.name} 지도·시군구 선택`}
							title={district.name}
							aria-current='location'
							aria-expanded={open}
							aria-controls={pickerId}
							aria-haspopup='dialog'
							onClick={event => reveal(event.currentTarget, district.id, true)}
						>
							<span>{district.name}</span>
						</button>
					</>
				)}
			</nav>
			{focusedPlaceName && (
				<button
					type='button'
					className='travel-path-place'
					aria-label={`${focusedPlaceName} 지도에 맞추기`}
					onClick={onRefit}
				>
					<Icon name='pin' />
					<span>{compactPlace ? '장소 맞춤' : focusedPlaceName}</span>
				</button>
			)}
			{open && (
				<div
					id={pickerId}
					ref={picker}
					className='travel-region-menu'
					role='dialog'
					aria-label='여행 지역 선택'
				>
					<div className='travel-region-menu-heading'>
						<strong>이동할 지역 선택</strong>
						<button type='button' aria-label='지역 선택 닫기' onClick={close}>
							<Icon name='close' />
						</button>
					</div>
					<div
						className='travel-region-menu-columns'
						data-has-province={!!province}
					>
						<section aria-label='시·도 목록'>
							<h3>시·도</h3>
							<div className='travel-region-menu-list' data-province-list>
								{provinces.map(region => (
									<button
										type='button'
										key={region.id}
										aria-current={
											province?.id === region.id ? 'location' : undefined
										}
										onClick={() => onSelect(region.id)}
									>
										<span>{region.name}</span>
										{province?.id === region.id && (
											<span aria-hidden='true'>✓</span>
										)}
									</button>
								))}
							</div>
						</section>
						{province && (
							<section aria-label={`${province.name} 시·군·구 목록`}>
								<h3>시·군·구</h3>
								<div className='travel-region-menu-list' data-district-list>
									{districts.map(region => (
										<button
											type='button'
											key={region.id}
											aria-current={
												district?.id === region.id ? 'location' : undefined
											}
											onClick={() => {
												onSelect(region.id)
												setOpen(false)
												requestAnimationFrame(() =>
													districtButton.current?.focus({
														preventScroll: true,
													}),
												)
											}}
										>
											<span>{region.name}</span>
											{district?.id === region.id && (
												<span aria-hidden='true'>✓</span>
											)}
										</button>
									))}
								</div>
							</section>
						)}
					</div>
				</div>
			)}
		</div>
	)
}
