type KakaoPoint = { getLat(): number; getLng(): number }
type KakaoMap = {
	getCenter(): KakaoPoint
	setCenter(point: KakaoPoint): void
	panTo(point: KakaoPoint): void
	getLevel(): number
	setLevel(level: number): void
	relayout(): void
}
type KakaoOverlay = {
	setMap(map: KakaoMap | null): void
	setZIndex(index: number): void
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
type KakaoMaps = {
	load(callback: () => void): void
	LatLng: new (lat: number, lng: number) => KakaoPoint
	Map: new (
		container: HTMLElement,
		options: { center: KakaoPoint; level: number },
	) => KakaoMap
	CustomOverlay: new (options: {
		position: KakaoPoint
		content: HTMLElement
		map: KakaoMap
		yAnchor?: number
	}) => KakaoOverlay
	event: {
		addListener(map: KakaoMap, event: string, callback: () => void): void
		removeListener(map: KakaoMap, event: string, callback: () => void): void
	}
	services: {
		Places: new () => {
			keywordSearch(
				query: string,
				callback: (places: KakaoPlace[], status: string) => void,
				options: {
					location: KakaoPoint
					radius: number
					sort: string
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
