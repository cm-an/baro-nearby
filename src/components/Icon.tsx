export type IconName =
	| 'search'
	| 'pin'
	| 'eye'
	| 'eye-off'
	| 'locate'
	| 'plus'
	| 'close'
	| 'star'
	| 'chevron'
	| 'refresh'
	| 'info'
	| 'route'
	| 'phone'
	| 'grid'
	| 'chart'
	| 'calendar'
	| 'check'
	| 'trash'
	| 'pencil'

export default function Icon({
	name,
	className = '',
}: {
	name: IconName
	className?: string
}) {
	return (
		<svg className={`icon ${className}`} aria-hidden='true'>
			<use href={`/icons.svg#i-${name}`} />
		</svg>
	)
}
