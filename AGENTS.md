# 바로여기 작업 안내

- 먼저 `README.md`와 `docs/PRD.md`의 현재 범위와 미검증 항목을 확인한다.
- Next.js 16.4.5 App Router, React 19.3.1, TypeScript strict, Tailwind v4, pnpm 10을 사용한다. Next API 변경 시 설치된 `node_modules/next/dist/docs/`의 관련 가이드를 먼저 읽는다.
- `src/app`은 진입점, `src/features/nearby`가 지도·검색·즐겨찾기 기능을 소유한다. 다른 프로젝트의 인증·업무 API·배포 설정을 가져오지 않는다.
- 입력 폼은 React Hook Form, 브라우저 상태는 클라이언트 컴포넌트와 훅으로 관리한다. Leaflet은 브라우저에서만 불러오며 언마운트 시 정리한다.
- 기존 전역 스타일과 Tailwind 토큰을 재사용한다. CSS Modules는 추가하지 않는다.
- `README.md`는 프로젝트 소개와 사용 기술을 간결하게 유지한다. 실행·설정·운영 안내는 `docs/DEVELOPMENT.md`, 배포 기록은 `docs/releases/vMAJOR.MINOR.PATCH.md`와 릴리스 목록에서 관리한다. 제품 버전은 여행 지도 도입 전 `1.x.x`, 여행 지도 도입부터 `2.x.x`, 가맹 브랜드 검색 API 도입부터 `3.x.x`를 사용하고 `package.json`과 맞춘다. Sites 배포 번호는 별도로 기록한다.
- API 키 발급 전 기본 모드는 예시 데이터다. 예시와 실제 결과를 섞거나 실제 검색이 검증된 것처럼 표시하지 않는다.
- 개발·검증·배포는 추가 비용 없이 기존 무료·구독 포함 한도 안에서 진행한다. 유료 플랜 전환·결제·유료 리소스 추가·초과 과금 활성화는 하지 않는다. 무료 범위를 확인할 수 없거나 한도 초과가 예상되면 해당 단계는 중단하고 사용자에게 알린다.
- `.env*`, `.secrets`, API 키를 커밋하지 않는다.
- 배포 전달용 ZIP·별도 해시 파일 등 임시 자료는 프로젝트와 상위 `Project` 폴더에 남기지 않는다. 시스템 임시 디렉터리(`mktemp -d` 등)에 생성하고 배포가 끝나면 해당 작업에서 만든 임시 자료를 정리한다. 사용자가 보존을 요청한 백업은 유지한다.
- 변경 후 관련 테스트, `pnpm check:types`, `pnpm build`를 실행한다. 지도·즐겨찾기 변경은 모바일 브라우저에서도 확인한다.
- 배포는 사용자가 명시적으로 요청할 때만 진행한다. 기능 변경 요청은 로컬 구현·검증까지만 수행하며, 배포 요청으로 간주하지 않는다.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
