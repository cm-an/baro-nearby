'use client'

import Image from 'next/image'
import { useState, type CSSProperties } from 'react'
import type { Brand } from '../model/types'

export default function BrandMark({ brand }: { brand: Brand }) {
	const [failedSrc, setFailedSrc] = useState<string>()
	const logoSrc = brand.logoSrc !== failedSrc ? brand.logoSrc : undefined

	return (
		<span
			className={`brand-mark ${logoSrc ? 'has-brand-logo' : ''}`}
			aria-hidden='true'
			style={
				{
					'--brand-color': brand.color,
					'--brand-bg': brand.bg,
				} as CSSProperties
			}
		>
			{logoSrc ? (
				<Image
					src={logoSrc}
					alt=''
					width={64}
					height={64}
					className='brand-logo'
					unoptimized
					onError={() => setFailedSrc(logoSrc)}
				/>
			) : (
				brand.mark
			)}
		</span>
	)
}
