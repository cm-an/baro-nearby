'use client'

// Copied only into serve-e2e's temporary app. This route is never shipped.
import TravelMode from '@features/nearby/components/TravelMode'
import type { MapController } from '@features/nearby/model/types'

const findLocations: NonNullable<MapController['findLocations']> = async (
	query,
	signal,
) => {
	signal.throwIfAborted()
	return [
		{
			name: query,
			address: '서울 중구 세종대로 110',
			lat: 37.5663,
			lng: 126.9779,
		},
	]
}

export default function TravelGroupsBrowserFixture() {
	return <TravelMode onClose={() => {}} findLocations={findLocations} />
}
