import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import 'leaflet/dist/leaflet.css'
import '@styles/globals.css'
import { AuthProvider } from '../features/account/AuthProvider'

export const metadata: Metadata = {
	title: '바로여기 — 내 주변, 한 번에',
	description: '자주 찾는 브랜드를 저장하고 내 주변 매장을 한 번에 찾아보세요.',
	icons: { icon: '/icon.svg', apple: '/icon-192.png' },
	appleWebApp: { capable: true, title: '바로여기', statusBarStyle: 'default' },
	referrer: 'strict-origin-when-cross-origin',
}

export const viewport: Viewport = {
	width: 'device-width',
	initialScale: 1,
	viewportFit: 'cover',
	themeColor: '#FFFFFF',
}

export default function Layout({ children }: { children: ReactNode }) {
	return (
		<html lang='ko' className='overflow-x-clip'>
			<body className='overflow-x-clip'>
				<AuthProvider>{children}</AuthProvider>
			</body>
		</html>
	)
}
