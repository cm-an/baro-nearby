'use client'

import {
	useEffect,
	useRef,
	useState,
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
} from 'react'

export function useTravelDrawer() {
	const drawer = useRef<HTMLElement>(null)
	const drawerToggle = useRef<HTMLButtonElement>(null)
	const drawerDrag = useRef<{
		id: number
		y: number
		height: number
		min: number
		max: number
		moved: boolean
	} | null>(null)
	const suppressDrawerClick = useRef(false)
	const [mobile, setMobile] = useState(false)
	const [drawerOpen, setDrawerOpen] = useState(false)
	useEffect(() => {
		const media = window.matchMedia('(max-width: 700px)')
		const update = () => setMobile(media.matches)
		update()
		media.addEventListener('change', update)
		return () => media.removeEventListener('change', update)
	}, [])
	function startDrawerDrag(event: PointerEvent<HTMLButtonElement>) {
		if (!mobile || !event.isPrimary || event.button !== 0) return
		const element = drawer.current!
		const min = 80 + parseFloat(getComputedStyle(element).paddingBottom)
		drawerDrag.current = {
			id: event.pointerId,
			y: event.clientY,
			height: element.getBoundingClientRect().height,
			min,
			max: Math.max(
				min,
				Math.min(
					340,
					element.closest<HTMLElement>('.travel-mode')!.clientHeight * 0.52,
				),
			),
			moved: false,
		}
		suppressDrawerClick.current = false
		event.currentTarget.setPointerCapture(event.pointerId)
	}
	function moveDrawerDrag(event: PointerEvent<HTMLButtonElement>) {
		const gesture = drawerDrag.current
		if (!gesture || gesture.id !== event.pointerId) return
		const delta = gesture.y - event.clientY
		if (!gesture.moved && Math.abs(delta) < 6) return
		gesture.moved = true
		drawer.current!.dataset.dragging = 'true'
		drawer.current!.style.height = `${Math.max(gesture.min, Math.min(gesture.max, gesture.height + delta))}px`
	}
	function finishDrawerDrag(
		event: PointerEvent<HTMLButtonElement>,
		cancelled = false,
	) {
		const gesture = drawerDrag.current
		if (!gesture || gesture.id !== event.pointerId) return
		drawerDrag.current = null
		suppressDrawerClick.current = !cancelled && gesture.moved
		if (!cancelled && gesture.moved) {
			const delta = gesture.y - event.clientY
			setDrawerOpen(
				Math.abs(delta) > 32
					? delta > 0
					: gesture.height + delta > (gesture.min + gesture.max) / 2,
			)
		}
		drawer.current!.style.removeProperty('height')
		delete drawer.current!.dataset.dragging
		if (event.currentTarget.hasPointerCapture(event.pointerId))
			event.currentTarget.releasePointerCapture(event.pointerId)
	}
	function onDrawerKeyDown(event: KeyboardEvent<HTMLElement>) {
		if (mobile && drawerOpen && event.key === 'Escape') {
			event.preventDefault()
			setDrawerOpen(false)
			drawerToggle.current?.focus({ preventScroll: true })
		}
	}
	function onToggleClick(event: MouseEvent<HTMLButtonElement>) {
		const dragged = suppressDrawerClick.current
		suppressDrawerClick.current = false
		if (dragged && event.detail > 0) return
		setDrawerOpen(value => !value)
	}
	function onToggleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
		if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
			event.preventDefault()
			setDrawerOpen(event.key === 'ArrowUp')
		}
	}
	return {
		drawer,
		drawerToggle,
		mobile,
		drawerOpen,
		setDrawerOpen,
		onDrawerKeyDown,
		drawerToggleHandlers: {
			onClick: onToggleClick,
			onPointerDown: startDrawerDrag,
			onPointerMove: moveDrawerDrag,
			onPointerUp: (event: PointerEvent<HTMLButtonElement>) =>
				finishDrawerDrag(event),
			onPointerCancel: (event: PointerEvent<HTMLButtonElement>) =>
				finishDrawerDrag(event, true),
			onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) =>
				finishDrawerDrag(event, true),
			onKeyDown: onToggleKeyDown,
		},
	}
}
