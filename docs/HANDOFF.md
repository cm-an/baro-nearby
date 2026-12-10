# 바로여기 프론트엔드 인수인계

갱신일: 2026-12-10. 다른 PC에서 이 저장소를 받아 개발을 이어가기 위한 공개 가능한 작업 안내다. 개인 대화·자동 생성 메모리의 복사본이 아니며, 인증 정보·환경 변수 실제 값·사용자 기록은 포함하지 않는다.

## 새 PC에서 시작하기

1. 저장소 루트의 `AGENTS.md`, 이 문서, [개발 가이드](DEVELOPMENT.md), [PRD](PRD.md) 순서로 읽는다. 과거 버전 설명과 최신 저장 범위가 다르면 최신 릴리스와 현재 코드를 확인한다.
2. `git status --short`, `git branch --show-current`, `git log -5 --oneline`으로 브랜치와 미커밋 변경을 확인한다. 다른 작업자의 변경을 버리지 않는다.
3. Node.js 22.18 이상과 Git을 준비한다. 프로젝트는 pnpm 10.14.0을 사용한다. 다른 PC의 전역 pnpm 버전이 달라도 아래처럼 지정 버전으로 실행할 수 있다.

같은 상위 폴더 아래에 두 저장소를 두면 편리하다. 백엔드는 비공개 저장소이므로 해당 GitHub 계정의 접근 권한과 Git 인증을 별도로 준비한다.

```sh
git clone https://github.com/cm-an/baro-nearby.git
git clone https://github.com/cm-an/baro-nearby-backend.git
cd baro-nearby
npx --yes pnpm@10.14.0 install --frozen-lockfile
npx --yes pnpm@10.14.0 dev
```

개발 주소는 <http://localhost:3400>이다. 이미 받은 저장소라면 브랜치와 작업 내용을 확인한 뒤 `git pull --ff-only origin main`으로 갱신한다. 충돌이나 분기가 있으면 변경을 보존하고 원인을 확인한다.

## 새 PC에 별도로 준비할 설정

무시되는 `.env.local`에 필요한 설정을 준비한다. 아래는 변수 이름만 나열하며 실제 값은 권한이 있는 관리 화면이나 안전한 별도 전달 경로에서 확인한다.

| 변수 | 용도 |
| --- | --- |
| `NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY` | 카카오 지도·장소 검색용 JavaScript 키 |
| `NEXT_PUBLIC_SUPABASE_URL` | 기존 Supabase 프로젝트 URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 브라우저용 publishable key 또는 기존 anon key |
| `NEXT_PUBLIC_TRAVEL_API_URL` | 선택 사항. 기본값 대신 사용할 Edge API 기본 주소 |

`NEXT_PUBLIC_` 값은 브라우저 번들에 반영된다. 관리자 키·service_role·Client Secret을 넣지 않는다. `.env*`는 Git에 추가하지 않으며 키가 없을 때의 예시 검색과 실제 카카오 검색을 구분한다. 카카오 도메인 등록·로그인 설정은 [개발 가이드](DEVELOPMENT.md)를 따른다. GitHub·Supabase CLI 인증과 브라우저 로그인은 새 PC에서 별도로 진행한다.

## 확인된 상태

아래는 2026-12-10 여행 기록 일괄 조회 릴리스의 배포·검증 기록이다. 기존 개인 Public 사이트 #56·active와 공개 파일, Supabase API 0.3.0·원격 함수 버전 5·ACTIVE를 확인했다. 이후 작업 전에는 최신 Git·배포·무료 한도를 다시 확인한다.

| 항목 | 마지막 확인 기록 |
| --- | --- |
| 제품 | `2.15.2` |
| 프론트 배포 | 기존 개인 소유 Public Sites `#56` |
| 서비스 | <https://baro-nearby.c-morris.chatgpt.site/> |
| 연동 백엔드 | 별도 저장소의 Supabase Edge Functions `travel-api` API `0.3.0` |
| 최근 변경 | 여행 기록 일괄 조회·회귀 테스트·실제 양방향 동기화 검증 |
| 구현 검증 | 프론트 테스트 187개, 타입 검사·일반/정적 빌드·브라우저 회귀 통과 |

현재 소스·배포 식별자와 여행 동기화 실환경 검증은 [v2.15.2](releases/v2.15.2.md), 즐겨찾기·저장 위치의 실제 검증은 [v2.14.0](releases/v2.14.0.md)을 참고한다. 제품 버전, Sites 배포 번호, API 버전은 서로 다른 번호다.

## 여행 기록 일괄 조회 — 2026-12-10 배포 완료

`travelCloud.ts`는 API 0.3.0의 `/travel-snapshot`으로 50개 장소와 하위 방문·지역을 페이지 단위로 읽는다. 최대 200개에서 여행 조회는 최대 4회다. 모든 페이지를 검증한 후에만 계정 상태·캐시에 반영하며 실패·취소 시 이전 기록을 보존한다. 첫 요청의 `404 NOT_FOUND`에만 기존 API로 전환하고 API 객체별로 미지원 상태를 기억한다. 새 API 배포 후 화면 새로고침으로 다시 확인할 수 있다.

제품 2.15.2 / Sites #56 / API 0.3.0으로 배포했다. 기존 로그인 계정의 로컬·공개 origin 사이에서 새 테스트 기록의 추가·수정·삭제 반영을 확인했다. 승인받은 테스트 기록만 삭제한 뒤 서버 응답이 검증 전과 정확히 같았으며 기존 기기 원본은 가져오지 않았다. 구버전 서버에서는 최초 미지원 확인 1회가 추가되고 같은 객체의 이후 조회는 기존 횟수다. 로컬 모델 테스트 187개·타입 검사·일반 빌드, 브라우저 회귀 14개와 강화한 로그아웃 선택 2개 재검증이 통과했다. 상세 계약과 검증 범위는 [개발 가이드](DEVELOPMENT.md#동기화와-보관)를 따른다.

## 로컬 구조 정리 — 2026-12-09

2026-12-09의 로컬 검증 당시 공개 배포는 제품 2.15.0 / Sites #54였다. README에 개발 과정과 저장 설계 사례를 보완하고 PRD의 초기 제외 범위와 현재 계정 저장 범위를 구분했다. 여행 화면에서 비로그인 방문 기록 저장과 모바일 드로어 조작을 별도 훅으로 분리했으며 저장 형식·계정 동기화·지도 어댑터는 유지했다. 이 정리는 이후 제품 2.15.1 / Sites #55 배포에 포함됐다.

기존 테스트 127개, 타입 검사, 일반·정적 빌드를 통과했다. 계정 설정이 없는 별도 localhost:3401에서 지역 선택·방문 표시/해제, 새로고침·화면 재진입 후 기록 복원, 390×844 드로어의 드래그·방향키·Escape·초점 복귀를 확인했다. 오류 로그는 없었고 검증용 방문 표시는 해제했다. 이는 로컬 비로그인 확인이며 실제 계정·운영 DB·휴대폰 터치 검증을 추가한 기록은 아니다. 커밋·푸시·배포는 수행하지 않았다.

## 구현 위치

| 경로 | 역할 |
| --- | --- |
| `src/app/` | Next.js 진입점·레이아웃·메타데이터 |
| `src/features/nearby/NearbyApp.tsx` | 주변 매장 검색·지도·즐겨찾기 화면 연결 |
| `src/features/nearby/maps/createMap.ts` | 주변 매장 지도 어댑터 |
| `src/features/account/` | Supabase 인증과 주변 매장/여행 계정 UI |
| `src/features/nearby/hooks/useAccountNearby.ts` | 계정별 주변 매장 저장소 연결·재조회 |
| `src/features/nearby/hooks/useNearbyPersonalization.ts` | 비로그인 로컬 상태와 계정 상태의 UI 연결 |
| `src/features/nearby/model/nearbyProfile.ts` | 즐겨찾기·위치 형식, 원본 검증, 가져오기 병합·영수증 |
| `src/features/nearby/model/nearbyCloud.ts` | 계정 캐시, revision 충돌 처리, API 저장 |
| `src/features/nearby/model/guestTravelStorage.ts` | 게스트 다중 탭 잠금·작업 병합·삭제 보호·일시 보관 |
| `src/features/nearby/model/locationStorage.ts` | 게스트 위치 쓰기 결과·일시 보관 안내 |
| `src/features/nearby/model/travelCloud.ts` | 여행 계정 저장소와 공통 API 클라이언트 |
| `src/features/nearby/components/TravelMode.tsx`             | 여행 지도·지역 선택과 계정/기기 저장소 연결           |
| `src/features/nearby/hooks/useGuestTravelRecord.ts`         | 비로그인 방문 기록 복원·이전·저장 실패 시 메모리 보존 |
| `src/features/nearby/hooks/useTravelDrawer.ts`              | 모바일 여행 드로어의 포인터·키보드·초점 처리          |
| `src/features/nearby/components/TravelRegionNavigation.tsx` | 전국·시도·시군구 선택 경로 |
| `src/features/nearby/model/travel.ts`, `travelPlaces.ts` | 지역 선택·색상·방문과 장소·메모·방문 날짜 모델 |
| `src/styles/globals.css` | 기존 전역 스타일. CSS Modules는 추가하지 않는다 |
| `public/catalog/`, `public/travel/` | 브랜드 비상용 목록과 여행 경계 자산 |
| `tests/` | 검색·즐겨찾기·위치·여행·계정 동기화 모델 테스트 |

브랜드 목록의 운영 원본은 GitHub의 별도 `brand-catalog` 브랜치 JSON·이미지다. 이 작업을 앱 main 변경이나 프론트 배포와 혼동하지 않는다. 형식과 갱신 절차는 [개발 가이드](DEVELOPMENT.md)를 따른다.

## 반드시 유지할 동작

- 비로그인 원본 즐겨찾기 `baro.favorites.v4`, 위치 `baro.locations.v1`과 여행 기록의 기존 복원 경로를 유지한다. 읽을 수 없는 미래 형식·손상 원본을 빈 목록으로 덮어쓰지 않는다.
- 게스트 여행 기록은 Web Locks 안에서 최신 원본에 작업만 적용하고 열린 탭에 변경을 반영한다. 잠금·저장 실패에서는 원본을 덮지 않고 이번 방문에만 보관하며 경고한다. 위치 저장 실패도 성공으로 안내하지 않는다.
- 로그인만으로 기기 기록을 업로드하지 않는다. 계정 UI의 ‘이 기기 기록 가져오기’에서 확인한 경우에만 합치고 기기 원본은 보관한다. 개인 기록을 임의로 테스트 가져오기/삭제하지 않는다.
- 로그인 계정의 즐겨찾기·위치는 `GET/PUT /nearby-profile`을 사용한다. 편집 전 최신 프로필을 읽고 expectedRevision으로 저장한다. 409 충돌 시 최신 프로필에 사용자 작업만 다시 적용하며, 충돌을 포함해 최대 세 번 저장을 시도한다. 계정 캐시는 조회용이며 실패한 쓰기를 나중에 자동 재전송하지 않는다.
- 가져오기는 중복 매장 메모·태그를 보존하고 같은 이름의 다른 위치를 분리한다. 두 목록과 영수증은 한 번에 저장하며 한도를 넘으면 전체 중단한다. 같은 기기 스냅샷 재가져오기로 삭제한 항목을 되살리지 않는다.
- 계정 전환·로그아웃 후 늦게 완료되는 응답은 무시한다. 위치 참조의 `savedLocationScope`로 게스트·다른 계정의 같은 ID를 구분한다.
- 검색 조합·브랜드 묶음·마지막 검색 조건은 아직 브라우저 전용이다. 장소 결과·선택 마커·지도 줌을 계정 동기화 대상으로 임의 확장하지 않는다.
- 여행 지도는 전국→시도→시군구까지 탐색한다. 시군구 직접 선택, 핀치 축소 시 한 단계 복귀, 지도 맞춤·이동 범위 제한, 현재 단계의 외곽선 강조를 유지한다.
- 여행 지역은 소속 시도의 파스텔 기본색과 사용자 빨강 강조를 사용한다. 직접 방문 체크와 저장 장소 마커에 의한 자동 색칠은 별개다. 날짜·메모가 없으면 해당 표시 영역을 숨긴다.
- 매장 및 여행 마커는 요약을 먼저 보여주고 ‘자세히 보기’에서 상세를 연다. 모바일의 지도 공간과 접고 펼치는 목록·드로어 동작을 유지한다.

전체 요구사항은 [PRD](PRD.md)가 기준이며, 새로운 기능은 새 사용자 요청 범위를 먼저 확인한다.

## 확인 명령

저장소 루트에서 관련 기능 단위로 수행하고 결과를 구분해서 보고한다.

```sh
npx --yes pnpm@10.14.0 test
npx --yes pnpm@10.14.0 check:types
npx --yes pnpm@10.14.0 build
```

브라우저 회귀 테스트는 개발 의존성 설치 후 `pnpm exec playwright install chromium`, `pnpm test:e2e` 순서로 실행한다. 시스템 임시 폴더에서 모의 공개 설정으로 정적 빌드를 만들고 4173 포트의 격리된 브라우저 컨텍스트를 사용한다. 기존 `out/`·`.next/`, `.env*`·개인 세션·실제 계정 기록을 사용하거나 덮지 않는다. 자세한 범위와 진단 파일은 [개발 가이드](DEVELOPMENT.md#브라우저-회귀-테스트와-ci)를 따른다.

`.github/workflows/ci.yml`과 `.nvmrc`는 Node.js 22·pnpm 10.14.0의 PR/main 자동 검증을 준비한다. 모델·타입·정적 앱·브라우저만 검사하고 배포하지 않는다. 로컬 파일 작성과 GitHub Actions 실제 실행, branch protection의 필수 검사 지정은 각각 별도 단계다.

UI·지도 변경은 모바일 화면에서도 확인한다. 계정 테스트는 새 테스트 기록으로 수행하고, 삭제는 승인 후 그 테스트 기록만 대상으로 한다. 기존 사용자의 즐겨찾기·집/회사·여행 기록을 테스트 데이터로 쓰지 않는다.

## 배포할 때

사용자가 명시적으로 배포를 요청할 때만 실행한다. 커밋·GitHub main 푸시는 Sites 또는 Supabase 배포가 아니다. 이 문서 추가만으로 배포하지 않는다.

기존 Sites는 Next 정적 export를 호스팅한다. macOS/Linux에서 `npx --yes pnpm@10.14.0 build:sites`로 `out/`을 만들며, Windows PowerShell에서는 환경 변수를 지정해 실행할 수 있다.

```powershell
$env:SITES_STATIC_EXPORT = "1"
npx --yes pnpm@10.14.0 exec next build --webpack
Remove-Item Env:SITES_STATIC_EXPORT
```

권한이 있는 기존 개인 사이트의 Sites source workflow로 정확한 소스 커밋과 일치하는 정적 출력을 패키징한다. GitHub 소스와 Sites 소스 저장소는 별도다. 최근 배포는 소스·정적 파일 SHA-256을 대조한 빌드를 재빌드 없이 전달하는 방식이었다. 연결 계정에서 사이트를 찾지 못하면 소유자·편집 권한을 확인하며 새 사이트를 임의로 만들지 않는다.

기존 사이트 identity·Public 범위·도메인을 유지한다. 환경 파일·인증·사용자 기록을 배포 자료에 포함하지 않고 `out/`도 Git에 커밋하지 않는다. 성공 후 실제 번호와 검증 결과를 `docs/releases/`에 기록한다. 상세 절차와 과거 증거는 [개발 가이드](DEVELOPMENT.md), [릴리스 목록](releases/README.md)을 참고한다.

## 남은 검증과 다음 세션

2026-12-07에는 같은 Chrome의 로컬·공개 사이트라는 독립 origin에서 실제 계정의 양방향 추가·메모/태그·순서·위치 수정·삭제 반영을 확인했다. 승인받은 테스트 기록은 삭제했고 기기 원본과 여행 기록은 유지했다. 별도 브라우저·실제 휴대폰 간 동기화, 실제 사용자 두 명의 격리, 만료 후 세션 갱신과 기존 개인 기록의 실제 가져오기는 이 검증에 포함하지 않았다. 가져오기·충돌·원본 보존은 모델/API/DB 테스트로 확인했다.

기능 구현 자체에 남겨둔 필수 작업은 없으며 다음 개발 범위는 새 요청으로 정한다. 로컬 메모리·진행 중 서버·브라우저 세션은 Git clone으로 옮겨지지 않으므로 새 PC에서 직접 준비한다.

새 PC의 첫 요청 예시:

> 두 저장소의 AGENTS.md와 docs/HANDOFF.md를 읽고 브랜치·미커밋 변경을 확인해줘. 최신 코드와 문서를 기준으로 이어서 작업하고, 기존 로컬·계정 기록을 보존해줘. 환경 변수 실제 값은 출력하거나 커밋하지 말고, 배포는 내가 명시적으로 요청할 때만 진행해줘.

비용 지침: 기존 무료·구독 포함 범위에서만 작업한다. 2026-12-10 Supabase Free와 GitHub Actions $0 예산·초과 사용 차단을 확인했고 유료 설정은 변경하지 않았다. 이후에도 무료 한도를 확인하고 유료 전환·결제·초과 과금을 활성화하지 않는다.
