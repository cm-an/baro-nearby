import type { CSSProperties } from 'react'
import type { Brand } from '../model/types'

export default function BrandMark({ brand }: { brand: Brand }) {
	return (
		<span
			className='brand-mark'
			style={
				{
					'--brand-color': brand.color,
					'--brand-bg': brand.bg,
				} as CSSProperties
			}
		>
			{brand.mark}
		</span>
	)
}
