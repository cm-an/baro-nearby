'use client'

import {
	createContext,
	useContext,
	useEffect,
	useMemo,
	useState,
	type ReactNode,
} from 'react'
import {
	createClient,
	type SupabaseClient,
	type User,
} from '@supabase/supabase-js'

type Auth = {
	ready: boolean
	configured: boolean
	user: User | null
	error: string
	login: (mode?: 'travel' | 'nearby') => Promise<void>
	logout: () => Promise<void>
	token: (owner: string) => Promise<string>
	supabaseUrl: string
	apiUrl: string
	publicKey: string
}
const Context = createContext<Auth | null>(null)
let singleton: SupabaseClient | null = null
export function AuthProvider({ children }: { children: ReactNode }) {
	const url = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
	const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || ''
	const apiUrl =
		process.env.NEXT_PUBLIC_TRAVEL_API_URL || `${url}/functions/v1/travel-api`
	const configured = !!url && !!publicKey && !publicKey.startsWith('sb_secret_')
	const [client, setClient] = useState<SupabaseClient | null>(null)
	const [ready, setReady] = useState(!configured)
	const [user, setUser] = useState<User | null>(null)
	const [error, setError] = useState('')
	useEffect(() => {
		if (!configured) {
			setReady(true)
			return
		}
		let active = true
		function completeLogin(next: User | null) {
			try {
				const intent = JSON.parse(
					sessionStorage.getItem('baro.auth-return.v1') || 'null',
				)
				if (intent?.mode === 'nearby' && Date.now() - intent.at < 600000) {
					const url = new URL(window.location.href)
					url.searchParams.set('mode', 'nearby')
					window.history.replaceState(window.history.state, '', url)
				}
				sessionStorage.removeItem('baro.auth-return.v1')
			} catch {}
			setUser(next)
			setReady(true)
		}
		try {
			const current = (singleton ||= createClient(url, publicKey, {
				auth: {
					flowType: 'pkce',
					detectSessionInUrl: true,
					persistSession: true,
					autoRefreshToken: true,
					storageKey: 'baro.auth.v1',
				},
			}))
			setClient(current)
			const { data } = current.auth.onAuthStateChange((_event, session) => {
				if (!active) return
				completeLogin(session?.user || null)
			})
			current.auth
				.getSession()
				.then(({ data, error }) => {
					if (!active) return
					completeLogin(data.session?.user || null)
					if (error)
						setError('로그인 정보를 확인하지 못했어요. 다시 로그인해주세요.')
					setReady(true)
				})
				.catch(() => {
					if (active) {
						setReady(true)
						setError('로그인 연결을 확인해주세요.')
					}
				})
			const params = new URLSearchParams(window.location.search)
			if (params.has('error') || params.has('error_code')) {
				setError(
					'카카오 로그인을 완료하지 못했어요. 취소했거나 연결 설정을 확인해야 해요.',
				)
				for (const key of ['error', 'error_code', 'error_description'])
					params.delete(key)
				window.history.replaceState(
					null,
					'',
					`${window.location.pathname}${params.size ? `?${params}` : ''}`,
				)
			}
			return () => {
				active = false
				data.subscription.unsubscribe()
			}
		} catch {
			setReady(true)
			setError('로그인 설정을 확인하지 못했어요.')
		}
	}, [configured, url, publicKey])
	const auth = useMemo<Auth>(
		() => ({
			ready,
			configured,
			user,
			error,
			supabaseUrl: url,
			apiUrl,
			publicKey,
			async login(mode = 'travel') {
				setError('')
				if (!client) {
					setError('로그인 연결을 준비하고 있어요. 잠시 후 다시 시도해주세요.')
					return
				}
				try {
					const response = await fetch(`${url}/auth/v1/settings`, {
						headers: { apikey: publicKey },
						signal: AbortSignal.timeout(10000),
					})
					if (!response.ok || !(await response.json()).external?.kakao) {
						setError(
							'카카오 로그인 연결을 준비하고 있어요. 지금은 기기에 기록할 수 있어요.',
						)
						return
					}
				} catch {
					setError(
						'로그인 서버에 연결하지 못했어요. 인터넷 연결을 확인해주세요.',
					)
					return
				}
				try {
					sessionStorage.setItem(
						'baro.auth-return.v1',
						JSON.stringify({ mode, at: Date.now() }),
					)
				} catch {}
				const { error } = await client.auth.signInWithOAuth({
					provider: 'kakao',
					options: {
						redirectTo: `${window.location.origin}/?mode=travel`,
						// Supabase appends `scopes` to Kakao's defaults, including email.
						// Forward the provider's `scope` parameter to request only nickname.
						queryParams: { scope: 'profile_nickname' },
					},
				})
				if (error)
					setError(
						'카카오 로그인을 시작하지 못했어요. 연결 설정을 확인해주세요.',
					)
			},
			async logout() {
				if (!client) return
				const { error } = await client.auth.signOut({ scope: 'local' })
				if (error) {
					setError('로그아웃하지 못했어요. 연결을 확인하고 다시 시도해주세요.')
					return
				}
				try {
					if (user) {
						localStorage.removeItem(`baro.travel-account.v1.${user.id}`)
						localStorage.removeItem(`baro.nearby-account.v1.${user.id}`)
					}
				} catch {}
				setUser(null)
				setError('')
			},
			async token(owner: string) {
				if (!client) throw new Error('로그인이 필요해요.')
				const { data, error } = await client.auth.getSession()
				if (error || !data.session || data.session.user.id !== owner)
					throw new Error('로그인 계정이 변경됐어요. 기록을 다시 열어주세요.')
				return data.session.access_token
			},
		}),
		[ready, configured, user, error, apiUrl, publicKey, client, url],
	)
	return <Context.Provider value={auth}>{children}</Context.Provider>
}
export function useAuth() {
	const value = useContext(Context)
	if (!value) throw new Error('AuthProvider가 필요합니다.')
	return value
}
