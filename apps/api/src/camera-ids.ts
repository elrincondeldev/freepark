const ID_RE = /^\d{1,3}$/
const VIGO_HOST = 'camaras.vigo.org'

export class InvalidCameraId extends Error {
  constructor(message: string) { super(message); this.name = 'InvalidCameraId' }
}

export function normalizeCameraId(raw: unknown): string {
  const value = String(raw).trim()
  if (!ID_RE.test(value)) throw new InvalidCameraId(`invalid camera id: ${value}`)
  return value.padStart(2, '0')
}

export function isVigoCameraId(raw: unknown): raw is string {
  return typeof raw === 'string' && ID_RE.test(raw.trim())
}

export function parseCameraInput(raw: string): string {
  const value = raw.trim()
  if (ID_RE.test(value)) return normalizeCameraId(value)
  let url: URL
  try { url = new URL(value.includes('://') ? value : `https://${value}`) } catch {
    throw new InvalidCameraId(`not a Vigo camera URL: ${value}`)
  }
  const standardPort = !url.port || url.port === (url.protocol === 'http:' ? '80' : '443')
  if (!['http:', 'https:'].includes(url.protocol) || url.hostname !== VIGO_HOST ||
      !url.pathname.endsWith('/cam.php') || url.username || url.password || !standardPort) {
    throw new InvalidCameraId(`not a Vigo camera URL: ${value}`)
  }
  const id = url.searchParams.get('id')
  if (!id) throw new InvalidCameraId(`camera URL has no id: ${value}`)
  return normalizeCameraId(id)
}

export function vigoCameraUrl(cameraId: string): string {
  return `https://${VIGO_HOST}/webcam/cam.php?id=${normalizeCameraId(cameraId)}`
}
