# 바로여기

자주 찾는 브랜드와 장소를 적은 입력으로 검색하고, 나만의 여행 기록을 지도에 모으는 모바일 웹 서비스다.

[서비스 열기](https://baro-nearby.c-morris.chatgpt.site/) · [GitHub](https://github.com/cm-an/baro-nearby)

## 주요 기능

- **주변 매장 검색**: 브랜드·카테고리·직접 검색으로 주변 매장을 찾고 지도 요약과 상세를 확인한다.
- **나만의 바로가기**: 즐겨찾기, 개별 매장 메모·태그, 집·회사 위치, 검색 조합과 브랜드 묶음을 저장한다.
- **여행 지도**: 방문 지역을 색칠하고 주소·메모·방문 날짜를 기록한다. 장소 검색·지역 필터와 방문 타임라인을 제공한다.

카카오 로그인 후 여행 기록과 즐겨찾기·매장 메모·태그·저장 위치를 계정에 저장하고 동기화한다. 로그인 없이 브라우저에 기록할 수도 있으며, 기존 기록은 사용자가 선택할 때 계정으로 가져온다.

## 사용 기술

| 역할           | 기술                                                      |
| -------------- | --------------------------------------------------------- |
| 웹 프레임워크  | Next.js 16.4.5 · App Router                               |
| UI             | React 19.3.1 · TypeScript 5.9.3                           |
| 스타일         | Tailwind CSS 4 · 전역 CSS                                 |
| 폼             | React Hook Form                                           |
| 지도·장소 검색 | Kakao Maps JavaScript API · Leaflet 1.9.4                 |
| 데이터         | 외부 JSON 브랜드 카탈로그 · SGIS 행정 경계 · localStorage |
| 개발·배포      | Node.js · pnpm 10.14.0 · 개인 Sites 정적 배포             |

카카오 로그인은 공식 Supabase SDK를 사용하며, 계정 기록은 Supabase Edge Functions API로 저장한다.

## 문서

- [다른 PC에서 이어서 작업하기](docs/HANDOFF.md): 설정 준비, 현재 구조·결정 사항과 남은 검증
- [개발·운영 가이드](docs/DEVELOPMENT.md): 로컬 실행, API 설정, 브랜드 목록과 이미지 출처
- [제품 요구사항](docs/PRD.md): 기능 범위, 저장 규칙과 수용 기준
- [백엔드 프로젝트](https://github.com/cm-an/baro-nearby-backend): 독립 관리하는 Supabase API·DB·Swagger와 개발 문서
- [릴리스 기록](docs/releases/README.md): 배포 버전별 변경 사항과 검증 결과
