'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import Icon from '@components/Icon'
import { createMap } from '../maps/createMap'
import type { MapController } from '../model/types'
import {
	TRAVEL_KEY,
	LEGACY_TRAVEL_KEY,
	loadTravelIndex,
	loadTravelGeometry,
	canSelectTravelRegion,
	regionBounds,
	restoreTravelRecord,
	toggleTravelVisit,
	visitCounts,
	visitLabel,
	visitState,
	type Region,
	type RegionFeature,
	type RegionDrawing,
	type TravelIndex,
	type TravelRecord,
} from '../model/travel'

let volatileRecord: TravelRecord | null = null
type TravelLayer = { key: string; features: RegionFeature[]; error?: string }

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
	const fittedMap = useRef<MapController | null>(null)
	const [mapError, setMapError] = useState('')
	const [mapAttempt, setMapAttempt] = useState(0)
	const [fitAttempt, setFitAttempt] = useState(0)
	const [zoomActions, setZoomActions] = useState({
		canZoomIn: true,
		canZoomOut: true,
	})
	const [path, setPath] = useState<string[]>([])
	const [selectedId, setSelectedId] = useState<string | null>(null)
	const [data, setData] = useState<TravelLayer | null>(null)
	const [displayed, setDisplayed] = useState<TravelLayer | null>(null)
	const [country, setCountry] = useState<RegionFeature[]>([])
	const [viewportKey, setViewportKey] = useState<string | null>(null)
	const [attempt, setAttempt] = useState(0)
	const [record, setRecord] = useState<TravelRecord>({
		version: 2,
		boundaryVersion: index.boundaryVersion,
		visitedDistrictIds: [],
	})
	const [ready, setReady] = useState(false)
	const [readOnly, setReadOnly] = useState(false)
	const [storageWarning, setStorageWarning] = useState('')
	const form = useForm<{ region: string }>({ defaultValues: { region: '' } })
	const parentId = path[path.length - 1] || null
	const key = parentId || 'korea'
	const parent = parentId ? index.byId.get(parentId)! : null
	const selected = selectedId ? index.byId.get(selectedId) : undefined
	const regions = index.children.get(parentId) || []
	const counts = useMemo(
		() => visitCounts(index, record.visitedDistrictIds),
		[index, record],
	)
	const provinces = index.children.get(null)!
	const total = parent
		? index.totals.get(parent.id)!
		: index.nodes.filter(n => n.level === 'district').length
	const visited = parent
		? counts.get(parent.id) || 0
		: provinces.reduce((sum, p) => sum + (counts.get(p.id) || 0), 0)
	const current = data?.key === key ? data : null
	const loading = !current || (!current.error && displayed?.key !== key)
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
			const saved = localStorage.getItem(TRAVEL_KEY)
			const restored = restoreTravelRecord(
				saved,
				index,
				saved === null ? localStorage.getItem(LEGACY_TRAVEL_KEY) : null,
			)
			setRecord(restored.record)
			setReadOnly(restored.readOnly)
			setStorageWarning(restored.warning)
			if (restored.migrated) {
				volatileRecord = restored.record
				localStorage.setItem(TRAVEL_KEY, JSON.stringify(restored.record))
				volatileRecord = null
			}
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
				if (!controller.signal.aborted) {
					setData({ key, features })
					if (parentId === null) setCountry(features)
				}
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
		if (current && !current.error && viewportKey === key) setDisplayed(current)
	}, [current, viewportKey, key])
	useEffect(() => {
		if (!map) return
		const draw = (feature: RegionFeature, context = false): RegionDrawing => {
			const region = index.byId.get(feature.properties.id)!
			return {
				region,
				geometry: feature.geometry,
				state: visitState(
					counts.get(region.id) || 0,
					index.totals.get(region.id)!,
				),
				selected:
					selectedId === region.id ||
					(displayed?.key !== key && region.id === parentId),
				context,
				interactive:
					canSelectTravelRegion(region, parentId) &&
					(region.level === 'province' || !loading),
			}
		}
		map.showRegions(
			[
				...(displayed && displayed.key !== 'korea'
					? country.map(feature => draw(feature, true))
					: []),
				...(displayed?.features || []).map(feature => draw(feature)),
			],
			id => events.current.choose(id),
		)
	}, [
		map,
		displayed,
		country,
		index,
		counts,
		selectedId,
		parentId,
		key,
		loading,
	])
	useEffect(() => {
		if (!map || !container.current) return
		let active = true
		const onComplete = () => {
			if (active) setViewportKey(key)
		}
		setViewportKey(null)
		const element = container.current
		const bounds = selected?.bounds || parent?.bounds || regionBounds(provinces)
		map.fitBounds(bounds, { animate: fittedMap.current === map, onComplete })
		fittedMap.current = map
		let width = element.clientWidth
		let height = element.clientHeight
		const observer = new ResizeObserver(() => {
			if (width === element.clientWidth && height === element.clientHeight)
				return
			width = element.clientWidth
			height = element.clientHeight
			map.fitBounds(bounds, { onComplete })
		})
		observer.observe(element)
		return () => {
			active = false
			observer.disconnect()
		}
	}, [map, parent, provinces, selected, key, fitAttempt])
	useEffect(() => map?.onZoomChange?.(setZoomActions), [map])
	function refit() {
		setViewportKey(null)
		setFitAttempt(value => value + 1)
	}
	function navigate(next: string[]) {
		setPath(next)
		setSelectedId(null)
		refit()
	}
	function goUp() {
		if (selectedId) setSelectedId(null)
		else {
			navigate(path.slice(0, -1))
			container.current?.focus({ preventScroll: true })
		}
	}
	function choose(id: string) {
		const region = index.byId.get(id)
		if (!region || !canSelectTravelRegion(region, parentId)) return
		if (region.level === 'district') {
			if (
				loading ||
				current?.error ||
				!current?.features.some(feature => feature.properties.id === id)
			)
				return
			setSelectedId(id)
			return
		}
		if (!country.some(feature => feature.properties.id === id)) return
		const children = index.children.get(id) || []
		navigate([id])
		if (
			region.level === 'province' &&
			children.length === 1 &&
			region.bounds.every(
				(v, i) => Math.abs(v - children[0].bounds[i]) < 0.0001,
			)
		)
			setSelectedId(children[0].id)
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
	const nextLabel = !parent ? '시·도' : '시·군·구'
	const backLabel =
		selected && parent
			? parent.name
					.replace(/^충청/, '충')
					.replace(/^경상/, '경')
					.replace(/^전라/, '전')
					.replace(/(특별자치[시도]|특별시|광역시|도)$/, '')
			: '전국'
	const statusLabel = (region: Region) =>
		region.level === 'district'
			? counts.get(region.id)
				? '방문'
				: '미방문'
			: visitLabel[
					visitState(counts.get(region.id) || 0, index.totals.get(region.id)!)
				]
	const unknown =
		record.visitedDistrictIds.filter(
			id => index.byId.get(id)?.level !== 'district',
		).length + (record.unmappedTownIds?.length || 0)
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
					tabIndex={0}
					aria-label='지역을 선택하는 여행 지도'
					aria-busy={loading || viewportKey !== key}
				/>
				{path.length > 0 && (
					<button
						type='button'
						className='travel-up-button'
						aria-label={
							selected && parent
								? `${parent.name} 지도로 돌아가기`
								: '대한민국 전체 지도로 돌아가기'
						}
						onClick={goUp}
					>
						<Icon name='chevron' />
						<span>{backLabel}</span>
					</button>
				)}
				{(selected || parent) && (
					<button
						type='button'
						className='travel-region-floating'
						aria-label={`${[parent?.name, selected?.name].filter(Boolean).join(' ')} 지도에 맞추기`}
						title='현재 지역에 맞추기'
						onClick={refit}
					>
						{selected && parent && <span>{parent.name}</span>}
						<strong>{selected?.name || parent!.name}</strong>
					</button>
				)}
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
						disabled={!map || !zoomActions.canZoomIn}
						onClick={() => map?.zoom(1)}
					>
						<Icon name='plus' />
					</button>
					<button
						className='map-control minus'
						aria-label='여행 지도 축소'
						disabled={!map || !zoomActions.canZoomOut}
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
					{path.map((id, i) => (
						<span key={id}>
							<Icon name='chevron' className='small' />
							<button onClick={() => navigate(path.slice(0, i + 1))}>
								{index.byId.get(id)!.name}
							</button>
						</span>
					))}
				</nav>
				<div className='travel-progress'>
					<div>
						<h2>{selected?.name || parent?.name || '대한민국'}</h2>
						<p aria-live='polite'>
							{selected
								? `${statusLabel(selected)} · ${path.map(id => index.byId.get(id)!.name).join(' ')}`
								: `방문 ${visited.toLocaleString()} / ${total.toLocaleString()}개 시·군·구`}
						</p>
					</div>
				</div>
				{selected ? (
					<label className='travel-visited'>
						<span>이 지역에 방문했어요</span>
						<input
							type='checkbox'
							checked={record.visitedDistrictIds.includes(selected.id)}
							disabled={!ready || readOnly || loading || !!current?.error}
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
						{current?.error ||
							(viewportKey !== key
								? `${parent?.name || '대한민국'} 지도로 이동하고 있어요…`
								: '지역 경계를 불러오고 있어요…')}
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
