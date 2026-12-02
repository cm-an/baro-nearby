# 바로여기 브랜드 카탈로그

이 브랜치는 공개 브랜드 목록과 원본 로고만 관리한다. 앱 소스는 `main`에 있으며 이 브랜치에는 환경 파일·API 키·사용자 즐겨찾기를 넣지 않는다.

- 데이터: [brands.json](https://github.com/cm-an/baro-nearby/blob/brand-catalog/brands.json)
- 앱에서 읽는 주소: <https://raw.githubusercontent.com/cm-an/baro-nearby/refs/heads/brand-catalog/brands.json>
- 이미지: `logos/`의 공식 브랜드 이미지. 출처·상표 권리는 [앱 README](https://github.com/cm-an/baro-nearby#브랜드-이미지)를 참고한다.

## 목록 변경

GitHub에서 **brand-catalog 브랜치**의 `brands.json`을 편집하고 해당 브랜치에 커밋한다. 앱을 다시 빌드하거나 Sites에 재배포하지 않아도 다음 접속·새로고침 때 갱신을 요청한다. GitHub의 파일 캐시로 반영이 지연될 수 있다.

브랜드는 `brands` 배열 순서대로 노출한다. 다음 필드를 유지한다.

```json
{
  "id": "cgv",
  "name": "CGV",
  "query": "CGV",
  "mark": "CGV",
  "color": "#E52226",
  "bg": "#FFF0F1",
  "category": "cinema",
  "logoSrc": "logos/cgv.jpg",
  "description": "가까운 CGV 영화관",
  "pattern": "CGV|씨지브이"
}
```

- `id`는 즐겨찾기 식별자이므로 기존 브랜드의 ID를 바꾸거나 다른 브랜드에 재사용하지 않는다.
- `name`·`query`는 1~60글자, `mark`는 1~8글자다. 색상은 6자리 HEX를 사용한다.
- `category`는 `categories`에 등록한 ID를 사용한다. 새 카테고리도 JSON에서 추가한다. `all`은 전체 보기 전용이다.
- `logoSrc`는 `logos/`에 추가한 이미지의 상대 경로 또는 HTTPS 주소를 사용한다. 원본 SVG 또는 충분한 해상도의 이미지를 사용한다.
- `pattern`은 선택 사항이며 OSM 검색에만 사용한다. 주유소·음식점 검색에 필요한 기존 `fuel`·`food` 필드를 보존한다.
- 최상위 `version: 1`은 데이터 형식 버전이다. 일반 목록 수정 시 바꾸지 않는다.

앱은 잘못된 JSON·중복 ID·없는 카테고리 등을 전체 반영하지 않고 마지막 정상 목록을 유지한다. 외부에서 제거된 브랜드도 이미 저장한 즐겨찾기에서는 이름·검색어·저장한 지점 정보가 유지된다. 기본 브랜드 5개는 앱에 항상 제공한다.

로컬 데이터 체크아웃은 `/Users/chunmo/Desktop/MORRIS/Project/baro-nearby-brand-catalog`다. 이 디렉터리에서 수정한 뒤 **brand-catalog**에만 커밋·푸시한다.
