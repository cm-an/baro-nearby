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
- `categoryPattern`은 카카오 검색 결과의 업종 경로에 적용하는 선택 조건이다. 예를 들어 서점은 `서점`, 마트는 `대형마트|슈퍼마켓`으로 지정해 입점 업체·사무실·주차장을 제외한다. 앱의 업종 필터 지원 버전에서 적용된다.
- `pattern`은 선택 사항이며 OSM 검색에만 사용한다. 주유소·음식점 검색에 필요한 기존 `fuel`·`food` 필드를 보존한다.
- 최상위 `version: 1`은 데이터 형식 버전이다. 일반 목록 수정 시 바꾸지 않는다.

앱은 잘못된 JSON·중복 ID·없는 카테고리 등을 전체 반영하지 않고 마지막 정상 목록을 유지한다. 외부에서 제거된 브랜드도 이미 저장한 즐겨찾기에서는 이름·검색어·저장한 지점 정보가 유지된다. 기본 브랜드 5개는 앱에 항상 제공한다.

로컬 데이터 체크아웃은 `/Users/chunmo/Desktop/MORRIS/Project/baro-nearby-brand-catalog`다. 이 디렉터리에서 수정한 뒤 **brand-catalog**에만 커밋·푸시한다.

## 2026-12-02 국내 브랜드 확장

기존 18개에 대표 브랜드 74개를 추가해 총 **92개**, 전체 보기를 제외한 **15개 분류**로 구성했다. 가맹사업 브랜드와 국내에서 운영하는 직영 체인을 함께 포함한다. 국내 모든 프랜차이즈를 망라한 목록은 아니다. 기존 브랜드의 ID·검색어·로고·순서를 유지한다.

| 분류 | 브랜드 수 |
| --- | ---: |
| 생활·쇼핑 | 10 |
| 편의점 | 4 |
| 카페 | 13 |
| 주유소 | 4 |
| 음식 | 24 |
| 영화관 | 3 |
| 마트·슈퍼 | 9 |
| 서점·문구 | 4 |
| 세탁·빨래방 | 3 |
| 안경·미용 | 4 |
| 숙박 | 3 |
| 차량 정비 | 3 |
| 스터디카페 | 2 |
| 반려동물 | 2 |
| 전자제품 | 4 |

새 브랜드 중 64개에는 아래 공식 웹·앱의 원본 이미지를 사용했다. 검수에서 브랜드와 다른 메뉴 사진·다른 서비스 로고·흰 배경에서 보이지 않는 로고는 제외했다. 원본을 확보하지 못한 브랜드는 `mark`의 글자 표시를 사용하며 검색·저장은 동일하게 동작한다.

| 추가 브랜드 | 확인 자료 | 이미지 원본 |
| --- | --- | --- |
| 투썸플레이스 | [확인 자료](https://apps.apple.com/kr/app/%ED%88%AC%EC%8D%B8%ED%95%98%ED%8A%B8/id1225957208?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%ED%88%AC%EC%8D%B8%ED%95%98%ED%8A%B8/id1225957208?uo=4) |
| 빽다방 | [확인 자료](https://apps.apple.com/kr/app/%EB%B9%BD%EB%8B%A4%EB%B0%A9/id1423434541?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%B9%BD%EB%8B%A4%EB%B0%A9/id1423434541?uo=4) |
| 할리스 | [확인 자료](https://apps.apple.com/kr/app/%ED%95%A0%EB%A6%AC%EC%8A%A4/id956138792?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%ED%95%A0%EB%A6%AC%EC%8A%A4/id956138792?uo=4) |
| 폴바셋 | [확인 자료](https://apps.apple.com/kr/app/paul-bassett-crown-order/id1017265117?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/paul-bassett-crown-order/id1017265117?uo=4) |
| 커피빈 | [확인 자료](https://apps.apple.com/kr/app/%EC%BB%A4%ED%94%BC%EB%B9%88/id1482718354?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EC%BB%A4%ED%94%BC%EB%B9%88/id1482718354?uo=4) |
| 탐앤탐스 | [확인 자료](https://apps.apple.com/kr/app/%EB%A7%88%EC%9D%B4%ED%83%90-%ED%83%90%EC%95%A4%ED%83%90%EC%8A%A4/id977866910?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%A7%88%EC%9D%B4%ED%83%90-%ED%83%90%EC%95%A4%ED%83%90%EC%8A%A4/id977866910?uo=4) |
| 엔제리너스 | [확인 자료](https://www.lotteeatz.com/brand/angel) | 글자 표시 |
| 더벤티 | [확인 자료](https://apps.apple.com/kr/app/%EB%8D%94%EB%B2%A4%ED%8B%B0-%EB%8D%94%EB%B2%A4%ED%8B%B0-%EB%A9%A4%EB%B2%84%EC%8B%AD/id1631064511?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%8D%94%EB%B2%A4%ED%8B%B0-%EB%8D%94%EB%B2%A4%ED%8B%B0-%EB%A9%A4%EB%B2%84%EC%8B%AD/id1631064511?uo=4) |
| 텐퍼센트커피 | [확인 자료](https://apps.apple.com/kr/app/%ED%85%90%ED%8D%BC%EC%84%BC%ED%8A%B8%EC%BB%A4%ED%94%BC/id6443460235?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%ED%85%90%ED%8D%BC%EC%84%BC%ED%8A%B8%EC%BB%A4%ED%94%BC/id6443460235?uo=4) |
| 롯데리아 | [확인 자료](https://www.lotteeatz.com/brand/ria) | 글자 표시 |
| 버거킹 | [확인 자료](https://apps.apple.com/kr/app/%EB%B2%84%EA%B1%B0%ED%82%B9-%ED%96%84%EB%B2%84%EA%B1%B0-%ED%82%B9%EC%98%A4%EB%8D%94-%EB%94%9C%EB%A6%AC%EB%B2%84%EB%A6%AC/id1017567032?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%B2%84%EA%B1%B0%ED%82%B9-%ED%96%84%EB%B2%84%EA%B1%B0-%ED%82%B9%EC%98%A4%EB%8D%94-%EB%94%9C%EB%A6%AC%EB%B2%84%EB%A6%AC/id1017567032?uo=4) |
| 맘스터치 | [확인 자료](https://apps.apple.com/kr/app/%EB%A7%98%EC%8A%A4%ED%84%B0%EC%B9%98/id6475806498?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%A7%98%EC%8A%A4%ED%84%B0%EC%B9%98/id6475806498?uo=4) |
| KFC | [확인 자료](https://apps.apple.com/kr/app/kfc-korea/id1255799839?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/kfc-korea/id1255799839?uo=4) |
| 노브랜드버거 | [확인 자료](https://apps.apple.com/kr/app/%EB%85%B8%EB%B8%8C%EB%9E%9C%EB%93%9C%EB%B2%84%EA%B1%B0/id1576782382?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%85%B8%EB%B8%8C%EB%9E%9C%EB%93%9C%EB%B2%84%EA%B1%B0/id1576782382?uo=4) |
| 파리바게뜨 | [확인 자료](https://apps.apple.com/kr/app/%ED%8C%8C%EB%A6%AC%EB%B0%94%EA%B2%8C%EB%9C%A8/id1604719290?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%ED%8C%8C%EB%A6%AC%EB%B0%94%EA%B2%8C%EB%9C%A8/id1604719290?uo=4) |
| 뚜레쥬르 | [확인 자료](https://apps.apple.com/kr/app/%EB%9A%9C%EB%A0%88%EC%A5%AC%EB%A5%B4/id6443870180?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%9A%9C%EB%A0%88%EC%A5%AC%EB%A5%B4/id6443870180?uo=4) |
| 배스킨라빈스 | [확인 자료](https://apps.apple.com/kr/app/%EB%B0%B0%EC%8A%A4%ED%82%A8%EB%9D%BC%EB%B9%88%EC%8A%A4-%EB%B0%B0%EB%9D%BC%EB%A5%BC-%EB%B0%B0%EB%9D%BC%EC%95%B1%EC%9C%BC%EB%A1%9C/id6742874436?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%B0%B0%EC%8A%A4%ED%82%A8%EB%9D%BC%EB%B9%88%EC%8A%A4-%EB%B0%B0%EB%9D%BC%EB%A5%BC-%EB%B0%B0%EB%9D%BC%EC%95%B1%EC%9C%BC%EB%A1%9C/id6742874436?uo=4) |
| 던킨 | [확인 자료](https://www.dunkindonuts.co.kr/) | [공식 사이트 원본](https://www.dunkindonuts.co.kr/images/favicon_180x180.png) |
| 이삭토스트 | [확인 자료](https://www.isaac-toast.co.kr/) | [공식 사이트 원본](https://www.isaac-toast.co.kr/img/logo.svg) |
| 본죽 | [확인 자료](https://www.bonif.co.kr/) | [공식 사이트 원본](https://www.bonif.co.kr/assets/web/front/assets/images/main/main_brand_logo2.svg) |
| 한솥도시락 | [확인 자료](https://www.hsd.co.kr/) | [공식 사이트 원본](https://www.hsd.co.kr/assets/images/common/h1_logo.png) |
| 김가네 | [확인 자료](https://www.gimgane.co.kr/) | [공식 사이트 원본](https://www.gimgane.co.kr/img/common/bi.png) |
| 역전우동0410 | [확인 자료](https://udon0410.com/) | [공식 사이트 원본](https://udon0410.com/wp-content/uploads/2021/12/역전우동_파비콘-370x370.png) |
| 홍콩반점0410 | [확인 자료](https://www.theborn.co.kr/theborn_brand/%ED%99%8D%EC%BD%A9%EB%B0%98%EC%A0%90-2/) | 글자 표시 |
| BBQ | [확인 자료](https://apps.apple.com/kr/app/bbq-%EC%B9%98%ED%82%A8/id6463020512?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/bbq-%EC%B9%98%ED%82%A8/id6463020512?uo=4) |
| 교촌치킨 | [확인 자료](https://apps.apple.com/kr/app/%EA%B5%90%EC%B4%8C%EC%B9%98%ED%82%A8/id1540029579?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EA%B5%90%EC%B4%8C%EC%B9%98%ED%82%A8/id1540029579?uo=4) |
| bhc치킨 | [확인 자료](https://apps.apple.com/kr/app/bhc-%EC%B9%98%ED%82%A8-tasty-crispy-juicy/id6740256361?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/bhc-%EC%B9%98%ED%82%A8-tasty-crispy-juicy/id6740256361?uo=4) |
| 굽네치킨 | [확인 자료](https://apps.apple.com/kr/app/%EA%B5%BD%EB%84%A4/id6444176130?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EA%B5%BD%EB%84%A4/id6444176130?uo=4) |
| 도미노피자 | [확인 자료](https://apps.apple.com/kr/app/%EB%8F%84%EB%AF%B8%EB%85%B8%ED%94%BC%EC%9E%90-dominos-pizza/id371008429?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%8F%84%EB%AF%B8%EB%85%B8%ED%94%BC%EC%9E%90-dominos-pizza/id371008429?uo=4) |
| 피자헛 | [확인 자료](https://apps.apple.com/kr/app/%ED%94%BC%EC%9E%90%ED%97%9B/id393761209?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%ED%94%BC%EC%9E%90%ED%97%9B/id393761209?uo=4) |
| 청년다방 | [확인 자료](https://www.youngdabang.com/) | [공식 사이트 원본](https://www.youngdabang.com/img/common/bi_new_251209.png) |
| 이마트 | [확인 자료](https://apps.apple.com/kr/app/%EC%9D%B4%EB%A7%88%ED%8A%B8-%EB%A7%A4%EC%9E%A5%EC%87%BC%ED%95%91-%EC%A0%84-%ED%95%84%EC%88%98/id397728319?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EC%9D%B4%EB%A7%88%ED%8A%B8-%EB%A7%A4%EC%9E%A5%EC%87%BC%ED%95%91-%EC%A0%84-%ED%95%84%EC%88%98/id397728319?uo=4) |
| 홈플러스 | [확인 자료](https://apps.apple.com/kr/app/%ED%99%88%ED%94%8C%EB%9F%AC%EC%8A%A4/id429151787?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%ED%99%88%ED%94%8C%EB%9F%AC%EC%8A%A4/id429151787?uo=4) |
| 롯데마트 | [확인 자료](https://apps.apple.com/kr/app/%EB%A1%AF%EB%8D%B0%EB%A7%88%ED%8A%B8go/id987435592?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%A1%AF%EB%8D%B0%EB%A7%88%ED%8A%B8go/id987435592?uo=4) |
| 코스트코 | [확인 자료](https://apps.apple.com/kr/app/%EC%BD%94%EC%8A%A4%ED%8A%B8%EC%BD%94-%ED%99%80%EC%84%B8%EC%9D%BC-%EC%BD%94%EB%A6%AC%EC%95%84/id1477024315?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EC%BD%94%EC%8A%A4%ED%8A%B8%EC%BD%94-%ED%99%80%EC%84%B8%EC%9D%BC-%EC%BD%94%EB%A6%AC%EC%95%84/id1477024315?uo=4) |
| 트레이더스 | [확인 자료](https://store.traders.co.kr/) | [공식 사이트 원본](https://eapp-cdn.emart.com/store/main/logo_main_traders.png) |
| 노브랜드 | [확인 자료](https://www.emart.com/) | [공식 사이트 원본](https://eapp-cdn.emart.com/store/main/logo_main_nobrand.png) |
| GS더프레시 | [확인 자료](https://apps.apple.com/kr/app/id426644449) | 글자 표시 |
| 롯데슈퍼 | [확인 자료](https://company.lottemart.com/) | 글자 표시 |
| 이마트에브리데이 | [확인 자료](https://apps.apple.com/kr/app/%EC%9D%B4%EB%A7%88%ED%8A%B8%EC%97%90%EB%B8%8C%EB%A6%AC%EB%8D%B0%EC%9D%B4%EC%9D%B4%EB%A7%88%EC%9D%BC/id1110645322?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EC%9D%B4%EB%A7%88%ED%8A%B8%EC%97%90%EB%B8%8C%EB%A6%AC%EB%8D%B0%EC%9D%B4%EC%9D%B4%EB%A7%88%EC%9D%BC/id1110645322?uo=4) |
| 아트박스 | [확인 자료](https://www.artbox.co.kr/) | [공식 사이트 원본](https://www.poom.co.kr/fo/images/common/logo_switch_artbox.png) |
| 무인양품 | [확인 자료](https://apps.apple.com/kr/app/muji-kr/id6739993593?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/muji-kr/id6739993593?uo=4) |
| 이케아 | [확인 자료](https://www.ikea.com/kr/ko/) | [공식 사이트 원본](https://www.ikea.com/global/assets/logos/brand/ikea.svg) |
| 모던하우스 | [확인 자료](https://apps.apple.com/kr/app/%EA%B3%B5%EC%8B%9D%EB%AA%B0-%EB%AA%A8%EB%8D%98%ED%95%98%EC%9A%B0%EC%8A%A4-%EC%83%88%EB%A1%9C%EC%9B%80%EC%9D%B4-%EC%8B%9C%EC%9E%91%EB%90%98%EB%8A%94-%ED%95%98%EC%9A%B0%EC%8A%A4/id6450578929?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EA%B3%B5%EC%8B%9D%EB%AA%B0-%EB%AA%A8%EB%8D%98%ED%95%98%EC%9A%B0%EC%8A%A4-%EC%83%88%EB%A1%9C%EC%9B%80%EC%9D%B4-%EC%8B%9C%EC%9E%91%EB%90%98%EB%8A%94-%ED%95%98%EC%9A%B0%EC%8A%A4/id6450578929?uo=4) |
| 유니클로 | [확인 자료](https://apps.apple.com/kr/app/%EC%9C%A0%EB%8B%88%ED%81%B4%EB%A1%9C-uniqlo-%EC%87%BC%ED%95%91/id730814188?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EC%9C%A0%EB%8B%88%ED%81%B4%EB%A1%9C-uniqlo-%EC%87%BC%ED%95%91/id730814188?uo=4) |
| ABC마트 | [확인 자료](https://abcmart.a-rt.com/) | [공식 사이트 원본](https://abcmart.a-rt.com/static/images/favicon/abcmart/apple-touch-icon-180x180-precomposed.png) |
| 슈마커 | [확인 자료](https://www.shoemarker.co.kr/) | [공식 사이트 원본](https://www.shoemarker.co.kr/Images/sm_logo_180.png) |
| 탑텐 | [확인 자료](https://www.goodwearmall.com/) | [공식 사이트 원본](https://img.goodwearmall.com/cms/builder/eeb788d1-3c83-4820-a43d-683f0b408dca/cf6d9207-c7cf-4795-91c6-05e2c70daf6f/slots/af1b0b4e-f89a-4e7b-8558-a1ede8f11a15_1784601805601.png?RS=320) |
| 교보문고 | [확인 자료](https://apps.apple.com/kr/app/%EA%B5%90%EB%B3%B4%EB%AC%B8%EA%B3%A0/id464243977?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EA%B5%90%EB%B3%B4%EB%AC%B8%EA%B3%A0/id464243977?uo=4) |
| 영풍문고 | [확인 자료](https://apps.apple.com/kr/app/%EC%98%81%ED%92%8D%EB%AC%B8%EA%B3%A0/id6447231557?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EC%98%81%ED%92%8D%EB%AC%B8%EA%B3%A0/id6447231557?uo=4) |
| 알라딘중고서점 | [확인 자료](https://www.aladin.co.kr/usedstore/wgate.aspx) | [공식 사이트 원본](https://image.aladin.co.kr/img/header/2011/aladin_logo_used_new.gif) |
| 핫트랙스 | [확인 자료](https://lofreekorea.co.kr/store.html) | 글자 표시 |
| 크린토피아 | [확인 자료](https://apps.apple.com/kr/app/%ED%81%AC%EB%A6%B0%ED%86%A0%ED%94%BC%EC%95%84/id1664659696?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%ED%81%AC%EB%A6%B0%ED%86%A0%ED%94%BC%EC%95%84/id1664659696?uo=4) |
| 워시엔조이 | [확인 자료](https://www.washenjoy.com/) | [공식 사이트 원본](https://cdn.imweb.me/thumbnail/20260602/c5f3adcc0e16c.png) |
| 런드리24 | [확인 자료](https://apps.apple.com/kr/app/%EB%9F%B0%EB%93%9C%EB%A6%AC24/id6747472075?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%9F%B0%EB%93%9C%EB%A6%AC24/id6747472075?uo=4) |
| 다비치안경 | [확인 자료](https://apps.apple.com/kr/app/%EB%8B%A4%EB%B9%84%EC%B9%98%EB%A7%88%EC%BC%93-%EB%88%88%EC%9D%B4-%EB%A8%BC%EC%A0%80-%EC%B0%BE%EB%8A%94-%EB%A7%88%EC%BC%93/id6760438047?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%8B%A4%EB%B9%84%EC%B9%98%EB%A7%88%EC%BC%93-%EB%88%88%EC%9D%B4-%EB%A8%BC%EC%A0%80-%EC%B0%BE%EB%8A%94-%EB%A7%88%EC%BC%93/id6760438047?uo=4) |
| 으뜸50안경 | [확인 자료](https://www.top50glasses.com/map) | [공식 사이트 원본](https://cdn.imweb.me/thumbnail/20230612/3cb94ba6cb5ae.png) |
| 준오헤어 | [확인 자료](https://www.junohair.com/) | [공식 사이트 원본](https://www.junohair.com/static_resources/images/apple-touch-icon.png) |
| 블루클럽 | [확인 자료](https://www.blueclub.co.kr/) | [공식 사이트 원본](https://www.blueclub.co.kr/img/common/blueclub.gif) |
| 토요코인 | [확인 자료](https://apps.apple.com/kr/app/%ED%86%A0%EC%9A%94%EC%BD%94%EC%9D%B8-%EA%B3%B5%EC%8B%9D-%EC%95%B1/id1439388270?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%ED%86%A0%EC%9A%94%EC%BD%94%EC%9D%B8-%EA%B3%B5%EC%8B%9D-%EC%95%B1/id1439388270?uo=4) |
| 신라스테이 | [확인 자료](https://www.shillastay.com/) | 글자 표시 |
| 롯데시티호텔 | [확인 자료](https://www.lotte.co.kr/upload/brochure/2025_lotte_brochure_ko.pdf) | 글자 표시 |
| HD현대오일뱅크 | [확인 자료](https://www.oilbank.co.kr/) | [공식 HD현대 그룹 아이콘](https://www.hd.com/common/images/bookmark_logo.png) |
| 스피드메이트 | [확인 자료](https://www.speedmate.com/) | [공식 사이트 원본](https://www.speedmate.com/assets/global/favicon/favicon_152.png?v=20250502) |
| 현대 블루핸즈 | [확인 자료](https://www.hyundai.com/kr/ko/service-membership/service-network/service-network-information/bluehands) | 글자 표시 |
| 기아 오토큐 | [확인 자료](https://members.kia.com/kr/view/qnet/asn_prct/qnet_asn_prct_index.do) | 글자 표시 |
| 작심스터디카페 | [확인 자료](https://www.zaksim.co.kr/) | [공식 사이트 원본](https://static.wixstatic.com/media/5993f5_f5d33816a4ec4b2fbead02caaf2ea7d5%7Emv2.png/v1/fill/w_192%2Ch_192%2Clg_1%2Cusm_0.66_1.00_0.01/5993f5_f5d33816a4ec4b2fbead02caaf2ea7d5%7Emv2.png) |
| 르하임스터디카페 | [확인 자료](https://lchayimstudycafe.com/) | [공식 사이트 원본](https://cdn.imweb.me/thumbnail/20250801/ab2f69abb3b02.png) |
| 펫마트 | [확인 자료](https://www.petmart.co.kr/store) | [공식 사이트 원본](https://www.petmart.co.kr/images/hfq/header_logo.png) |
| 폴리파크 | [확인 자료](https://polypark.co.kr/stores) | [공식 사이트 원본](https://polypark.co.kr/logos/polypark-symbol.png) |
| 삼성스토어 | [확인 자료](https://www.samsungstore.com/) | [공식 사이트 원본](https://www.samsungstore.com/images/new/gnb/logo_samsungstore.png) |
| LG전자 베스트샵 | [확인 자료](https://bestshop.lge.co.kr/) | [공식 사이트 원본](https://bestshop.lge.co.kr/kr/bestshop/images/renewal/common/logo_bestshop_mo.svg) |
| 롯데하이마트 | [확인 자료](https://apps.apple.com/kr/app/%EB%A1%AF%EB%8D%B0%ED%95%98%EC%9D%B4%EB%A7%88%ED%8A%B8/id503522370?uo=4) | [공식 앱 아이콘](https://apps.apple.com/kr/app/%EB%A1%AF%EB%8D%B0%ED%95%98%EC%9D%B4%EB%A7%88%ED%8A%B8/id503522370?uo=4) |
| 전자랜드 | [확인 자료](https://www.etlandmall.co.kr/) | [공식 사이트 원본](https://www.etlandmall.co.kr/nas/cdn/design/renewal2023/images/2024/logo.png) |

로고 원본의 권리는 각 브랜드에 있다. 매장 운영 여부·영업시간·전체 지점 수는 카카오 검색 결과에 따르며, 이 목록은 실시간 영업 상태를 보증하지 않는다.

## 2026-12-02 주유소 로고 보완

- SK 주유소: 기존 연두색 단색 SK에너지 이미지를 빨강·주황의 공식 SK 그룹 로고로 교체했다. [공식 CI](https://www.sk.com/ko/about/ci.jsp), [원본 270×270 PNG](https://www.sk.com/lib/images/common/logo_270x270.png). 파일은 `logos/sk-group.png`다.
- HD현대오일뱅크: 글자 표시 대신 공식 HD현대 그룹 포워드 마크를 사용한다. [공식 그룹 홈페이지](https://www.hd.com/kr/main), [원본 300×300 PNG](https://www.hd.com/common/images/bookmark_logo.png). 파일은 `logos/hd-hyundai-group.png`다. HD현대오일뱅크 전용 CI가 아닌 그룹 심벌이다.
- 두 이미지 모두 공식 배포 원본을 변형 없이 사용한다. 새로운 파일명을 지정해 이전 이미지 캐시와 구분한다. 브랜드 ID·검색어·검색 조건·카테고리·순서는 유지한다. 현재 총 92개 중 82개가 이미지를 사용하고 10개는 글자 표시를 사용한다.
