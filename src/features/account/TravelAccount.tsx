'use client'

import { useEffect, useState } from 'react'
import Modal from '@components/Modal'
import { useAuth } from './AuthProvider'
import type {
	AccountTravelStore,
	CloudSnapshot,
	CloudState,
} from '../nearby/model/travelCloud'

export default function TravelAccount({
	cloud,
	store,
	guest,
	guestReadOnly,
}: {
	cloud: CloudState
	store: AccountTravelStore | null
	guest: CloudSnapshot
	guestReadOnly: boolean
}) {
	const auth = useAuth()
	const [open, setOpen] = useState(false)
	const [acting, setActing] = useState(false)
	const [confirmImport, setConfirmImport] = useState(false)
	const [message, setMessage] = useState('')
	useEffect(() => {
		if (auth.error) setOpen(true)
	}, [auth.error])
	const name = String(
		auth.user?.user_metadata?.name ||
			auth.user?.user_metadata?.nickname ||
			auth.user?.user_metadata?.preferred_username ||
			'여행자',
	).slice(0, 60)
	const count =
		guest.items.length +
		new Set([
			...guest.record.visitedDistrictIds,
			...Object.keys(guest.record.regionColors || {}),
		]).size
	const working = acting || cloud.busy || cloud.loading
	return (
		<>
			<button
				type='button'
				className='travel-account-button'
				disabled={!auth.ready}
				onClick={() => setOpen(true)}
				aria-label={
					auth.user ? '내 계정과 여행 기록 동기화' : '카카오 로그인 열기'
				}
			>
				{auth.user ? (
					<>
						<span
							className={`account-indicator ${cloud.error ? 'has-error' : cloud.connected ? 'is-connected' : 'is-pending'}`}
							aria-hidden='true'
						/>
						{cloud.busy ? '저장 중' : cloud.loading ? '확인 중' : '계정'}
					</>
				) : (
					'로그인'
				)}
			</button>
			{open && (
				<Modal
					title={auth.user ? '내 계정과 여행 기록' : '어디서든 내 여행 기록'}
					kicker='바로여기'
					onClose={() => {
						if (!acting) setOpen(false)
					}}
					className='travel-account-dialog'
				>
					<div className='account-content'>
						{auth.user ? (
							<>
								<h3>{name}님의 여행</h3>
								<p>
									같은 카카오 계정으로 로그인하면 다른 기기에서도 장소·메모·방문
									기록·지도 색상을 이어 볼 수 있어요.
								</p>
								<div className='account-sync-state' role='status'>
									<strong>
										{cloud.busy
											? '계정에 저장 중'
											: cloud.loading
												? '기록 동기화 중'
												: cloud.connected
													? '계정에 저장됨'
													: '연결을 확인해주세요'}
									</strong>
									<span>
										{cloud.progress ||
											(cloud.lastSyncedAt
												? `최근 확인 ${new Date(cloud.lastSyncedAt).toLocaleString('ko-KR')}`
												: '계정 기록을 확인하고 있어요.')}
									</span>
								</div>
								<button
									type='button'
									className='location-save-button'
									disabled={working}
									onClick={() => void store?.refresh()}
								>
									지금 동기화
								</button>
								<p className='account-help'>
									화면으로 돌아오면 다른 기기의 변경을 확인해요. 같은 지역의
									방문 날짜를 다른 기기에서 먼저 바꿨다면 최신 기록을 확인한 뒤
									다시 저장해주세요. 연결이 끊기면 읽기만 가능해요.
								</p>
								<div className='account-import'>
									<h3>이 기기 기록 가져오기</h3>
									<p>
										{cloud.imported
											? '이 계정으로 가져오기를 완료했어요. 브라우저 원본은 그대로 보관돼요.'
											: count
												? `로그인 전에 저장한 장소 ${guest.items.length}곳과 지역 설정이 있어요. 선택하면 지금 계정에 합쳐요.`
												: '로그인 전에 저장한 여행 기록이 없어요.'}
									</p>
									{!cloud.imported && count > 0 && (
										<>
											{confirmImport ? (
												<div className='account-import-confirm'>
													<p>
														이 기기의 주소·메모·방문 기록을 {name}님의 계정에
														가져올까요? 같은 지역의 방문 날짜는 중복 없이
														합쳐요.
													</p>
													<button
														className='location-save-button'
														disabled={
															working || !cloud.connected || guestReadOnly
														}
														onClick={async () => {
															setActing(true)
															setMessage('')
															try {
																setMessage(
																	(await store?.importGuest(guest)) ||
																		'가져오기를 완료했어요.',
																)
																setConfirmImport(false)
															} finally {
																setActing(false)
															}
														}}
													>
														계정에 가져오기
													</button>
													<button
														className='text-button'
														disabled={working}
														onClick={() => setConfirmImport(false)}
													>
														취소
													</button>
												</div>
											) : (
												<button
													className='travel-entry-secondary'
													disabled={
														working || !cloud.connected || guestReadOnly
													}
													onClick={() => setConfirmImport(true)}
												>
													기록 가져오기 선택
												</button>
											)}
										</>
									)}
									{guestReadOnly && (
										<p className='location-error'>
											브라우저 원본을 확인하지 못해 가져오기를 멈췄어요. 기존
											기록은 보존돼요.
										</p>
									)}
								</div>
								<button
									type='button'
									className='text-button account-logout'
									disabled={working}
									onClick={async () => {
										setActing(true)
										try {
											await auth.logout()
										} finally {
											setActing(false)
										}
									}}
								>
									이 기기에서 로그아웃
								</button>
							</>
						) : (
							<>
								<p>
									여행 장소와 메모, 방문 날짜와 지도 색상을 계정에 저장하고 다른
									기기에서도 이어 보세요.
								</p>
								<button
									className='kakao-login-button'
									disabled={!auth.configured || acting}
									onClick={async () => {
										setActing(true)
										try {
											await auth.login()
										} finally {
											setActing(false)
										}
									}}
								>
									<svg viewBox='0 0 24 24' aria-hidden='true'>
										<path d='M12 3C6.5 3 2 6.4 2 10.6c0 2.7 1.8 5 4.5 6.4L5.4 21l4.7-2.9 1.9.1c5.5 0 10-3.4 10-7.6S17.5 3 12 3Z' />
									</svg>
									카카오로 시작하기
								</button>
								{!auth.configured && (
									<p className='account-help'>
										로그인 연결을 준비하고 있어요. 지금은 로그인 없이 기록할 수
										있어요.
									</p>
								)}
								<p className='account-help'>
									지금 기록은 이 브라우저에 남아요. 로그인 후 직접 ‘이 기기 기록
									가져오기’를 선택해야 계정으로 옮겨져요.
								</p>
							</>
						)}
						{(auth.error || cloud.error || message || cloud.notice) && (
							<p className='account-message' role='status'>
								{auth.error || cloud.error || message || cloud.notice}
							</p>
						)}
					</div>
				</Modal>
			)}
		</>
	)
}
