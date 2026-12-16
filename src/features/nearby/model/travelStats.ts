import type { Region, TravelIndex, TravelRecord } from './travel.ts'
import {
	isTravelDate,
	todayTravelDate,
	type TravelPlace,
} from './travelPlaces.ts'

export type TravelStatsDistrict = Pick<Region, 'id' | 'name'>

export type TravelProvinceStats = {
	provinceId: string
	name: string
	visitedPlaceCount: number
	visitedDistrictCount: number
	totalDistrictCount: number
	visitedDistricts: TravelStatsDistrict[]
	unvisitedDistricts: TravelStatsDistrict[]
	percentage: number
}

export type TravelStatsPeriod = 'current' | 'all' | number

export type TravelStats = {
	year: number | 'all'
	today: string
	startDate: string | null
	endDate: string
	visitedPlaceCount: number
	visitedDistrictCount: number
	unknownRegionPlaceCount: number
	undatedPlaceCount: number
	provinceRows: TravelProvinceStats[]
}

const districtCollator = new Intl.Collator('ko-KR')
function byDistrictName(a: TravelStatsDistrict, b: TravelStatsDistrict) {
	return districtCollator.compare(a.name, b.name)
}

function currentTravelYear(today: string): number {
	if (!isTravelDate(today))
		throw new RangeError('통계 기준 날짜를 확인해주세요.')
	return Number(today.slice(0, 4))
}

// Only explicit marks qualify. The map also colours districts automatically
// for saved addresses, even if those places have no visits.
export function travelStatsMapVisits(
	index: Pick<TravelIndex, 'byId'>,
	record: Pick<TravelRecord, 'visitedDistrictIds' | 'visitedDistrictDates'>,
) {
	const visits = new Map<string, string[] | null>()
	for (const id of record.visitedDistrictIds) {
		const district = index.byId.get(id)
		if (
			district?.level !== 'district' ||
			!district.parentId ||
			index.byId.get(district.parentId)?.level !== 'province'
		)
			continue
		const value = record.visitedDistrictDates?.[id]
		if (value === undefined) visits.set(id, null)
		else {
			const dates = (Array.isArray(value) ? value : [value]).filter(
				isTravelDate,
			)
			if (dates.length) visits.set(id, dates)
		}
	}
	return visits
}

export function travelStatsYears(
	places: readonly TravelPlace[],
	today: string,
	mapVisits: ReadonlyMap<string, string[] | null> = new Map(),
): number[] {
	const years = new Set([currentTravelYear(today)])
	for (const dates of mapVisits.values()) {
		for (const date of dates ?? [])
			if (date <= today) years.add(Number(date.slice(0, 4)))
	}
	for (const place of places) {
		for (const visit of place.visits || []) {
			if (isTravelDate(visit.date) && visit.date <= today)
				years.add(Number(visit.date.slice(0, 4)))
		}
	}
	return [...years].sort((a, b) => b - a)
}

/**
 * Dated place visits (including hidden visits) and manual marks share one
 * district set. Undated manual marks only qualify for the all-time period.
 *
 * Pass one captured local date from the UI so all totals use the same boundary.
 * Province percentages mean district coverage, not a share of all visits.
 */
export function buildTravelStats(
	index: Pick<TravelIndex, 'nodes' | 'byId'>,
	places: readonly TravelPlace[],
	placeDistricts: ReadonlyMap<string, string>,
	today = todayTravelDate(),
	period: TravelStatsPeriod = 'current',
	mapVisits: ReadonlyMap<string, string[] | null> = new Map(),
): TravelStats {
	const currentYear = currentTravelYear(today)
	const year = period === 'current' ? currentYear : period
	if (
		year !== 'all' &&
		(!Number.isInteger(year) || year < 1 || year > currentYear)
	)
		throw new RangeError('통계 연도를 확인해주세요.')
	const yearText = year === 'all' ? null : String(year).padStart(4, '0')
	const yearStart = yearText ? `${yearText}-01-01` : null
	const endDate =
		year === 'all' || year === currentYear ? today : `${yearText}-12-31`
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
		visitedDistricts: [],
		unvisitedDistricts: [],
		percentage: 0,
	}))
	const rows = new Map(provinceRows.map(row => [row.provinceId, row]))
	const districts = new Map<
		string,
		{ row: TravelProvinceStats; name: string }
	>()
	for (const region of index.nodes) {
		if (region.level !== 'district' || !region.parentId) continue
		const row = rows.get(region.parentId)
		if (!row || districts.has(region.id)) continue
		districts.set(region.id, { row, name: region.name })
	}
	// A duplicate source place must neither inflate counts nor hide a dated visit
	// merely because an earlier duplicate had no visit dates.
	const visitsByPlace = new Map<
		string,
		{ hasValidDate: boolean; visitedInPeriod: boolean }
	>()
	let firstVisitDate: string | null = null
	function inPeriod(date: string) {
		if (date > endDate || (yearStart && date < yearStart)) return false
		if (year === 'all' && (!firstVisitDate || date < firstVisitDate))
			firstVisitDate = date
		return true
	}
	const visitedDistrictIds = new Set<string>()
	for (const [id, dates] of mapVisits) {
		if (!districts.has(id)) continue
		if (dates === null && year === 'all') visitedDistrictIds.add(id)
		for (const date of dates ?? [])
			if (inPeriod(date)) visitedDistrictIds.add(id)
	}
	for (const place of places) {
		const entry = visitsByPlace.get(place.id) || {
			hasValidDate: false,
			visitedInPeriod: false,
		}
		for (const visit of place.visits || []) {
			if (!isTravelDate(visit.date)) continue
			entry.hasValidDate = true
			if (inPeriod(visit.date)) entry.visitedInPeriod = true
		}
		visitsByPlace.set(place.id, entry)
	}
	let visitedPlaceCount = 0
	let unknownRegionPlaceCount = 0
	let undatedPlaceCount = 0
	for (const [placeId, visit] of visitsByPlace) {
		if (!visit.hasValidDate) undatedPlaceCount++
		if (!visit.visitedInPeriod) continue
		visitedPlaceCount++
		const districtId = placeDistricts.get(placeId)
		const entry = districtId && districts.get(districtId)
		const district = districtId ? index.byId.get(districtId) : undefined
		if (
			!districtId ||
			!entry ||
			district?.level !== 'district' ||
			district.parentId !== entry.row.provinceId
		) {
			unknownRegionPlaceCount++
			continue
		}
		entry.row.visitedPlaceCount++
		visitedDistrictIds.add(districtId)
	}
	for (const [id, { row, name }] of districts) {
		const list = visitedDistrictIds.has(id)
			? row.visitedDistricts
			: row.unvisitedDistricts
		list.push({ id, name })
	}
	for (const row of provinceRows) {
		row.visitedDistricts.sort(byDistrictName)
		row.unvisitedDistricts.sort(byDistrictName)
		row.visitedDistrictCount = row.visitedDistricts.length
		row.totalDistrictCount =
			row.visitedDistrictCount + row.unvisitedDistricts.length
		row.percentage = row.totalDistrictCount
			? (row.visitedDistrictCount / row.totalDistrictCount) * 100
			: 0
	}
	return {
		year,
		today,
		startDate: yearStart ?? firstVisitDate,
		endDate,
		visitedPlaceCount,
		visitedDistrictCount: visitedDistrictIds.size,
		unknownRegionPlaceCount,
		undatedPlaceCount,
		provinceRows,
	}
}
