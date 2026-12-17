import { readBrand } from './brandCatalog.ts'
import { isPlaceFavorite } from './favorites.ts'
import type { Brand, Favorite } from './types.ts'

export const FRANCHISE_PAGE_SIZE = 12

// 공정위 검색 RPC와 같은 비교 기준. 표시 이름과 실제 장소 검색어는 보존한다.
function key(text: string) {
	return text
		.normalize('NFKC')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]/gu, '')
}

export function franchiseQuery(value: string) {
	const query = value.normalize('NFC').trim().replace(/\s+/g, ' ')
	if (!query || query.length > 60 || !key(query)) return ''
	// 장소 직접 검색도 받는 입력창이므로 연락처·주소 형태는 자동 제안에서 제외한다.
	if (
		/[\u0000-\u001f\u007f@]|:\/\/|www\./i.test(query) ||
		/\d{7}/.test(query.replace(/[\s().+-]/g, '')) ||
		/(?:대로|번길)\s*\d|\d+-\d+/.test(query)
	)
		return ''
	// '샤브로21', '읍천리 382'처럼 지번과 구별하기 어려운 상호는
	// 번호 바로 앞의 단어만 조회한다. 행정구역이 포함된 주소는 건너뛴다.
	if (/\d+\s*(?:동|호)(?:\s|$)/.test(query))
		return query.match(/^([가-힣]{2,})\d+호$/)?.[1] || ''
	const numbered = query.match(/([가-힣]{2,}(?:로|길|동|읍|면|리|가))\s*\d/)
	if (numbered) {
		if (/(?:시|도|구|군|읍|면|동|리)\s/.test(query.slice(0, numbered.index)))
			return ''
		return numbered[1]
	}
	return query
}

function bilingualName(name: string) {
	const parts = name.match(/^([^()（）]+)[(（]([^()（）]+)[)）]$/)
	if (!parts) return
	const [, main, alias] = parts
	if (
		(/[가-힣]/.test(main) && /\p{Script=Latin}/u.test(alias)) ||
		(/\p{Script=Latin}/u.test(main) && /[가-힣]/.test(alias))
	)
		return { main: main.trim(), alias: alias.trim() }
}

function readFranchise(value: unknown): Brand | null {
	if (!value || typeof value !== 'object') return null
	const { id, name, industry, subindustry } = value as Record<string, unknown>
	if (
		typeof id !== 'string' ||
		!/^ftc-\d{6,20}$/.test(id) ||
		typeof name !== 'string' ||
		name.length > 60 ||
		!key(name) ||
		![industry, subindustry].every(
			v =>
				typeof v === 'string' &&
				v.length <= 60 &&
				!/[\u0000-\u001f\u007f]/.test(v),
		)
	)
		return null
	const label = name.normalize('NFC').trim()
	const description = [
		...new Set([industry, subindustry].filter(Boolean)),
	].join(' · ')
	// 계정 및 기기에는 기존 v4 브랜드 스냅샷에 허용된 필드만 저장한다.
	return readBrand({
		id,
		name: label,
		query: bilingualName(label)?.main || label,
		mark: label.match(/[\p{L}\p{N}]/u)?.[0],
		color: '#B93619',
		bg: '#FFF1EB',
		description: description || '프랜차이즈',
	})
}

export async function requestFranchiseBrands(
	url: string,
	publicKey: string,
	value: string,
	offset: number,
	signal: AbortSignal,
	fetcher = fetch,
) {
	const query = franchiseQuery(value)
	if (!query) return { brands: [], more: false }
	const response = await fetcher(
		url.replace(/\/$/, '') + '/rest/v1/rpc/search_franchise_brands',
		{
			method: 'POST',
			headers: { apikey: publicKey, 'Content-Type': 'application/json' },
			body: JSON.stringify({
				p_query: query,
				p_limit: FRANCHISE_PAGE_SIZE + 1,
				p_offset: offset,
			}),
			signal,
			credentials: 'omit',
			referrerPolicy: 'no-referrer',
		},
	)
	if (!response.ok) throw new Error('브랜드를 불러오지 못했어요.')
	const rows: unknown = await response.json()
	if (!Array.isArray(rows) || rows.length > FRANCHISE_PAGE_SIZE + 1)
		throw new Error('브랜드 목록 형식을 확인해 주세요.')
	const brands = rows.slice(0, FRANCHISE_PAGE_SIZE).map(row => {
		const brand = readFranchise(row)
		if (!brand) throw new Error('브랜드 정보를 확인해 주세요.')
		return brand
	})
	return { brands, more: rows.length > FRANCHISE_PAGE_SIZE }
}

// 카탈로그 이름·검색어와 표기가 모두 다른 경우만 정확한 별칭으로 연결한다.
const aliases = new Map([
	['mega', ['메가엠지씨커피', 'megamgccoffee']],
	['ediya', ['이디야커피']],
])

function names(brand: Brand) {
	const keys = [
		key(brand.name),
		key(brand.query),
		...(aliases.get(brand.id) || []),
	]
	const parts = bilingualName(brand.name)
	if (parts) keys.push(key(parts.main), key(parts.alias))
	return keys.filter(Boolean)
}

export function brandSuggestions(
	query: string,
	catalog: Brand[],
	favorites: Favorite[],
	franchises: Brand[],
) {
	const match = key(query)
	const partialQuery = key(franchiseQuery(query)) !== match
	const saved = favorites.filter(
		(item): item is Brand =>
			!isPlaceFavorite(item) && (!!item.custom || item.id.startsWith('ftc-')),
	)
	if (!query) return { items: [...catalog, ...saved], exact: undefined }
	const byName = new Map<string, Brand>()
	const byId = new Map<string, Brand>()
	const results = new Map<string, Brand>()
	let exact: Brand | undefined
	const all = [...catalog, ...saved, ...franchises]
	for (const [index, brand] of all.entries()) {
		const keys = names(brand)
		const existing =
			byId.get(brand.id) || keys.map(k => byName.get(k)).find(Boolean)
		const preferred = existing || brand
		byId.set(brand.id, preferred)
		if (!existing) for (const k of keys) byName.set(k, brand)
		// 별칭으로 찾은 서버 결과도 대응하는 기존 브랜드로 보여준다.
		if (index < catalog.length) keys.push(key(brand.id))
		if (
			(!partialQuery && index >= catalog.length + saved.length) ||
			(match
				? keys.some(k => k.includes(match))
				: [brand.name, brand.query].some(v => v.includes(query)))
		) {
			results.set(preferred.id, preferred)
			if (match && keys.includes(match)) exact ??= preferred
		}
	}
	return { items: [...results.values()], exact }
}
