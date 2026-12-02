'use client'

import { useEffect, useRef, useState } from 'react'
import {
	BRAND_GROUPS_KEY,
	restoreBrandGroups,
	serializeBrandGroups,
	upsertBrandGroup,
	type BrandGroup,
} from '../model/brandGroups'

export function useBrandGroups() {
	const [items, setItems] = useState<BrandGroup[]>([])
	const [ready, setReady] = useState(false)
	const [storageAvailable, setStorageAvailable] = useState(true)
	const current = useRef(items)
	useEffect(() => {
		try {
			current.current = restoreBrandGroups(
				localStorage.getItem(BRAND_GROUPS_KEY),
			)
			setItems(current.current)
		} catch {
			setStorageAvailable(false)
		}
		setReady(true)
	}, [])
	function persist(next: BrandGroup[]) {
		current.current = next
		setItems(next)
		try {
			localStorage.setItem(BRAND_GROUPS_KEY, serializeBrandGroups(next))
			setStorageAvailable(true)
			return true
		} catch {
			setStorageAvailable(false)
			return false
		}
	}
	return {
		items,
		ready,
		storageAvailable,
		save(
			value: BrandGroup,
		): { group: BrandGroup; persisted: boolean } | { error: string } {
			if (!ready) return { error: '브랜드 묶음을 불러온 후 다시 시도해주세요.' }
			try {
				const next = upsertBrandGroup(current.current, value)
				return {
					group: next.find(item => item.id === value.id)!,
					persisted: persist(next),
				}
			} catch (error) {
				return {
					error:
						error instanceof Error
							? error.message
							: '브랜드와 이름을 확인해주세요.',
				}
			}
		},
		remove(id: string) {
			return ready && persist(current.current.filter(item => item.id !== id))
		},
	}
}
