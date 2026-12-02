type KakaoPoint = { getLat(): number; getLng(): number }
type KakaoPixelPoint = { x: number; y: number }
type KakaoMap = {
	getCenter(): KakaoPoint
	setCenter(point: KakaoPoint): void
	panTo(point: KakaoPoint): void
	getLevel(): number
	setLevel(level: number): void
	setBounds(
		bounds: object,
		top?: number,
		right?: number,
		bottom?: number,
		left?: number,
	): void
	relayout(): void
	getProjection(): {
		containerPointFromCoords(point: KakaoPoint): KakaoPixelPoint
		coordsFromContainerPoint(point: KakaoPixelPoint): KakaoPoint
	}
}
type KakaoOverlay = {
	setMap(map: KakaoMap | null): void
	setZIndex(index: number): void
}
type KakaoPolygon = {
	setMap(map: KakaoMap | null): void
	setOptions(options: Record<string, unknown>): void
}
type KakaoPlace = {
	id: string
	place_name: string
	y: string
	x: string
	road_address_name: string
	address_name: string
	category_name: string
	phone: string
	distance: string
	place_url: string
}
type KakaoAddress = {
	address_name: string
	x: string
	y: string
	road_address?: { address_name: string; building_name: string } | null
}
type KakaoMaps = {
	load(callback: () => void): void
	LatLng: new (lat: number, lng: number) => KakaoPoint
	Point: new (x: number, y: number) => KakaoPixelPoint
	LatLngBounds: new (sw: KakaoPoint, ne: KakaoPoint) => object
	Polygon: new (options: {
		path: KakaoPoint[] | KakaoPoint[][]
		map: KakaoMap
		strokeWeight: number
		strokeColor: string
		strokeOpacity: number
		fillColor: string
		fillOpacity: number
	}) => KakaoPolygon
	Map: new (
		container: HTMLElement,
		options: { center: KakaoPoint; level: number },
	) => KakaoMap
	CustomOverlay: new (options: {
		position: KakaoPoint
		content: HTMLElement
		map: KakaoMap
		yAnchor?: number
		xAnchor?: number
		zIndex?: number
		clickable?: boolean
	}) => KakaoOverlay
	event: {
		addListener(
			map: KakaoMap | KakaoPolygon,
			event: string,
			callback: () => void,
		): void
		removeListener(
			map: KakaoMap | KakaoPolygon,
			event: string,
			callback: () => void,
		): void
		preventMap(): void
	}
	services: {
		Geocoder: new () => {
			addressSearch(
				query: string,
				callback: (addresses: KakaoAddress[], status: string) => void,
				options: { size: number },
			): void
		}
		Places: new () => {
			keywordSearch(
				query: string,
				callback: (places: KakaoPlace[], status: string) => void,
				options: {
					category_group_code?: string
					location?: KakaoPoint
					radius?: number
					sort?: string
					size: number
				},
			): void
		}
		Status: { OK: string; ZERO_RESULT: string }
		SortBy: { DISTANCE: string }
	}
}
interface Window {
	kakao?: { maps: KakaoMaps }
}
