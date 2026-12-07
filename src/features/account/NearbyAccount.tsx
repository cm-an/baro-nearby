'use client'
import { useEffect, useState } from 'react'
import Modal from '@components/Modal'
import type { useAccountNearby } from '../nearby/hooks/useAccountNearby'
import type { NearbyProfile } from '../nearby/model/nearbyProfile'

export default function NearbyAccount({
	account,
	guest,
	guestReady,
}: {
	account: ReturnType<typeof useAccountNearby>
	guest: Pick<NearbyProfile, 'favorites' | 'locations'>
	guestReady: boolean
}) {
	const { auth, store, state } = account
	const [open, setOpen] = useState(false),
		[confirmImport, setConfirmImport] = useState(false),
		[message, setMessage] = useState('')
	useEffect(() => {
		if (auth.error) setOpen(true)
	}, [auth.error])
	const busy = state.loading || state.busy
	const name = String(
		auth.user?.user_metadata?.nickname ||
			auth.user?.user_metadata?.name ||
			'사용자',
	).slice(0, 60)
	return (
		<>
			<button
				type='button'
				className='travel-account-button nearby-account-button'
				aria-label={
					auth.user
						? '내 계정과 즐겨찾기·저장 위치 동기화'
						: '주변 매장 카카오 로그인 열기'
				}
				disabled={!auth.ready}
				onClick={() => setOpen(true)}
			>
				{auth.user && (
					<span
						className={`account-indicator ${state.error ? 'has-error' : state.connected ? 'is-connected' : 'is-pending'}`}
						aria-hidden='true'
					/>
				)}
				{auth.user ? (busy ? '동기화 중' : '계정') : '로그인'}
			</button>
			{open && (
				<Modal
					title={auth.user ? '계정과 동기화' : '어디서든 나의 바로여기'}
					kicker='즐겨찾기 · 저장 위치'
					onClose={() => setOpen(false)}
					className='travel-account-dialog'
				>
					<div className='account-content'>
						{auth.user ? (
							<>
								<p>
									<strong>{name}</strong>님 계정의 즐겨찾기와 집·회사 위치를
									동기화해요.
								</p>
								<div className='account-record-counts'>
									<span>
										즐겨찾기{' '}
										<strong>
											{state.lastSyncedAt
												? `${state.profile.favorites.length}개`
												: '확인 중'}
										</strong>
									</span>
									<span>
										저장 위치{' '}
										<strong>
											{state.lastSyncedAt
												? `${state.profile.locations.length}개`
												: '확인 중'}
										</strong>
									</span>
								</div>
								<p className='account-explanation'>
									이 기기에 있던 기록은 그대로 보관해요. 가져오기를 선택할 때만
									현재 계정에 합쳐요. 검색 조합과 브랜드 묶음은 이 브라우저에
									유지돼요.
								</p>
								<button
									type='button'
									className='account-primary'
									disabled={busy}
									onClick={() => void store?.refresh()}
								>
									지금 동기화
								</button>
								{!confirmImport ? (
									<button
										type='button'
										className='account-secondary'
										disabled={
											busy ||
											!state.connected ||
											!guestReady ||
											!(guest.favorites.length + guest.locations.length)
										}
										onClick={() => {
											setConfirmImport(true)
											setMessage('')
										}}
									>
										이 기기 기록 가져오기
									</button>
								) : (
									<div className='account-import-confirm'>
										<p>
											<strong>{name}</strong>님 계정에 즐겨찾기{' '}
											{guest.favorites.length}개·위치 {guest.locations.length}
											개를 합칠까요?
										</p>
										<p>
											같은 매장의 메모·태그는 합쳐요. 이름이 같은 다른 위치에는
											‘기기’를 붙여 구분해요. 한도를 넘으면 원본을 유지하고
											중단해요.
										</p>
										<button
											type='button'
											className='account-primary'
											disabled={busy || !state.connected || !guestReady}
											onClick={async () => {
												const error = await store?.importGuest(guest)
												setMessage(
													error ||
														'계정에 가져왔어요. 기기 원본은 그대로 보관돼요.',
												)
												if (!error) setConfirmImport(false)
											}}
										>
											현재 계정에 가져오기
										</button>
										<button
											type='button'
											className='account-secondary'
											disabled={busy}
											onClick={() => setConfirmImport(false)}
										>
											취소
										</button>
									</div>
								)}
								{!guestReady && (
									<p className='account-error'>
										기기 원본을 안전하게 읽을 수 없어 가져오기를 잠갔어요. 기존
										기록은 변경하지 않았어요.
									</p>
								)}
								<button
									type='button'
									className='account-secondary'
									disabled={busy}
									onClick={() => void auth.logout()}
								>
									이 기기에서 로그아웃
								</button>
							</>
						) : (
							<>
								<p>
									카카오로 로그인하면 즐겨찾기·메모·태그·집/회사 위치를 다른
									기기에서도 불러올 수 있어요.
								</p>
								<p className='account-explanation'>
									로그인만으로 기기 기록을 올리지 않아요. 로그인 후 가져올 수
									있어요.
								</p>
								<button
									type='button'
									className='kakao-login-button'
									disabled={!auth.configured || !auth.ready}
									onClick={() => void auth.login('nearby')}
								>
									카카오로 시작하기
								</button>
							</>
						)}
						{(auth.error || state.error || message) && (
							<p
								role='status'
								className={
									auth.error || state.error
										? 'account-error'
										: 'account-explanation'
								}
							>
								{auth.error || state.error || message}
							</p>
						)}
						{state.notice && <p role='status'>{state.notice}</p>}
					</div>
				</Modal>
			)}
		</>
	)
}
