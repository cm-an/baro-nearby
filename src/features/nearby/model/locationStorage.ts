import { serializeSavedLocations } from './locations.ts'
import type { SavedLocation } from './types.ts'

export type SavedLocationPersistence = {
	persisted: boolean
	message: string
}

export function persistSavedLocations(
	items: SavedLocation[],
	successMessage: string,
	writeRaw: (raw: string) => void,
): SavedLocationPersistence {
	try {
		writeRaw(serializeSavedLocations(items))
		return { persisted: true, message: successMessage }
	} catch {
		return {
			persisted: false,
			message: '기기에 저장하지 못했어요. 변경사항은 이번 방문에서만 유지돼요.',
		}
	}
}
