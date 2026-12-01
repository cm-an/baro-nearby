'use client'

import type { ComponentPropsWithoutRef } from 'react'
import Icon from './Icon'

export default function SaveButton({
	onClick,
	children,
	...props
}: ComponentPropsWithoutRef<'button'>) {
	return (
		<button
			type='button'
			{...props}
			onClick={event => {
				onClick?.(event)
				const star = event.currentTarget.querySelector('.save-star')
				star?.getAnimations().forEach(animation => animation.cancel())
				if (
					event.defaultPrevented ||
					window.matchMedia('(prefers-reduced-motion: reduce)').matches
				)
					return
				star?.animate(
					[
						{ transform: 'scale(0.76)', offset: 0 },
						{ transform: 'scale(1.24)', offset: 0.32 },
						{ transform: 'scale(0.93)', offset: 0.54 },
						{ transform: 'scale(1.05)', offset: 0.74 },
						{ transform: 'scale(1)', offset: 1 },
					],
					{ duration: 480, easing: 'ease-out' },
				)
			}}
		>
			<Icon name='star' className='save-star' />
			{children}
		</button>
	)
}
