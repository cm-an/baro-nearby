import {
	MAX_TRAVEL_PLACES,
	isTravelDate,
	restoreTravelPlaces,
	serializeTravelPlaces,
	type TravelPlace,
	type TravelVisit,
} from './travelPlaces.ts'
import {
	MAX_DISTRICT_VISIT_DATES,
	districtVisitHistory,
	isDistrictVisitDates,
	packDistrictVisitDates,
	restoreTravelRecord,
	sameDistrictHistory,
	type TravelIndex,
	type TravelRecord,
} from './travel.ts'

export const TRAVEL_WRITE_CONFLICT_MESSAGE =
	'다른 기기에서 같은 내용을 먼저 수정했어요. 입력은 유지했으니 최신 기록을 확인해주세요.'
const writeProtectionMessage =
	'안전한 저장 조건을 확인하지 못했어요. 서버가 최신 버전인지 확인한 뒤 다시 시도해주세요. 입력은 유지돼요.'

export class TravelApiError extends Error {
	status: number
	code?: string
	constructor(status: number, message: string, code?: string) {
		super(message)
		this.status = status
		this.code = code
	}
}
export type TravelApi = {
	request<T>(
		path: string,
		method?: string,
		body?: unknown,
		signal?: AbortSignal,
	): Promise<T>
}
export function createTravelApiClient(
	base: string,
	publicKey: string,
	getToken: () => Promise<string>,
	fetcher: typeof fetch = fetch,
): TravelApi {
	return {
		async request<T>(
			path: string,
			method = 'GET',
			body?: unknown,
			signal?: AbortSignal,
		): Promise<T> {
			const token = await getToken()
			signal?.throwIfAborted()
			const response = await fetcher(`${base.replace(/\/$/, '')}${path}`, {
				method,
				headers: {
					apikey: publicKey,
					authorization: `Bearer ${token}`,
					...(body === undefined ? {} : { 'content-type': 'application/json' }),
				},
				body: body === undefined ? undefined : JSON.stringify(body),
				signal: signal
					? AbortSignal.any([signal, AbortSignal.timeout(20000)])
					: AbortSignal.timeout(20000),
				cache: 'no-store',
			})
			signal?.throwIfAborted()
			if (response.status === 204) return undefined as T
			const value = await response.json().catch(() => null)
			signal?.throwIfAborted()
			if (!response.ok)
				throw new TravelApiError(
					response.status,
					response.status === 401
						? '로그인이 만료됐어요. 다시 로그인해주세요.'
						: response.status === 404
							? '다른 기기에서 기록이 삭제됐을 수 있어요. 다시 동기화해주세요.'
							: typeof value?.error?.message === 'string'
								? value.error.message.slice(0, 300)
								: '계정에 저장하지 못했어요. 다시 시도해주세요.',
					typeof value?.error?.code === 'string' ? value.error.code : undefined,
				)
			return value as T
		},
	}
}
type RegionRow = {
	regionId: string
	visited: boolean
	visitedOn?: string | null
	visitedDates?: string[]
	color: 'red' | null
}
type RegionValue = Pick<RegionRow, 'visited' | 'color'> & {
	visitedDates: string[]
}
type SavedRegion = RegionValue & { regionId: string }
type Page = {
	data: TravelPlace[]
	pagination: { total: number; offset: number; limit: number }
}
type SnapshotPage = {
	data: { places: TravelPlace[]; regions: RegionRow[] }
	pagination: Page['pagination']
}
const SNAPSHOT_PAGE_SIZE = 50
// Scoped to this owner-bound client, never shared across accounts or API URLs.
// A fresh client (reload, re-login or API configuration change) probes again.
const legacySnapshotClients = new WeakSet<TravelApi>()
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>
export type CloudSnapshot = { items: TravelPlace[]; record: TravelRecord }
export type CloudState = CloudSnapshot & {
	loading: boolean
	busy: boolean
	connected: boolean
	error: string
	notice: string
	lastSyncedAt: number | null
	progress: string
	imported: boolean
}
const cloudKey = (owner: string) => `baro.travel-account.v1.${owner}`
const importKey = (owner: string) => `baro.travel-import.v1.${owner}`
type ImportManifest = {
	version: 2
	owner: string
	completed: boolean
	placeIds: Record<string, string>
	confirmedPlaces: string[]
	confirmedVisits: Record<string, string[]>
}
const validImportId = (value: unknown): value is string =>
	typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/i.test(value)
const invalidImport = () =>
	new TravelApiError(
		400,
		'가져오기 기록 형식을 확인하지 못했어요. 원본을 유지해요.',
		'INVALID_IMPORT_STATE',
	)
function readImportManifest(storage: Storage, owner: string) {
	let value
	try {
		value = JSON.parse(storage.getItem(importKey(owner)) || 'null')
	} catch {
		throw new Error('가져오기 상태를 읽지 못했어요. 원본을 보존했어요.')
	}
	if (value === null) return null
	if (
		typeof value !== 'object' ||
		Array.isArray(value) ||
		![1, 2].includes(value.version) ||
		value.owner !== owner ||
		typeof value.completed !== 'boolean' ||
		!value.placeIds ||
		typeof value.placeIds !== 'object' ||
		Array.isArray(value.placeIds) ||
		Object.entries(value.placeIds).some(
			([key, target]) => !validImportId(key) || !validImportId(target),
		)
	)
		throw invalidImport()
	const placeIds = value.placeIds as Record<string, string>
	if (new Set(Object.values(placeIds)).size !== Object.keys(placeIds).length)
		throw invalidImport()
	if (
		value.version === 2 &&
		(!Array.isArray(value.confirmedPlaces) ||
			new Set(value.confirmedPlaces).size !== value.confirmedPlaces.length ||
			value.confirmedPlaces.some(
				(id: unknown) => !validImportId(id) || !Object.hasOwn(placeIds, id),
			) ||
			!value.confirmedVisits ||
			typeof value.confirmedVisits !== 'object' ||
			Array.isArray(value.confirmedVisits) ||
			Object.entries(value.confirmedVisits).some(
				([id, visits]) =>
					!value.confirmedPlaces.includes(id) ||
					!Array.isArray(visits) ||
					new Set(visits).size !== visits.length ||
					visits.some(v => !validImportId(v)),
			))
	)
		throw invalidImport()
	const confirmedVisits =
		value.version === 2
			? (value.confirmedVisits as Record<string, string[]>)
			: {}
	const manifest: ImportManifest = {
		version: 2,
		owner,
		completed: value.completed,
		placeIds: { ...placeIds },
		confirmedPlaces: value.version === 2 ? [...value.confirmedPlaces] : [],
		confirmedVisits: Object.fromEntries(
			Object.entries(confirmedVisits).map(([id, visits]) => [id, [...visits]]),
		),
	}
	return { manifest, legacy: value.version === 1 }
}
const placeBody = (p: TravelPlace) => ({
	name: p.name,
	address: p.address,
	lat: p.lat,
	lng: p.lng,
	note: p.note,
})
const visitBody = (v: TravelVisit) => ({
	date: v.date,
	note: v.note,
	inTimeline: v.inTimeline !== false,
})
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function placePatch(place: TravelPlace, original: TravelPlace) {
	const next = placeBody(place),
		prior = placeBody(original)
	// An address and its coordinates describe one location, even when a newly
	// chosen result happens to share an address or one coordinate with the old one.
	const locationChanged =
		next.address !== prior.address ||
		next.lat !== prior.lat ||
		next.lng !== prior.lng
	return {
		...(next.name !== prior.name ? { name: next.name } : {}),
		...(next.note !== prior.note ? { note: next.note } : {}),
		...(locationChanged
			? { address: next.address, lat: next.lat, lng: next.lng }
			: {}),
	}
}
function visitPatch(visit: TravelVisit, original: TravelVisit) {
	const next = visitBody(visit),
		prior = visitBody(original)
	return {
		...(next.date !== prior.date ? { date: next.date } : {}),
		...(next.note !== prior.note ? { note: next.note } : {}),
		...(next.inTimeline !== prior.inTimeline
			? { inTimeline: next.inTimeline }
			: {}),
	}
}
function withExpected<T extends object>(patch: Partial<T>, original: T) {
	const expected: Partial<T> = {}
	for (const key of Object.keys(patch) as (keyof T)[])
		expected[key] = original[key]
	return { ...patch, expected }
}
function regionValue(record: TravelRecord, id: string): RegionValue {
	const history = districtVisitHistory(record, id)
	return {
		visited: history !== undefined,
		visitedDates: history ?? [],
		color: record.regionColors?.[id] ? 'red' : null,
	}
}

function sameRegionVisit(a: RegionValue, b: RegionValue) {
	return (
		a.visited === b.visited &&
		sameDistrictHistory(a.visitedDates, b.visitedDates)
	)
}

function regionVisitBody(
	{ visited, visitedDates }: RegionValue,
	multiple: boolean,
) {
	return multiple
		? { visited, visitedDates }
		: { visited, visitedOn: visitedDates[0] ?? null }
}

export function validateCloudSnapshot(
	value: CloudSnapshot,
	index: TravelIndex,
): CloudSnapshot {
	const places = restoreTravelPlaces(serializeTravelPlaces(value.items))
	const region = restoreTravelRecord(JSON.stringify(value.record), index)
	if (places.readOnly || region.readOnly)
		throw new Error(
			'계정 기록 형식을 확인하지 못했어요. 원본을 유지한 채 다시 동기화해주세요.',
		)
	return { items: places.items, record: region.record }
}
export function readAccountCache(
	storage: Storage,
	owner: string,
	index: TravelIndex,
): (CloudSnapshot & { fetchedAt: number | null }) | null {
	try {
		const raw = JSON.parse(storage.getItem(cloudKey(owner)) || 'null')
		if (raw?.version !== 1 || raw.owner !== owner) return null
		return {
			...validateCloudSnapshot(raw, index),
			fetchedAt: typeof raw.fetchedAt === 'number' ? raw.fetchedAt : null,
		}
	} catch {
		return null
	}
}
export async function fetchCloudSnapshot(
	api: TravelApi,
	index: TravelIndex,
	signal: AbortSignal,
	progress: (text: string) => void = () => {},
	previous?: TravelRecord,
): Promise<CloudSnapshot> {
	signal.throwIfAborted()
	if (legacySnapshotClients.has(api))
		return fetchLegacyCloudSnapshot(api, index, signal, progress, previous)
	let first: SnapshotPage
	try {
		first = await api.request<SnapshotPage>(
			`/travel-snapshot?limit=${SNAPSHOT_PAGE_SIZE}&offset=0`,
			'GET',
			undefined,
			signal,
		)
	} catch (error) {
		signal.throwIfAborted()
		// Only the old router's explicit unsupported route is safe to retry.
		if (
			error instanceof TravelApiError &&
			error.status === 404 &&
			error.code === 'NOT_FOUND'
		) {
			legacySnapshotClients.add(api)
			return fetchLegacyCloudSnapshot(api, index, signal, progress, previous)
		}
		throw error
	}
	const items: TravelPlace[] = []
	let total: number | undefined
	let regions: SavedRegion[] | undefined
	for (
		let offset = 0;
		offset < MAX_TRAVEL_PLACES;
		offset += SNAPSHOT_PAGE_SIZE
	) {
		const page =
			offset === 0
				? first
				: await api.request<SnapshotPage>(
						`/travel-snapshot?limit=${SNAPSHOT_PAGE_SIZE}&offset=${offset}`,
						'GET',
						undefined,
						signal,
					)
		signal.throwIfAborted()
		validatePage(
			page?.data?.places,
			page?.pagination,
			offset,
			SNAPSHOT_PAGE_SIZE,
			total,
		)
		const pageRegions = validateRegions(page.data.regions, previous)
		if (regions !== undefined && !same(regions, pageRegions))
			throw new Error(
				'다른 기기에서 지역 기록이 변경됐어요. 다시 동기화해주세요.',
			)
		regions = pageRegions
		if (page.data.places.some(p => !p || !Array.isArray(p.visits)))
			throw new Error('방문 기록을 확인하지 못했어요. 다시 동기화해주세요.')
		total = page.pagination.total
		items.push(...page.data.places)
		progress(`장소 ${items.length}/${total}곳 확인 중`)
		if (items.length === total) break
	}
	signal.throwIfAborted()
	return snapshotFromRows(items, regions!, index)
}

function validatePage(
	items: unknown,
	pagination: Page['pagination'] | undefined,
	offset: number,
	limit: number,
	total: number | undefined,
) {
	if (
		!Array.isArray(items) ||
		!Number.isInteger(pagination?.total) ||
		pagination!.total < 0 ||
		pagination!.total > MAX_TRAVEL_PLACES ||
		pagination!.offset !== offset ||
		pagination!.limit !== limit ||
		(total !== undefined && total !== pagination!.total) ||
		items.length !== Math.min(limit, Math.max(0, pagination!.total - offset))
	)
		throw new Error('다른 기기에서 기록이 변경됐어요. 다시 동기화해주세요.')
}

function validateRegions(
	regions: RegionRow[],
	previous?: TravelRecord,
): SavedRegion[] {
	if (
		!Array.isArray(regions) ||
		regions.length > 1000 ||
		regions.some(
			r =>
				!r ||
				typeof r.regionId !== 'string' ||
				!/^\d{2}(\d{3})?$/.test(r.regionId) ||
				typeof r.visited !== 'boolean' ||
				(r.visited && r.regionId.length !== 5) ||
				(r.visitedOn != null && (!r.visited || !isTravelDate(r.visitedOn))) ||
				// A legacy response cannot prove that older visits were removed.
				(r.visitedDates === undefined &&
					Array.isArray(previous?.visitedDistrictDates?.[r.regionId])) ||
				(r.visitedDates !== undefined &&
					(!isDistrictVisitDates(r.visitedDates) ||
						r.visitedOn !== (r.visitedDates.at(-1) ?? null))) ||
				(r.color !== null && r.color !== 'red'),
		) ||
		new Set(regions.map(r => r.regionId)).size !== regions.length
	)
		throw new Error('지역 기록을 확인하지 못했어요.')
	// 0.6 returned only visitedOn. Earlier servers had no date for a mark.
	return regions
		.map(({ regionId, visited, visitedOn, visitedDates, color }) => ({
			regionId,
			visited,
			visitedDates: visitedDates ?? (visitedOn ? [visitedOn] : []),
			color,
		}))
		.sort((a, b) => a.regionId.localeCompare(b.regionId))
}

async function fetchLegacyCloudSnapshot(
	api: TravelApi,
	index: TravelIndex,
	signal: AbortSignal,
	progress: (text: string) => void,
	previous?: TravelRecord,
): Promise<CloudSnapshot> {
	const items: TravelPlace[] = []
	let total: number | undefined
	for (let offset = 0; offset < MAX_TRAVEL_PLACES; offset += 100) {
		const page = await api.request<Page>(
			`/places?limit=100&offset=${offset}`,
			'GET',
			undefined,
			signal,
		)
		signal.throwIfAborted()
		validatePage(page?.data, page?.pagination, offset, 100, total)
		total = page.pagination.total
		items.push(...page.data)
		if (items.length >= total) break
	}
	if (
		items.length !== total ||
		new Set(items.map(p => p.id)).size !== items.length
	)
		throw new Error('기록 목록이 변경됐어요. 다시 동기화해주세요.')
	let next = 0,
		done = 0
	const visitsController = new AbortController()
	const visitsSignal = AbortSignal.any([signal, visitsController.signal])
	try {
		await Promise.all(
			Array.from({ length: Math.min(4, items.length) }, async () => {
				while (next < items.length) {
					const item = items[next++]
					const result = await api.request<{ data: TravelVisit[] }>(
						`/places/${encodeURIComponent(item.id)}/visits`,
						'GET',
						undefined,
						visitsSignal,
					)
					visitsSignal.throwIfAborted()
					if (!Array.isArray(result?.data))
						throw new Error('방문 기록을 확인하지 못했어요.')
					item.visits = result.data
					progress(`장소 ${++done}/${items.length}곳 확인 중`)
				}
			}),
		)
	} catch (error) {
		visitsController.abort()
		throw error
	}
	const { data: regions } = await api.request<{ data: RegionRow[] }>(
		'/regions',
		'GET',
		undefined,
		signal,
	)
	signal.throwIfAborted()
	return snapshotFromRows(items, validateRegions(regions, previous), index)
}

function snapshotFromRows(
	items: TravelPlace[],
	regions: SavedRegion[],
	index: TravelIndex,
): CloudSnapshot {
	return validateCloudSnapshot(
		{
			items,
			record: {
				version: 2,
				boundaryVersion: index.boundaryVersion,
				visitedDistrictIds: regions.filter(r => r.visited).map(r => r.regionId),
				visitedDistrictDates: Object.fromEntries(
					regions.flatMap(r => {
						const dates = packDistrictVisitDates(r.visitedDates)
						return dates ? [[r.regionId, dates]] : []
					}),
				),
				regionColors: Object.fromEntries(
					regions.filter(r => r.color).map(r => [r.regionId, 'red']),
				),
			},
		},
		index,
	)
}

// Server-confirmed writes only. A failed request never becomes an offline upload queue.
export class AccountTravelStore {
	private state: CloudState
	private listeners = new Set<() => void>()
	private controller = new AbortController()
	private active = true
	private epoch = 0
	private owner: string
	private index: TravelIndex
	private api: TravelApi
	private storage: Storage
	constructor(
		owner: string,
		index: TravelIndex,
		api: TravelApi,
		storage: Storage,
	) {
		this.owner = owner
		this.index = index
		this.api = api
		this.storage = storage
		const cache = readAccountCache(storage, owner, index)
		let imported = false
		try {
			imported = readImportManifest(storage, owner)?.manifest.completed === true
		} catch {}
		this.state = {
			items: cache?.items || [],
			record: cache?.record || {
				version: 2,
				boundaryVersion: index.boundaryVersion,
				visitedDistrictIds: [],
			},
			loading: false,
			busy: false,
			connected: false,
			error: '',
			notice: '',
			lastSyncedAt: cache?.fetchedAt || null,
			progress: '',
			imported,
		}
	}
	getSnapshot = () => this.state
	subscribe = (listener: () => void) => {
		this.listeners.add(listener)
		return () => {
			this.listeners.delete(listener)
		}
	}
	activate() {
		if (!this.active) {
			this.active = true
			this.epoch++
			this.controller = new AbortController()
			this.update({ loading: false, busy: false })
		}
	}
	dispose() {
		this.active = false
		this.epoch++
		this.controller.abort()
	}
	private update(patch: Partial<CloudState>) {
		if (!this.active) return
		this.state = { ...this.state, ...patch }
		this.listeners.forEach(listener => listener())
	}
	private persist() {
		if (!this.active) return
		try {
			this.storage.setItem(
				cloudKey(this.owner),
				JSON.stringify({
					version: 1,
					owner: this.owner,
					items: this.state.items,
					record: this.state.record,
					fetchedAt: this.state.lastSyncedAt,
				}),
			)
		} catch {
			this.update({
				notice: '계정에는 저장됐지만 이 기기에 캐시를 보관하지 못했어요.',
			})
		}
	}
	private async request<T>(path: string, method = 'GET', body?: unknown) {
		const epoch = this.epoch
		const result = await this.api.request<T>(
			path,
			method,
			body,
			this.controller.signal,
		)
		if (!this.active || epoch !== this.epoch)
			throw new DOMException('계정 작업이 중단됐어요.', 'AbortError')
		return result
	}
	async refresh() {
		if (!this.active || this.state.loading || this.state.busy) return
		const epoch = this.epoch
		this.update({ loading: true, progress: '계정 기록 확인 중', error: '' })
		try {
			const snapshot = await fetchCloudSnapshot(
				this.api,
				this.index,
				this.controller.signal,
				progress => {
					if (epoch === this.epoch) this.update({ progress })
				},
				this.state.record,
			)
			if (!this.active || epoch !== this.epoch) return
			this.update({ ...snapshot, connected: true, lastSyncedAt: Date.now() })
			this.persist()
		} catch (error) {
			if (epoch === this.epoch)
				this.update({
					connected: false,
					error:
						error instanceof Error
							? error.message
							: '계정 기록을 불러오지 못했어요.',
				})
		} finally {
			if (epoch === this.epoch) this.update({ loading: false, progress: '' })
		}
	}
	private async mutate(work: () => Promise<void>): Promise<string | null> {
		if (!this.active || !this.state.connected || this.state.loading)
			return '계정 기록을 동기화한 후 다시 시도해주세요.'
		if (this.state.busy) return '저장이 끝난 후 다시 시도해주세요.'
		const epoch = this.epoch
		this.update({ busy: true, error: '', notice: '' })
		try {
			await work()
			if (!this.active || epoch !== this.epoch)
				return '계정이 변경되어 작업을 중단했어요.'
			this.persist()
			return null
		} catch (error) {
			const message =
				error instanceof TravelApiError && error.code === 'WRITE_CONFLICT'
					? error.message.startsWith(TRAVEL_WRITE_CONFLICT_MESSAGE)
						? error.message
						: TRAVEL_WRITE_CONFLICT_MESSAGE
					: error instanceof Error
						? error.message
						: '계정 저장을 완료하지 못했어요.'
			if (epoch !== this.epoch) return '계정이 변경되어 작업을 중단했어요.'
			this.update({
				error: message,
				...(!(error instanceof TravelApiError) ||
				error.status === 401 ||
				error.status >= 500
					? { connected: false }
					: {}),
			})
			return message
		} finally {
			if (epoch === this.epoch) this.update({ busy: false, progress: '' })
		}
	}
	private async protectedRequest<T>(
		path: string,
		method: string,
		body: unknown,
	) {
		try {
			return await this.request<T>(path, method, body)
		} catch (error) {
			// Older APIs reject the unknown expected object. Never remove the guard
			// and retry a write merely to make an incompatible server accept it.
			if (
				error instanceof TravelApiError &&
				((error.status === 400 && error.code === 'INVALID_INPUT') ||
					error.status === 428)
			)
				throw new TravelApiError(
					error.status,
					writeProtectionMessage,
					'WRITE_PROTECTION_REQUIRED',
				)
			throw error
		}
	}
	private rememberPlace(item: TravelPlace) {
		item = restoreTravelPlaces(serializeTravelPlaces([item])).items[0]
		this.update({
			items: [item, ...this.state.items.filter(p => p.id !== item.id)],
		})
		this.persist()
	}
	private async savePlaceCore(
		place: TravelPlace,
		initialVisit?: TravelVisit,
		original?: TravelPlace | null,
		onSaved?: () => void,
	) {
		const prior = this.state.items.find(p => p.id === place.id)
		// The editor's baseline stays fixed while a refresh may replace the cache.
		// null explicitly means creation; omitted baselines retain internal callers.
		const baseline = original === undefined ? prior : original
		if (baseline && baseline.id !== place.id)
			throw new TravelApiError(400, '수정할 장소를 확인하지 못했어요.')
		if (baseline && !prior)
			throw new TravelApiError(
				404,
				'다른 기기에서 기록이 삭제됐을 수 있어요. 다시 동기화해주세요.',
			)
		const body = baseline
			? placePatch(place, baseline)
			: { ...placeBody(place), id: place.id }
		const path = `/places${baseline ? `/${place.id}` : ''}`
		let saved: TravelPlace
		try {
			saved = (
				baseline && Object.keys(body).length
					? await this.protectedRequest<{ data: TravelPlace }>(
							path,
							'PATCH',
							withExpected(body, placeBody(baseline)),
						)
					: await this.request<{ data: TravelPlace }>(
							path,
							baseline ? 'GET' : 'POST',
							baseline ? undefined : body,
						)
			).data
		} catch (error) {
			if (
				!(error instanceof TravelApiError) ||
				error.status !== 409 ||
				baseline
			)
				throw error
			saved = (await this.request<{ data: TravelPlace }>(`/places/${place.id}`))
				.data
			if (!same(placeBody(saved), placeBody(place)))
				throw new TravelApiError(
					409,
					'같은 ID의 다른 장소가 있어요. 다시 동기화해주세요.',
				)
		}
		if (onSaved) {
			if (saved.id !== place.id || !same(placeBody(saved), placeBody(place)))
				throw new TravelApiError(
					400,
					'가져온 장소의 저장 응답을 확인하지 못했어요.',
				)
			// The POST may have committed even if loading its visits fails next.
			onSaved()
		}
		const visits =
			prior?.visits ||
			(
				await this.request<{ data: TravelVisit[] }>(
					`/places/${place.id}/visits`,
				)
			).data
		this.rememberPlace({ ...saved, visits })
		if (initialVisit) {
			try {
				await this.saveVisitCore(place.id, initialVisit, null)
			} catch (error) {
				if (error instanceof DOMException && error.name === 'AbortError')
					throw error
				throw new TravelApiError(
					error instanceof TravelApiError ? error.status : 503,
					`장소는 저장됐지만 첫 방문 기록을 저장하지 못했어요. ${error instanceof TravelApiError ? error.message : '연결을 확인해주세요.'} 동기화를 다시 시도한 후 같은 화면에서 저장해주세요.`,
				)
			}
		}
	}
	savePlace = (
		place: TravelPlace,
		visit?: TravelVisit,
		original?: TravelPlace | null,
	) => this.mutate(() => this.savePlaceCore(place, visit, original))
	private async saveVisitCore(
		placeId: string,
		visit: TravelVisit,
		original?: TravelVisit | null,
	) {
		const place = this.state.items.find(p => p.id === placeId)
		if (!place)
			throw new TravelApiError(
				404,
				'장소를 찾을 수 없어요. 다시 동기화해주세요.',
			)
		const prior = place.visits?.find(v => v.id === visit.id)
		const baseline = original === undefined ? prior : original
		if (baseline && baseline.id !== visit.id)
			throw new TravelApiError(400, '수정할 방문 기록을 확인하지 못했어요.')
		if (baseline && !prior)
			throw new TravelApiError(
				404,
				'다른 기기에서 기록이 삭제됐을 수 있어요. 다시 동기화해주세요.',
			)
		const body = baseline
			? visitPatch(visit, baseline)
			: { ...visitBody(visit), id: visit.id }
		const path = `/places/${placeId}/visits${baseline ? `/${visit.id}` : ''}`
		let saved: TravelVisit
		try {
			saved = (
				baseline && Object.keys(body).length
					? await this.protectedRequest<{ data: TravelVisit }>(
							path,
							'PATCH',
							withExpected(body, visitBody(baseline)),
						)
					: await this.request<{ data: TravelVisit }>(
							path,
							baseline ? 'GET' : 'POST',
							baseline ? undefined : body,
						)
			).data
		} catch (error) {
			if (
				!(error instanceof TravelApiError) ||
				error.status !== 409 ||
				baseline
			)
				throw error
			saved = (
				await this.request<{ data: TravelVisit }>(
					`/places/${placeId}/visits/${visit.id}`,
				)
			).data
			if (!same(visitBody(saved), visitBody(visit)))
				throw new TravelApiError(
					409,
					'같은 ID의 다른 방문 기록이 있어요. 다시 동기화해주세요.',
				)
		}
		this.rememberPlace({
			...place,
			visits: [saved, ...(place.visits || []).filter(v => v.id !== visit.id)],
		})
	}
	saveVisit = (
		placeId: string,
		visit: TravelVisit,
		original?: TravelVisit | null,
	) => this.mutate(() => this.saveVisitCore(placeId, visit, original))
	removePlace = (id: string) =>
		this.mutate(async () => {
			try {
				await this.request(`/places/${id}`, 'DELETE')
			} catch (error) {
				if (!(error instanceof TravelApiError) || error.status !== 404)
					throw error
			}
			this.update({ items: this.state.items.filter(p => p.id !== id) })
		})
	removeVisit = (placeId: string, id: string) =>
		this.mutate(async () => {
			try {
				await this.request(`/places/${placeId}/visits/${id}`, 'DELETE')
			} catch (error) {
				if (!(error instanceof TravelApiError) || error.status !== 404)
					throw error
			}
			const place = this.state.items.find(p => p.id === placeId)
			if (place)
				this.rememberPlace({
					...place,
					visits: place.visits?.filter(v => v.id !== id),
				})
		})
	private async saveRegionCore(
		id: string,
		value: RegionValue,
		prior: RegionValue,
	) {
		// Use the same representation on both sides of a conditional write.
		// A deletion can change older dates without changing the latest date.
		const multiple =
			value.visitedDates.length > 1 || prior.visitedDates.length > 1
		const changedVisit = !sameRegionVisit(value, prior)
		const patch = {
			...(changedVisit ? regionVisitBody(value, multiple) : {}),
			...(value.color !== prior.color ? { color: value.color } : {}),
		}
		if (!Object.keys(patch).length) return
		let saved: SavedRegion
		try {
			const result = await this.protectedRequest<{ data: RegionRow }>(
				`/regions/${id}`,
				'PUT',
				withExpected(patch, {
					...regionVisitBody(prior, multiple),
					color: prior.color,
				}),
			)
			saved = validateRegions([result.data])[0]
			if (
				saved.regionId !== id ||
				(multiple && result.data.visitedDates === undefined) ||
				(changedVisit && !sameRegionVisit(saved, value))
			)
				throw new Error('지역 기록을 확인하지 못했어요.')
		} catch (error) {
			if (error instanceof TravelApiError && error.code === 'WRITE_CONFLICT') {
				// A rejected map action must show the server's region values, not an
				// optimistic retry. Other places and unsaved editor drafts stay intact.
				try {
					const { data } = await this.request<{ data: RegionRow[] }>('/regions')
					const fresh = snapshotFromRows(
						this.state.items,
						validateRegions(data, this.state.record),
						this.index,
					)
					this.update({ record: fresh.record })
					this.persist()
				} catch (refreshError) {
					if (
						refreshError instanceof DOMException &&
						refreshError.name === 'AbortError'
					)
						throw refreshError
					this.update({ connected: false })
					throw new TravelApiError(
						409,
						`${TRAVEL_WRITE_CONFLICT_MESSAGE} 최신 지역 기록을 불러오지 못했어요. 다시 동기화해주세요.`,
						'WRITE_CONFLICT',
					)
				}
			}
			throw error
		}
		const colors = { ...this.state.record.regionColors }
		if (saved.color) colors[id] = saved.color
		else delete colors[id]
		const dates = { ...this.state.record.visitedDistrictDates }
		const packedDates = packDistrictVisitDates(saved.visitedDates)
		if (packedDates) dates[id] = packedDates
		else delete dates[id]
		const record: TravelRecord = {
			...this.state.record,
			visitedDistrictIds: saved.visited
				? [...new Set([...this.state.record.visitedDistrictIds, id])]
				: this.state.record.visitedDistrictIds.filter(v => v !== id),
			regionColors: colors,
		}
		if (Object.keys(dates).length) record.visitedDistrictDates = dates
		else delete record.visitedDistrictDates
		this.update({ record })
		this.persist()
	}
	saveRecord = (next: TravelRecord) =>
		this.mutate(async () => {
			const prior = this.state.record
			for (const id of new Set([
				...prior.visitedDistrictIds,
				...next.visitedDistrictIds,
				...Object.keys(prior.regionColors || {}),
				...Object.keys(next.regionColors || {}),
			])) {
				const value = regionValue(next, id)
				const original = regionValue(prior, id)
				if (original.color === value.color && sameRegionVisit(original, value))
					continue
				if (!this.index.byId.has(id)) continue
				await this.saveRegionCore(id, value, original)
			}
		})
	importGuest = (guest: CloudSnapshot) =>
		this.mutate(async () => {
			const receipt = readImportManifest(this.storage, this.owner)
			if (this.state.imported || receipt?.manifest.completed) {
				this.update({ imported: true })
				return
			}
			guest = validateCloudSnapshot(guest, this.index)
			if (
				guest.record.unmappedTownIds?.length ||
				guest.record.visitedDistrictIds.some(
					id => this.index.byId.get(id)?.level !== 'district',
				) ||
				Object.keys(guest.record.regionColors || {}).some(
					id =>
						!['province', 'district'].includes(
							this.index.byId.get(id)?.level || '',
						),
				)
			)
				throw new TravelApiError(
					400,
					'이전 경계에서 옮기지 못한 지역이 있어 가져오기를 멈췄어요. 이 기기의 원본 기록은 그대로 보존돼요.',
				)
			const manifest: ImportManifest = receipt?.manifest || {
				version: 2,
				owner: this.owner,
				completed: false,
				placeIds: {},
				confirmedPlaces: [],
				confirmedVisits: {},
			}
			const previousMappings = new Set(Object.keys(manifest.placeIds))
			const epoch = this.epoch
			const loadSnapshot = async () => {
				const snapshot = await fetchCloudSnapshot(
					this.api,
					this.index,
					this.controller.signal,
					undefined,
					this.state.record,
				)
				if (!this.active || epoch !== this.epoch)
					throw new DOMException('계정 작업이 중단됐어요.', 'AbortError')
				this.update({ ...snapshot, lastSyncedAt: Date.now() })
				this.persist()
				return snapshot
			}
			const snapshot = await loadSnapshot()
			// Another tab can finish or advance the import while this read waits.
			const latestReceipt = readImportManifest(this.storage, this.owner)
			if (latestReceipt?.manifest.completed) {
				this.update({ imported: true })
				return
			}
			if (!same(latestReceipt, receipt))
				throw new TravelApiError(
					409,
					'다른 창에서 가져오기 상태가 바뀌었어요. 원본을 보존했으니 다시 동기화한 뒤 시도해주세요.',
					'IMPORT_CONFLICT',
				)
			const confirmedVisits = (sourceId: string) =>
				Object.hasOwn(manifest.confirmedVisits, sourceId)
					? manifest.confirmedVisits[sourceId]
					: []
			const confirmPlace = (sourceId: string) => {
				if (!manifest.confirmedPlaces.includes(sourceId))
					manifest.confirmedPlaces.push(sourceId)
			}
			const confirmVisit = (sourceId: string, visitId: string) => {
				confirmPlace(sourceId)
				manifest.confirmedVisits[sourceId] = [
					...new Set([...confirmedVisits(sourceId), visitId]),
				]
			}
			const persistManifest = () =>
				this.storage.setItem(importKey(this.owner), JSON.stringify(manifest))
			const deleted = () =>
				new TravelApiError(
					404,
					'가져오던 계정 기록을 확인할 수 없어요. 삭제됐을 수 있어 다시 만들지 않고 멈췄어요. 이 기기의 원본은 그대로 보존돼요.',
					'TARGET_DELETED',
				)
			const conflict = () =>
				new TravelApiError(
					409,
					'가져오던 계정 기록의 내용이 달라졌어요. 기존 기록과 이 기기의 원본을 보존하고 멈췄어요.',
					'IMPORT_CONFLICT',
				)
			const visitConflict = () =>
				new TravelApiError(
					409,
					'같은 방문 ID의 내용이 달라 가져오기를 멈췄어요. 기존 기록은 보존됐어요.',
					'IMPORT_CONFLICT',
				)
			// Collision separation is allowed only when this source ID has never
			// received a mapping. A retry must keep the original target forever.
			for (const place of guest.items) {
				if (Object.hasOwn(manifest.placeIds, place.id)) continue
				const existing = snapshot.items.find(p => p.id === place.id)
				const collision =
					existing &&
					(!same(placeBody(existing), placeBody(place)) ||
						(place.visits || []).some(v => {
							const found = existing.visits?.find(saved => saved.id === v.id)
							return found && !same(visitBody(found), visitBody(v))
						}))
				const target = collision ? crypto.randomUUID() : place.id
				if (
					Object.values(manifest.placeIds).includes(target) ||
					(collision && snapshot.items.some(p => p.id === target))
				)
					throw conflict()
				manifest.placeIds[place.id] = target
			}
			const additions = guest.items.filter(
				p =>
					!snapshot.items.some(saved => saved.id === manifest.placeIds[p.id]),
			)
			if (snapshot.items.length + additions.length > MAX_TRAVEL_PLACES)
				throw new TravelApiError(
					409,
					'가져오면 장소 200개를 초과해요. 계정 기록을 정리한 후 다시 시도해주세요.',
				)
			// Validate the entire retry before writing anything. Legacy mappings
			// have no acknowledgement ledger, so edited/missing targets are ambiguous.
			for (const place of guest.items) {
				const existing = snapshot.items.find(
					p => p.id === manifest.placeIds[place.id],
				)
				const legacy = receipt?.legacy && previousMappings.has(place.id)
				const confirmed = manifest.confirmedPlaces.includes(place.id)
				if ((legacy || confirmed) && !existing) throw deleted()
				if (
					existing &&
					(legacy || !confirmed) &&
					!same(placeBody(existing), placeBody(place))
				)
					throw conflict()
				if (
					new Set([
						...(existing?.visits || []).map(v => v.id),
						...(place.visits || []).map(v => v.id),
					]).size > 100
				)
					throw new TravelApiError(
						409,
						'가져오면 장소별 방문 100개를 초과해요.',
					)
				for (const visit of place.visits || []) {
					const saved = existing?.visits?.find(v => v.id === visit.id)
					if (!saved && confirmedVisits(place.id).includes(visit.id))
						throw deleted()
					if (saved && !same(visitBody(saved), visitBody(visit)))
						throw visitConflict()
					if (saved) confirmVisit(place.id, visit.id)
				}
				if (existing) confirmPlace(place.id)
			}
			// Check the union before uploading any places or changing any regions.
			const regions = [
				...new Set([
					...guest.record.visitedDistrictIds,
					...Object.keys(guest.record.regionColors || {}),
				]),
			].map(id => {
				const prior = regionValue(snapshot.record, id)
				const incoming = regionValue(guest.record, id)
				const visitedDates = [
					...new Set([...prior.visitedDates, ...incoming.visitedDates]),
				].sort()
				if (visitedDates.length > MAX_DISTRICT_VISIT_DATES)
					throw new TravelApiError(
						409,
						`가져오면 한 지역의 방문 날짜가 ${MAX_DISTRICT_VISIT_DATES}개를 초과해요.`,
					)
				return {
					id,
					prior,
					value: {
						visited: prior.visited || incoming.visited,
						visitedDates,
						color: prior.color ?? incoming.color,
					},
				}
			})
			// Persist stable targets and adopted acknowledgements before a POST.
			persistManifest()
			for (const [i, place] of guest.items.entries()) {
				this.update({
					progress: `장소 ${i + 1}/${guest.items.length}곳 가져오는 중`,
				})
				const id = manifest.placeIds[place.id]
				if (!this.state.items.some(p => p.id === id)) {
					await this.savePlaceCore({ ...place, id }, undefined, null, () => {
						confirmPlace(place.id)
						persistManifest()
					})
				}
				for (const visit of place.visits || []) {
					const existing = this.state.items
						.find(p => p.id === id)
						?.visits?.find(v => v.id === visit.id)
					if (!existing) await this.saveVisitCore(id, visit, null)
					else if (!same(visitBody(existing), visitBody(visit)))
						throw visitConflict()
					confirmVisit(place.id, visit.id)
					persistManifest()
				}
			}
			for (const { id, prior, value } of regions)
				await this.saveRegionCore(id, value, prior)
			const fresh = await loadSnapshot()
			for (const id of guest.record.visitedDistrictIds) {
				const incoming = regionValue(guest.record, id)
				const saved = regionValue(fresh.record, id)
				if (!saved.visited) throw deleted()
				if (
					incoming.visitedDates.some(date => !saved.visitedDates.includes(date))
				)
					throw conflict()
			}
			for (const place of guest.items) {
				const existing = fresh.items.find(
					p => p.id === manifest.placeIds[place.id],
				)
				if (!existing) throw deleted()
				for (const visit of place.visits || []) {
					const saved = existing.visits?.find(v => v.id === visit.id)
					if (!saved) throw deleted()
					if (!same(visitBody(saved), visitBody(visit))) throw visitConflict()
				}
			}
			manifest.completed = true
			persistManifest()
			this.update({
				imported: true,
				notice: '이 기기 기록을 가져왔어요. 브라우저 원본도 그대로 보관돼요.',
			})
		})
}
