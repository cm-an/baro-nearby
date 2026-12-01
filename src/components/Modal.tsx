'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import Icon from './Icon'

export type ModalProps = {
	title: string
	kicker: string
	onClose: () => void
	children: ReactNode
	className?: string
	footer?: string
}

export default function Modal({
	title,
	kicker,
	onClose,
	children,
	className = '',
	footer,
}: ModalProps) {
	const ref = useRef<HTMLDialogElement>(null)
	useEffect(() => {
		const dialog = ref.current!
		const trigger =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null
		dialog.showModal()
		return () => {
			dialog.close()
			if (trigger?.isConnected) trigger.focus({ preventScroll: true })
		}
	}, [])
	return (
		<dialog
			ref={ref}
			className={`app-dialog ${className}`}
			aria-label={title}
			onCancel={event => {
				event.preventDefault()
				onClose()
			}}
			onClick={event => {
				if (event.target !== ref.current) return
				const rect = ref.current.getBoundingClientRect()
				if (
					event.clientX < rect.left ||
					event.clientX > rect.right ||
					event.clientY < rect.top ||
					event.clientY > rect.bottom
				)
					onClose()
			}}
		>
			<div className='dialog-header'>
				<div>
					<p className='dialog-kicker'>{kicker}</p>
					<h2>{title}</h2>
				</div>
				<button
					className='icon-button'
					aria-label={`${title} 닫기`}
					onClick={onClose}
				>
					<Icon name='close' />
				</button>
			</div>
			{children}
			{footer && <div className='dialog-bottom'>{footer}</div>}
		</dialog>
	)
}
