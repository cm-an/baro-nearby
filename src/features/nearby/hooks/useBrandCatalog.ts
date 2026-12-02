'use client'

import { useEffect, useState } from 'react'
import {
	BASIC_CATALOG,
	CATALOG_URL,
	CATALOG_CACHE_KEY,
	parseBrandCatalog,
	mergeBrands,
	requestBrandCatalog,
	type BrandCatalog,
} from '../model/brandCatalog'

export function useBrandCatalog() {
	const [attempt, setAttempt] = useState(0)
	const [state, setState] = useState({
		catalog: BASIC_CATALOG,
		legacyBrands: BASIC_CATALOG.brands,
		ready: false,
		stale: false,
		settled: false,
	})
	useEffect(() => {
		const controller = new AbortController()
		let catalog: BrandCatalog = BASIC_CATALOG,
			legacyBrands = BASIC_CATALOG.brands
		let source: 'basic' | 'cached' | 'remote' = 'basic',
			ready = false,
			stale = false,
			settled = false
		try {
			const cached = localStorage.getItem(CATALOG_CACHE_KEY)
			if (cached) {
				catalog = parseBrandCatalog(JSON.parse(cached))
				source = 'cached'
			}
		} catch {
			/* 저장 공간 없이도 목록을 불러올 수 있다. */
		}
		const publish = () => {
			if (!controller.signal.aborted)
				setState(previous => ({
					catalog,
					legacyBrands,
					ready: previous.ready || ready,
					stale,
					settled,
				}))
		}
		void requestBrandCatalog(
			new URL('/catalog/brands.json', window.location.href).href,
			controller.signal,
		)
			.then(local => {
				legacyBrands = local.brands
				if (source === 'basic') catalog = local
			})
			.catch(() => {})
			.finally(() => {
				ready = true
				publish()
			})
		void requestBrandCatalog(
			process.env.NEXT_PUBLIC_BRAND_CATALOG_URL || CATALOG_URL,
			controller.signal,
		)
			.then(remote => {
				if (controller.signal.aborted) return
				catalog = {
					...remote,
					brands: mergeBrands(
						remote.brands,
						BASIC_CATALOG.brands.filter(
							brand => !remote.brands.some(item => item.id === brand.id),
						),
					),
					categories: [
						...new Map(
							[...BASIC_CATALOG.categories, ...remote.categories].map(c => [
								c.id,
								c,
							]),
						).values(),
					],
				}
				source = 'remote'
				settled = true
				stale = false
				try {
					localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(catalog))
				} catch {}
				publish()
			})
			.catch(() => {
				settled = true
				stale = true
				publish()
			})
		return () => controller.abort()
	}, [attempt])
	return { ...state, retry: () => setAttempt(value => value + 1) }
}
