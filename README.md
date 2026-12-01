# 바로여기

[GitHub 저장소](https://github.com/cm-an/baro-nearby) · 공개 · 기본 브랜치 `main`

자주 찾는 브랜드를 한 번 눌러 주변 지점을 찾는 모바일 웹. 카카오 JavaScript 키가 설정되면 **카카오 지도와 실제 매장 검색**을 사용하고, 키가 없으면 예시 매장으로 화면·조작을 확인한다.

## 기술 구성

`metlife-gap`의 현재 `package.json`을 기준으로 Next.js **16.4.5**, React/React DOM **19.3.1**, TypeScript **5.9.3**, Tailwind CSS **4**, pnpm **10**과 App Router를 사용한다. 검색 입력은 React Hook Form으로 관리한다. 기존 프로토타입을 React 컴포넌트·훅·타입으로 옮겼다.

## 실행

Node.js 22와 pnpm 10을 기준으로 한다.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

개발 주소: <http://localhost:3400>. `metlife-gap`의 3300 포트와 겹치지 않는다.

현재 셸의 pnpm 버전이 10이 아니면 전역 설치를 바꾸지 않고 아래처럼 실행할 수 있다.

```sh
npx --yes pnpm@10.14.0 dev
```

```sh
pnpm check:types
pnpm test
pnpm build
pnpm start
```

개인 Sites용 정적 빌드:

```sh
pnpm build:sites
```

`out/`에 배포 파일을 생성한다. 이 명령에만 정적 export를 적용하고, 일반 개발 및 빌드는 기존 Next.js 설정을 사용한다. 카카오를 사용하려면 빌드 환경에 `NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY`를 설정한다. 키는 브라우저용 배포 파일에 반영되므로 `out/`과 환경 파일을 Git에 추가하지 않는다.

## 구조

- `src/app/`: App Router 진입점, 레이아웃, 웹 앱 manifest.
- `src/features/nearby/`: 화면과 브랜드·지역·매장 컴포넌트, 즐겨찾기/검색 훅, 지도 어댑터, 도메인 타입.
- `src/components/`: 아이콘, 공통 모달.
- `src/styles/`: Tailwind v4 토큰과 기존 프로토타입의 전역 스타일.
- `public/`: 아이콘과 SVG 심볼.
- `docs/PRD.md`: 문제·범위·수용 기준.

경로 별칭은 GAP과 같이 `@app/*`, `@components/*`, `@features/*`, `@styles/*`, `@app-types/*`를 사용한다.

## API 키 없이 확인

기본 모드에서는 실제 OpenStreetMap 바탕 지도 위에 **예시 매장**을 표시한다. 브랜드 선택, 즐겨찾기 추가·해제·정렬·새로고침 유지, 직접 검색, 반경 선택, 지역 변경과 지도 선택을 확인할 수 있다. 예시 매장에서 길찾기는 실제 외부 장소로 연결하지 않는다.

`?live=1`은 공개 Overpass 실제 검색을 시도하는 선택 모드다. 공용 서버 응답 지연과 국내 매장 누락이 있어 출시용 데이터로 사용하지 않는다. 검색 실패 시 예시 데이터로 대체하지 않는다. 지도 출처 표시를 유지하고 오프라인 타일 다운로드·미리 받기는 제공하지 않는다.

## 카카오 연결

카카오 지도+Places 검색 어댑터를 분리해 두었다. [공식 가이드](https://apis.map.kakao.com/web/guide/)에 따라 소유한 앱의 JavaScript 키, 지도 사용 설정과 `http://localhost:3400` 도메인 등록을 준비한다.

로컬 `.env.local`에 `NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY`를 설정하고 개발 서버를 다시 시작한다. JavaScript 키는 브라우저용 식별자이며 도메인 제한을 적용한다. REST 키·Admin 키를 넣지 않는다. 환경 파일과 키는 Git에 커밋하지 않는다.

2026-11-30 `http://localhost:3400`에서 카카오 지도 로드, 다이소·CU 브랜드 버튼 검색, 직접 입력한 올리브영 검색과 실제 매장 마커·주소·거리·상세/길찾기 링크 표시를 확인했다. 현재 위치 권한을 사용한 실기기 검증과 외부 지도 앱 전환은 별도로 확인해야 한다.

`401 domain mismatched`가 발생하면 `.env.local`에 넣은 키와 같은 앱의 **앱 → 플랫폼 키 → JavaScript 키 → JavaScript SDK 도메인**에서 접속 주소를 확인한다. `http://localhost:3400`을 등록하고 저장한다. 앱 생성 시 입력하는 대표 도메인 및 제품 링크 관리의 웹 도메인은 SDK 도메인과 별도다.

개인 Sites 주소는 <https://baro-nearby.c-morris.chatgpt.site/>이며, 개인 계정 `c__morris` 소유의 공개(Public) 사이트다. 누구나 ChatGPT 로그인 없이 접속할 수 있다. 카카오 JavaScript SDK 도메인에는 `http://localhost:3400`과 `https://baro-nearby.c-morris.chatgpt.site`를 등록한다. 회사 워크스페이스의 초기 Sites 프로젝트는 삭제됐다. 개인 Sites의 배포와 접근 설정은 개인 계정에서 관리한다.

2026-12-01 개인 Sites 배포 주소에서 다이소·CU·올리브영 실제 매장 검색, 브랜드 마커, 주소·거리와 모바일 화면을 확인했다.

모바일 매장 목록은 기본으로 접혀 지도가 넓게 보인다. 손잡이를 위아래로 끌어 접힘·중간·펼침 높이를 선택하거나 ‘목록 보기 / 지도 크게 보기’ 버튼으로 전환한다. 손잡이에 키보드 초점을 두면 방향키·Home·End·Escape도 사용할 수 있다. 지도 마커를 누르면 선택한 매장 목록을 연다.

이 개선은 개인 Sites 버전 3에 배포했다. 배포 주소의 390×844 화면에서 기본 지도 높이 약 530px, 목록 버튼·상하 드래그와 실제 다이소·CU 검색을 확인했다. 실제 휴대폰 터치는 별도 확인이 필요하다.

2026-12-01 사용자 요청으로 링크 접근 권한을 ‘나만’에서 공개(Public)로 전환했다. 기존 주소·개인 계정 소유·배포 버전 3은 유지했다. 쿠키와 인증 정보 없는 요청에서 로그인 페이지로 이동하지 않고 HTTP 200과 실제 앱 HTML이 반환됨을 확인했다. 공개 전환은 사이트 방문 권한의 변경이며, 프로필 공개·검색 노출 설정은 변경하지 않았다.

카카오 검색은 첫 페이지 최대 15개, 공개 검색은 거리순 최대 30개를 표시한다. 주변 매장 전체 수를 의미하지 않는다. 공개 검색 엔드포인트는 필요하면 `NEXT_PUBLIC_OVERPASS_URL`로 변경할 수 있다.

## 개인정보와 저장

즐겨찾기 ID와 순서만 해당 브라우저의 localStorage에 저장한다. 위치 권한은 내 위치 버튼을 눌렀을 때만 요청한다. 위치와 검색어 이력은 영구 저장하지 않으며 검색·지도 제공자에 필요한 좌표와 검색어가 전달된다. 서버 DB·로그인·추적 도구는 없다.

GitHub의 Next.js 소스를 기준으로 로컬 개발과 개인 Sites 배포를 관리한다. MetLife 인증·업무 API는 사용하지 않는다. 사이트 방문에는 ChatGPT 로그인이 필요 없으며, 편집·배포·접근 설정은 소유자의 개인 계정에서 관리한다.

## 브랜드 이미지

즐겨찾기·브랜드 목록·지도 마커는 `public/brands/`의 실제 브랜드 이미지를 공유한다. 공식 사이트 또는 해당 브랜드가 배포한 App Store 앱의 원본 이미지를 로컬에 보관하며, 실행 중 외부 로고 서버를 요청하지 않는다. 비율을 유지하고, 이미지 로드 실패나 목록 밖의 직접 검색에는 기존 글자 표시를 사용한다. 상표와 이미지의 권리는 각 브랜드에 있다.

2026-11-30 수집 원본:

| 브랜드     | 파일             | 출처                                                                                                             |
| ---------- | ---------------- | ---------------------------------------------------------------------------------------------------------------- |
| 스타벅스   | `starbucks.jpg`  | [공식 앱 아이콘 · 512px](https://apps.apple.com/kr/app/id466682252)                                              |
| 메가커피   | `mega.jpg`       | [공식 앱 아이콘 · 512px](https://apps.apple.com/kr/app/id1473428031)                                             |
| 컴포즈커피 | `compose.png`    | [공식 사이트 원본](https://composecoffee.com/files/attach/xeicon/mobicon.png?t=1701247079)                       |
| 이디야     | `ediya.png`      | [공식 ICO 안의 원본 PNG · 256px](https://www.ediya.com/images/ico/favicon.ico)                                   |
| SK 주유소  | `sk.svg`         | [공식 사이트 헤더 · SVG](https://www.skenergy.com/resources/css/style.css)                                       |
| GS칼텍스   | `gsfuel.png`     | [공식 사이트 원본](https://www.gscaltex.com/touch-icon.png)                                                      |
| 써브웨이   | `subway.png`     | [공식 뉴스룸 · 1152×1486px](https://newsroom.subway.com/Logos)                                                   |
| 다이소     | `daiso.png`      | [공식 사이트 원본](https://www.daiso.co.kr/common/download.jsp?md=site/logo&mid=1&name=696d672d73796d626f6c.png) |
| S-OIL      | `soil.png`       | [공식 사이트 원본](https://www.s-oil.com/images/common/logo.png)                                                 |
| 맥도날드   | `mcdonalds.svg`  | [공식 사이트 원본](https://www.mcdonalds.co.kr/_nuxt/entry.DDR1_IMr.css)                                         |
| GS25       | `gs25.png`       | [공식 사이트 원본](https://www.gsretail.com/brand/gs25)                                                          |
| CU         | `cu.jpg`         | [공식 앱 아이콘](https://apps.apple.com/kr/app/%ED%8F%AC%EC%BC%93cu/id573144133)                                 |
| 올리브영   | `oliveyoung.jpg` | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EC%98%AC%EB%A6%AC%EB%B8%8C%EC%98%81/id873779010)                 |
| 세븐일레븐 | `seven.jpg`      | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EC%84%B8%EB%B8%90%EC%9D%BC%EB%A0%88%EB%B8%90/id1253773772)       |
| 이마트24   | `emart24.jpg`    | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EC%9D%B4%EB%A7%88%ED%8A%B824/id1636816705)                       |

GS25는 공식 브랜드 페이지의 스크립트(`index.87b4dae6.js`, 모듈 33936)에 포함된 PNG를, 맥도날드는 공식 사이트 스타일시트에 포함된 SVG를 원본 그대로 추출했다.

이미지 품질 기준: SVG를 우선 사용하고, 래스터 이미지는 표시 크기의 3배 이상인 실제 원본을 우선한다. 파일의 표기 크기만 크고 그림 자체가 확대되어 있는 파비콘은 사용하지 않는다. 써브웨이는 공식 뉴스룸의 `Subway+Choicemark.png` 원본, SK는 공식 CSS의 `.logo.en a`에 포함된 SVG, 이디야는 ICO 내부의 256px PNG를 변형 없이 사용한다.
