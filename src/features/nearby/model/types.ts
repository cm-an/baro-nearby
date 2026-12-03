export type Coordinate = { lat: number; lng: number }
export type CategoryId = string
export type Category = { id: CategoryId; name: string }
export type Brand = {
	id: string
	name: string
	query: string
	pattern?: string
	categoryPattern?: string
	mark: string
	logoSrc?: string
	color: string
	bg: string
	category?: CategoryId
	description?: string
	fuel?: boolean
	food?: boolean
	custom?: boolean
}
export type Region = Coordinate & { name: string; sub: string }
export type LocationPoint = Coordinate & { name: string; address: string }
export type SavedLocation = LocationPoint & { id: string }
export type Place = Coordinate & {
	brand?: Brand
	id: string
	name: string
	address: string
	roadAddress?: string
	lotAddress?: string
	categoryName?: string
	distance: number
	source: 'preview' | 'osm' | 'kakao'
	phone: string
	url?: string
}
export type SavedPlace = Omit<
	Place,
	'distance' | 'url' | 'source' | 'brand'
> & {
	source: 'osm' | 'kakao'
}
export type PlaceFavorite = {
	kind: 'place'
	id: string
	name: string
	place: SavedPlace
	brand: Brand
	note?: string
	tags?: string[]
}
export type Favorite = Brand | PlaceFavorite
export type OsmElement = {
	id: number
	type: string
	lat?: number
	lon?: number
	center?: { lat: number; lon: number }
	tags?: Record<string, string>
}
export type MapController = {
	fitBounds: (
		bounds: import('./travel').Bounds,
		options?: {
			animate?: boolean
			overview?: boolean
			summary?: boolean
			onComplete?: () => void
		},
	) => void
	showRegions: (
		regions: import('./travel').RegionDrawing[],
		select: (id: string) => void,
	) => void
	provider: 'osm' | 'kakao'
	getCenter: () => Coordinate
	setCenter: (point: Coordinate) => void
	setOrigin: (point: Coordinate, gps: boolean) => void
	showSavedLocations: (
		locations: SavedLocation[],
		select: (id: string) => void,
	) => void
	showTravelPlaces?: (
		locations: SavedLocation[],
		select: (id: string) => void,
		activeId: string | null,
	) => void
	selectSavedLocation: (id: string | null) => void
	zoom: (delta: number) => void
	onZoomChange?: (
		listener: (state: { canZoomIn: boolean; canZoomOut: boolean }) => void,
	) => () => void
	onPinchEnd?: (listener: (zoomDelta: number) => void) => () => void
	findLocations?: (
		query: string,
		signal: AbortSignal,
	) => Promise<LocationPoint[]>
	showPlaces: (
		places: Place[],
		brand: Brand,
		select: (id: string) => void,
	) => void
	select: (id: string | null, pan?: boolean) => void
	setSummary: (
		summary: { point: Coordinate; content: HTMLElement } | null,
	) => void
	search: (
		brand: Brand,
		point: Coordinate,
		radius: number,
		signal: AbortSignal,
	) => Promise<Place[]>
	destroy: () => void
}
