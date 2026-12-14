import type { TravelIndex } from './travel.ts'
import {
	isTravelDate,
	todayTravelDate,
	type TravelPlace,
} from './travelPlaces.ts'

export type TravelProvinceStats = {
	provinceId: string
	name: string
	visitedPlaceCount: number
	visitedDistrictCount: number
	totalDistrictCount: number
	percentage: number
}

export type TravelStats = {
	year: number
	today: string
	visitedPlaceCount: number
	visitedDistrictCount: number
	unknownRegionPlaceCount: number
	undatedPlaceCount: number
	provinceRows: TravelProvinceStats[]
}

/**
 * Annual statistics use dated visits from the whole record, including visits
 * hidden from the timeline. A saved address or an undated map colour cannot
 * establish which year a person visited it.
 *
 * Pass one captured local date from the UI so all totals use the same boundary.
 * Province percentages mean district coverage, not a share of all visits.
 */
export function buildTravelStats(
	index: Pick<TravelIndex, 'nodes' | 'byId'>,
	places: readonly TravelPlace[],
	placeDistricts: ReadonlyMap<string, string>,
	today = todayTravelDate(),
): TravelStats {
	if (!isTravelDate(today))
		throw new RangeError('통계 기준 날짜를 확인해주세요.')
	const year = Number(today.slice(0, 4))
	const start = `${today.slice(0, 4)}-01-01`
	const provinces = [
		...new Map(
			index.nodes
				.filter(region => region.level === 'province')
				.map(region => [region.id, region]),
		).values(),
	]
	const provinceRows: TravelProvinceStats[] = provinces.map(province => ({
		provinceId: province.id,
		name: province.name,
		visitedPlaceCount: 0,
		visitedDistrictCount: 0,
		totalDistrictCount: 0,
		percentage: 0,
	}))
	const rows = new Map(provinceRows.map(row => [row.provinceId, row]))
	const districts = new Map<string, string>()
	for (const region of index.nodes) {
		if (
			region.level !== 'district' ||
			!region.parentId ||
			!rows.has(region.parentId) ||
			districts.has(region.id)
		)
			continue
		districts.set(region.id, region.parentId)
		rows.get(region.parentId)!.totalDistrictCount++
	}
	// A duplicate source place must neither inflate counts nor hide a dated visit
	// merely because an earlier duplicate had no visit dates.
	const visitsByPlace = new Map<
		string,
		{ hasValidDate: boolean; visitedThisYear: boolean }
	>()
	for (const place of places) {
		const entry = visitsByPlace.get(place.id) || {
			hasValidDate: false,
			visitedThisYear: false,
		}
		for (const visit of place.visits || []) {
			if (!isTravelDate(visit.date)) continue
			entry.hasValidDate = true
			if (visit.date >= start && visit.date <= today)
				entry.visitedThisYear = true
		}
		visitsByPlace.set(place.id, entry)
	}
	let visitedPlaceCount = 0
	let unknownRegionPlaceCount = 0
	let undatedPlaceCount = 0
	const visitedDistricts = new Set<string>()
	for (const [placeId, visit] of visitsByPlace) {
		if (!visit.hasValidDate) undatedPlaceCount++
		if (!visit.visitedThisYear) continue
		visitedPlaceCount++
		const districtId = placeDistricts.get(placeId)
		const provinceId = districtId && districts.get(districtId)
		const district = districtId ? index.byId.get(districtId) : undefined
		if (
			!districtId ||
			!provinceId ||
			district?.level !== 'district' ||
			district.parentId !== provinceId
		) {
			unknownRegionPlaceCount++
			continue
		}
		const row = rows.get(provinceId)!
		row.visitedPlaceCount++
		if (!visitedDistricts.has(districtId)) {
			visitedDistricts.add(districtId)
			row.visitedDistrictCount++
		}
	}
	for (const row of provinceRows)
		row.percentage = row.totalDistrictCount
			? (row.visitedDistrictCount / row.totalDistrictCount) * 100
			: 0
	return {
		year,
		today,
		visitedPlaceCount,
		visitedDistrictCount: visitedDistricts.size,
		unknownRegionPlaceCount,
		undatedPlaceCount,
		provinceRows,
	}
}
