'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import Icon from '@components/Icon'
import { createMap } from '../maps/createMap'
import type { MapController } from '../model/types'
import {
	TRAVEL_KEY,
	loadTravelIndex,
	loadTravelGeometry,
	regionBounds,
	restoreTravelRecord,
	toggleTravelVisit,
	visitCounts,
	visitLabel,
	visitState,
	type Region,
	type RegionFeature,
	type TravelIndex,
	type TravelRecord,
} from '../model/travel'

let volatileRecord: TravelRecord | null = null

export default function TravelMode({ onClose }: { onClose: () => void }) {
	const [index, setIndex] = useState<TravelIndex | null>(null)
	const [error, setError] = useState('')
	const [attempt, setAttempt] = useState(0)
	useEffect(() => {
		const controller = new AbortController()
		const timeout = setTimeout(() => controller.abort(), 20000)
		setError('')
		loadTravelIndex(controller.signal)
			.then(setIndex)
			.catch(() => {
				if (!controller.signal.aborted)
					setError('지역 정보를 불러오지 못했어요. 다시 시도해주세요.')
			})
			.finally(() => clearTimeout(timeout))
		const abort = () =>
			setError('지역 정보의 응답이 늦어요. 다시 시도해주세요.')
		controller.signal.addEventListener('abort', abort, { once: true })
		return () => {
			clearTimeout(timeout)
			controller.signal.removeEventListener('abort', abort)
			controller.abort()
		}
	}, [attempt])
	if (index) return <TravelMap index={index} onClose={onClose} />
	return (
		<main className='travel-loading'>
			<h1>나의 여행 지도</h1>
			<p role='status'>{error || '대한민국 지역 지도를 준비하고 있어요…'}</p>
			{error && (
				<button className='retry-button' onClick={() => setAttempt(v => v + 1)}>
					다시 시도
				</button>
			)}
			<button className='text-button' onClick={onClose}>
				주변 매장으로 돌아가기
			</button>
		</main>
	)
}

function TravelMap({
	index,
	onClose,
}: {
	index: TravelIndex
	onClose: () => void
}) {
	const container = useRef<HTMLDivElement>(null)
	const backButton = useRef<HTMLButtonElement>(null)
	const [map, setMap] = useState<MapController | null>(null)
	const [mapError, setMapError] = useState('')
	const [mapAttempt, setMapAttempt] = useState(0)
	const [path, setPath] = useState<string[]>([])
	const [selectedId, setSelectedId] = useState<string | null>(null)
	const [data, setData] = useState<{
		key: string
		features: RegionFeature[]
		error?: string
	} | null>(null)
	const [attempt, setAttempt] = useState(0)
	const [record, setRecord] = useState<TravelRecord>({
		version: 1,
		boundaryVersion: index.boundaryVersion,
		visitedTownIds: [],
	})
	const [ready, setReady] = useState(false)
	const [readOnly, setReadOnly] = useState(false)
	const [storageWarning, setStorageWarning] = useState('')
	const form = useForm<{ region: string }>({ defaultValues: { region: '' } })
	const parentId = path[path.length - 1] || null
	const key = parentId || 'korea'
	const parent = parentId ? index.byId.get(parentId)! : null
	const sameExtent = (a: Region, b: Region) =>
		a.bounds.every((v, i) => Math.abs(v - b.bounds[i]) < 0.0001)
	const duplicate =
		path.length === 2 &&
		sameExtent(index.byId.get(path[0])!, index.byId.get(path[1])!)
	const visiblePath = duplicate ? path.slice(0, 1) : path
	const selected = selectedId ? index.byId.get(selectedId) : undefined
	const regions = index.children.get(parentId) || []
	const counts = useMemo(
		() => visitCounts(index, record.visitedTownIds),
		[index, record],
	)
	const provinces = index.children.get(null)!
	const total = parent
		? index.totals.get(parent.id)!
		: index.nodes.filter(n => n.level === 'town').length
	const visited = parent
		? counts.get(parent.id) || 0
		: provinces.reduce((sum, p) => sum + (counts.get(p.id) || 0), 0)
	const current = data?.key === key ? data : null
	const loading = !current
	const events = useRef({ choose, clear: () => setSelectedId(null) })
	events.current = { choose, clear: () => setSelectedId(null) }
	useEffect(() => {
		backButton.current?.focus({ preventScroll: true })
		if (volatileRecord?.boundaryVersion === index.boundaryVersion) {
			setRecord(volatileRecord)
			setStorageWarning(
				'기기에 저장할 수 없어 이번 방문에서만 기록이 유지돼요.',
			)
			setReady(true)
			return
		}
		try {
			const restored = restoreTravelRecord(
				localStorage.getItem(TRAVEL_KEY),
				index.boundaryVersion,
			)
			setRecord(restored.record)
			setReadOnly(restored.readOnly)
			setStorageWarning(restored.warning)
		} catch {
			setStorageWarning(
				'기기에 저장할 수 없어 이번 방문에서만 기록이 유지돼요.',
			)
		}
		setReady(true)
	}, [index.boundaryVersion])
	useEffect(() => {
		const controller = new AbortController()
		let instance: MapController | null = null
		setMapError('')
		createMap(
			container.current!,
			{ lat: 36.2, lng: 127.8 },
			() => {},
			() => events.current.clear(),
			controller.signal,
			{ plain: true },
		)
			.then(value => {
				if (controller.signal.aborted) return value.destroy()
				instance = value
				setMap(value)
			})
			.catch(error => {
				if (!controller.signal.aborted)
					setMapError(
						error instanceof Error
							? error.message
							: '지도를 불러오지 못했어요.',
					)
			})
		return () => {
			controller.abort()
			instance?.destroy()
			setMap(null)
		}
	}, [mapAttempt])
	useEffect(() => {
		const controller = new AbortController()
		let timedOut = false
		const timeout = setTimeout(() => {
			timedOut = true
			controller.abort()
		}, 20000)
		loadTravelGeometry(index, parentId, controller.signal)
			.then(features => {
				if (!controller.signal.aborted) setData({ key, features })
			})
			.catch(error => {
				if (!controller.signal.aborted || timedOut)
					setData({
						key,
						features: [],
						error: timedOut
							? '지역 경계의 응답이 늦어요. 다시 시도해주세요.'
							: error instanceof Error
								? error.message
								: '경계를 불러오지 못했어요.',
					})
			})
			.finally(() => clearTimeout(timeout))
		return () => {
			clearTimeout(timeout)
			controller.abort()
		}
	}, [index, parentId, key, attempt])
	useEffect(() => {
		form.reset({ region: selectedId || '' })
	}, [parentId, selectedId, form.reset])
	useEffect(() => {
		if (!map) return
		const features = current?.error ? [] : current?.features || []
		map.showRegions(
			features.map(feature => {
				const region = index.byId.get(feature.properties.id)!
				return {
					region,
					geometry: feature.geometry,
					state: visitState(
						counts.get(region.id) || 0,
						index.totals.get(region.id)!,
					),
					selected: selectedId === region.id,
				}
			}),
			id => events.current.choose(id),
		)
	}, [map, current, index, counts, selectedId])
	useEffect(() => {
		if (!map || !container.current) return
		const bounds = selected?.bounds || parent?.bounds || regionBounds(provinces)
		map.fitBounds(bounds)
		const observer = new ResizeObserver(() => map.fitBounds(bounds))
		observer.observe(container.current)
		return () => observer.disconnect()
	}, [map, parent, provinces, selected])
	function navigate(next: string[]) {
		setPath(next)
		setSelectedId(null)
	}
	function choose(id: string) {
		const region = index.byId.get(id)
		if (
			!region ||
			region.parentId !== parentId ||
			!current?.features.length ||
			current.error
		)
			return
		if (region.level === 'town') {
			setSelectedId(id)
			return
		}
		const children = index.children.get(id) || []
		const next = [...path, id]
		if (
			region.level === 'province' &&
			children.length === 1 &&
			region.bounds.every(
				(v, i) => Math.abs(v - children[0].bounds[i]) < 0.0001,
			)
		)
			next.push(children[0].id)
		navigate(next)
	}
	function toggle() {
		if (!selected || !ready || readOnly) return
		const next = toggleTravelVisit(record, index, selected.id)
		setRecord(next)
		try {
			localStorage.setItem(TRAVEL_KEY, JSON.stringify(next))
			volatileRecord = null
			setStorageWarning('')
		} catch {
			volatileRecord = next
			setStorageWarning(
				'기기에 저장할 수 없어 이번 방문에서만 기록이 유지돼요.',
			)
		}
	}
	const nextLabel = !parent
		? '시·도'
		: parent.level === 'province'
			? '시·군·구'
			: '읍·면·동'
	const statusLabel = (region: Region) =>
		region.level === 'town'
			? counts.get(region.id)
				? '방문'
				: '미방문'
			: visitLabel[
					visitState(counts.get(region.id) || 0, index.totals.get(region.id)!)
				]
	const unknown = record.visitedTownIds.filter(
		id => index.byId.get(id)?.level !== 'town',
	).length
	return (
		<main className='travel-mode' aria-label='나의 여행 지도'>
			<header className='travel-header'>
				<div>
					<span className='travel-brand'>바로여기</span>
					<h1>나의 여행 지도</h1>
				</div>
				<button ref={backButton} className='travel-exit' onClick={onClose}>
					<Icon name='chevron' />
					주변 매장
				</button>
			</header>
			<section className='travel-map-panel' aria-label='대한민국 여행 지도'>
				<div
					ref={container}
					id='travel-map'
					aria-label='지역을 선택하는 여행 지도'
				/>
				<div className='travel-map-controls'>
					<button
						className='travel-mode-button'
						aria-pressed='true'
						onClick={onClose}
					>
						<Icon name='route' />
						여행
					</button>
					<button
						className='map-control'
						aria-label='여행 지도 확대'
						onClick={() => map?.zoom(1)}
					>
						<Icon name='plus' />
					</button>
					<button
						className='map-control minus'
						aria-label='여행 지도 축소'
						onClick={() => map?.zoom(-1)}
					>
						−
					</button>
				</div>
				{mapError && (
					<div className='travel-map-error' role='alert'>
						<p>{mapError}</p>
						<button
							className='retry-button'
							onClick={() => setMapAttempt(v => v + 1)}
						>
							지도 다시 불러오기
						</button>
					</div>
				)}
			</section>
			<section className='travel-card' aria-label='여행 지역과 방문 기록'>
				<nav className='travel-breadcrumb' aria-label='여행 지역 단계'>
					<button onClick={() => navigate([])}>대한민국</button>
					{visiblePath.map((id, i) => (
						<span key={id}>
							<Icon name='chevron' className='small' />
							<button
								onClick={() =>
									navigate(duplicate ? path : path.slice(0, i + 1))
								}
							>
								{index.byId.get(id)!.name}
							</button>
						</span>
					))}
				</nav>
				<div className='travel-progress'>
					<div>
						<h2>
							{selected?.name ||
								index.byId.get(visiblePath[visiblePath.length - 1])?.name ||
								'대한민국'}
						</h2>
						<p aria-live='polite'>
							{selected
								? `${statusLabel(selected)} · ${visiblePath.map(id => index.byId.get(id)!.name).join(' ')}`
								: `방문 ${visited.toLocaleString()} / ${total.toLocaleString()}개 동네`}
						</p>
					</div>
					{path.length > 0 && (
						<button
							className='text-button'
							onClick={() => {
								if (selectedId) setSelectedId(null)
								else navigate(duplicate ? [] : path.slice(0, -1))
							}}
						>
							한 단계 위로
						</button>
					)}
				</div>
				{selected ? (
					<label className='travel-visited'>
						<span>이 동네에 방문했어요</span>
						<input
							type='checkbox'
							checked={record.visitedTownIds.includes(selected.id)}
							disabled={!ready || readOnly}
							onChange={toggle}
						/>
						<span className='travel-check' aria-hidden='true'>
							✓
						</span>
					</label>
				) : (
					<p className='travel-instruction'>
						지도에서 {nextLabel} 지역을 선택해 들어가 보세요.
					</p>
				)}
				<div className='travel-region-picker'>
					<label htmlFor='travel-region'>지역 선택</label>
					<select
						id='travel-region'
						disabled={loading || !!current?.error}
						{...form.register('region', {
							onChange: event => choose(event.target.value),
						})}
					>
						<option value=''>{nextLabel} 선택</option>
						{regions.map(n => (
							<option key={n.id} value={n.id}>
								{n.name} · {statusLabel(n)}
							</option>
						))}
					</select>
				</div>
				{(loading || current?.error) && (
					<div className='travel-data-status' role='status'>
						{current?.error || '지역 경계를 불러오고 있어요…'}
						{current?.error && (
							<button
								className='text-button'
								onClick={() => {
									setData(null)
									setAttempt(v => v + 1)
								}}
							>
								다시 시도
							</button>
						)}
					</div>
				)}
				<div className='travel-legend' aria-label='방문 상태 범례'>
					<span>
						<i data-state='none' />
						미방문
					</span>
					<span>
						<i data-state='partial' />
						일부 방문
					</span>
					<span>
						<i data-state='all' />
						전체 방문
					</span>
				</div>
				{storageWarning && (
					<p className='travel-warning' role='status'>
						{storageWarning}
					</p>
				)}
				{unknown > 0 && (
					<p className='travel-warning'>
						현재 경계에서 찾지 못한 {unknown}개 기록은 원본으로 보관하고 있어요.
					</p>
				)}
				<p className='travel-source'>
					SGIS {index.source.date} 기준 · 이 브라우저에 저장
					<br />
					<a href='/travel/SOURCE.md' target='_blank' rel='noopener noreferrer'>
						경계 데이터 출처
					</a>
				</p>
			</section>
		</main>
	)
}
