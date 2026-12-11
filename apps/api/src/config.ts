import path from 'node:path'

export const VIGO_CAMERA_ORIGIN = 'https://camaras.vigo.org'
export const VIGO_CATALOG_URL = 'https://datos.vigo.org/data/trafico/camaras-trafico.json'
export const DEFAULT_REPLICATE_MODEL =
  'adirik/grounding-dino:efd10a8ddc57ea28773327e881ce95e20cc1d734c589f7dd01d2036921ed78aa'
export const DEFAULT_REPLICATE_INPUT =
  '{"image": "{image}", "query": "car", "box_threshold": 0.15, "text_threshold": 0.15, "show_visualisation": false}'

export type DetectorKind = 'replicate' | 'fake'
export type ReplicateOutputFormat = 'grounding_dino' | 'yolo'
export type Mask = readonly [number, number, number, number]

export interface Settings {
  apiPort: number
  host: string
  corsOrigin: string[]
  dataDir: string
  /** Poll interval for cameras with a configured viewpoint (zones drawn). */
  activePollSeconds: number
  /** Poll interval for cameras without zones; keeps admin images and candidates current. */
  idlePollSeconds: number
  sourceMaxRequestsPerSecond: number
  maxBackoffSeconds: number
  offlineAfterFailures: number
  fetchTimeoutSeconds: number
  frameRetention: number
  detector: DetectorKind
  replicateModel: string
  replicateInputTemplate: string
  replicateOutputFormat: ReplicateOutputFormat
  replicateTimeoutSeconds: number
  detectionUpscale: number
  detectionMinConfidence: number
  detectionMaxBoxArea: number
  maxConcurrentPredictions: number
  fakeDetectionsFile?: string
  viewMask: Mask
  viewMinInliers: number
  viewMinInlierRatio: number
  viewMaxExemplars: number
  blurThreshold: number
  darkThreshold: number
  availableConfirmFrames: number
  gapMargin: number
  adminToken?: string
  replicateApiToken?: string
  maxPredictionsPerHour: number
  resultFreshSeconds: number
  resultExpireSeconds: number
  candidateMaxPerCamera: number
  workerHeartbeatMaxAgeSeconds: number
}

type Env = Record<string, string | undefined>
const text = (env: Env, key: string, fallback: string) => env[key]?.trim() || fallback
function number(env: Env, key: string, fallback: number, min = 0, max = Infinity): number {
  const raw = env[key]?.trim()
  if (!raw) return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${key} must be a number between ${min} and ${max}`)
  }
  return value
}
function integer(env: Env, key: string, fallback: number, min = 0): number {
  const value = number(env, key, fallback, min)
  if (!Number.isInteger(value)) throw new Error(`${key} must be an integer`)
  return value
}
function mask(raw: string | undefined): Mask {
  if (!raw?.trim()) return [0, 0, 1, 0.09]
  const values = raw.split(',').map(Number)
  if (values.length !== 4 || values.some((v) => !Number.isFinite(v))) {
    throw new Error("VIEW_MASK must be 'x,y,w,h'")
  }
  return values as unknown as Mask
}

export function loadSettings(env: Env = process.env): Settings {
  const detector = text(env, 'DETECTOR', 'replicate')
  if (detector !== 'replicate' && detector !== 'fake') throw new Error('DETECTOR must be replicate or fake')
  const output = text(env, 'REPLICATE_OUTPUT_FORMAT', 'grounding_dino')
  if (output !== 'grounding_dino' && output !== 'yolo') {
    throw new Error('REPLICATE_OUTPUT_FORMAT must be grounding_dino or yolo')
  }
  const fakeFile = env.FAKE_DETECTIONS_FILE?.trim(), adminToken = env.ADMIN_TOKEN?.trim(), replicateToken = env.REPLICATE_API_TOKEN?.trim()
  if (adminToken && (adminToken.length < 32 || /\s/.test(adminToken))) throw new Error('ADMIN_TOKEN must be at least 32 characters without spaces')
  const fresh = number(env, 'RESULT_FRESH_SECONDS', 240, 1), expire = number(env, 'RESULT_EXPIRE_SECONDS', 900, 1)
  if (expire < fresh) throw new Error('RESULT_EXPIRE_SECONDS must not be lower than RESULT_FRESH_SECONDS')
  return {
    apiPort: integer(env, 'API_PORT', 4000, 1),
    host: text(env, 'API_HOST', '0.0.0.0'),
    corsOrigin: text(env, 'CORS_ORIGIN', 'http://localhost:5173').split(',').map((v) => v.trim()).filter(Boolean),
    dataDir: path.resolve(text(env, 'DATA_DIR', './data')),
    activePollSeconds: number(env, 'ACTIVE_POLL_SECONDS', number(env, 'POLL_INTERVAL_SECONDS', 10, 0.01), 0.01),
    idlePollSeconds: number(env, 'IDLE_POLL_SECONDS', 120, 0.01),
    sourceMaxRequestsPerSecond: number(env, 'SOURCE_MAX_REQUESTS_PER_SECOND', 2, 0.01),
    maxBackoffSeconds: number(env, 'MAX_BACKOFF_SECONDS', 60, 0.01),
    offlineAfterFailures: integer(env, 'OFFLINE_AFTER_FAILURES', 3, 1),
    fetchTimeoutSeconds: number(env, 'FETCH_TIMEOUT_SECONDS', 10, 0.01),
    frameRetention: integer(env, 'FRAME_RETENTION', 20, 1),
    detector,
    replicateModel: text(env, 'REPLICATE_MODEL', DEFAULT_REPLICATE_MODEL),
    replicateInputTemplate: text(env, 'REPLICATE_INPUT_TEMPLATE', DEFAULT_REPLICATE_INPUT),
    replicateOutputFormat: output,
    replicateTimeoutSeconds: number(env, 'REPLICATE_TIMEOUT_SECONDS', 90, 0.01),
    detectionUpscale: number(env, 'DETECTION_UPSCALE', 3, 0.1),
    detectionMinConfidence: number(env, 'DETECTION_MIN_CONFIDENCE', 0.15, 0, 1),
    detectionMaxBoxArea: number(env, 'DETECTION_MAX_BOX_AREA', 0.2, 0, 1),
    maxConcurrentPredictions: integer(env, 'MAX_CONCURRENT_PREDICTIONS', 4, 1),
    ...(fakeFile ? { fakeDetectionsFile: path.resolve(fakeFile) } : {}),
    viewMask: mask(env.VIEW_MASK),
    viewMinInliers: integer(env, 'VIEW_MIN_INLIERS', 25, 4),
    viewMinInlierRatio: number(env, 'VIEW_MIN_INLIER_RATIO', 0.25, 0, 1),
    viewMaxExemplars: integer(env, 'VIEW_MAX_EXEMPLARS', 5, 1),
    blurThreshold: number(env, 'BLUR_THRESHOLD', 1, 0),
    darkThreshold: number(env, 'DARK_THRESHOLD', 25, 0, 255),
    availableConfirmFrames: integer(env, 'AVAILABLE_CONFIRM_FRAMES', 2, 1),
    gapMargin: number(env, 'GAP_MARGIN', 1.15, 0.01),
    ...(adminToken ? { adminToken } : {}),
    ...(replicateToken ? { replicateApiToken: replicateToken } : {}),
    maxPredictionsPerHour: integer(env, 'MAX_PREDICTIONS_PER_HOUR', 300, 0),
    resultFreshSeconds: fresh,
    resultExpireSeconds: expire,
    candidateMaxPerCamera: integer(env, 'CANDIDATE_MAX_PER_CAMERA', 6, 1),
    workerHeartbeatMaxAgeSeconds: number(env, 'WORKER_HEARTBEAT_MAX_AGE_SECONDS', 30, 1),
  }
}
