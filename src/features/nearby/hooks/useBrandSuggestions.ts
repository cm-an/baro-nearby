'use client'

import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@features/account/AuthProvider'
import {
	brandSuggestions,
	FRANCHISE_PAGE_SIZE,
	franchiseQuery,
	requestFranchiseBrands,
} from '../model/franchiseBrands'
import type { Brand, Favorite } from '../model/types'

type Page = {
	query: string
	offset: number
	brands: Brand[]
	status: 'loading' | 'error' | 'ready' | 'more'
}

function firstPage(query: string): Page {
	return { query, offset: 0, brands: [], status: query ? 'loading' : 'ready' }
}

export function useBrandSuggestions(
	input: string,
	catalog: Brand[],
	favorites: Favorite[],
) {
	const { configured, supabaseUrl, publicKey } = useAuth()
	const query = configured ? franchiseQuery(input) : ''
	const [page, setPage] = useState(() => firstPage(query))
	useEffect(() => {
		if (query !== page.query) {
			setPage(firstPage(query))
			return
		}
		if (page.status !== 'loading') return
		const controller = new AbortController()
		const timer = setTimeout(
			async () => {
				try {
					const result = await requestFranchiseBrands(
						supabaseUrl,
						publicKey,
						query,
						page.offset,
						AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
					)
					if (controller.signal.aborted) return
					setPage({
						...page,
						brands: [...page.brands, ...result.brands],
						status: result.more ? 'more' : 'ready',
					})
				} catch {
					if (!controller.signal.aborted) setPage({ ...page, status: 'error' })
				}
			},
			page.offset ? 0 : 300,
		)
		return () => {
			clearTimeout(timer)
			controller.abort()
		}
	}, [page, query, supabaseUrl, publicKey])

	const suggestions = useMemo(
		() =>
			brandSuggestions(
				input,
				catalog,
				favorites,
				query === page.query ? page.brands : [],
			),
		[input, catalog, favorites, query, page],
	)
	return {
		...suggestions,
		status: page.query === query ? page.status : firstPage(query).status,
		request: () =>
			setPage({
				...page,
				offset:
					page.status === 'more'
						? page.offset + FRANCHISE_PAGE_SIZE
						: page.offset,
				status: 'loading',
			}),
	}
}
