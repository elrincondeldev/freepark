import { normalizeCameraId } from './camera-ids.js'
import { HttpError } from './errors.js'
export function cameraId(raw: string): string { try { return normalizeCameraId(raw) } catch (error) { throw new HttpError(400, (error as Error).message) } }
export function numericId(raw: string, kind: string): number { const id = Number(raw); if (!/^\d+$/.test(raw) || !Number.isSafeInteger(id) || id <= 0) throw new HttpError(404, `${kind} not found`); return id }
