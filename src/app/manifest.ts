import type { MetadataRoute } from 'next'

export const dynamic = 'force-static'

export default function manifest(): MetadataRoute.Manifest {
	return {
		name: '바로여기 — 내 주변, 한 번에',
		short_name: '바로여기',
		lang: 'ko',
		start_url: '/',
		display: 'standalone',
		background_color: '#FFFFFF',
		theme_color: '#FFFFFF',
		icons: [
			{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
			{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
		],
	}
}
