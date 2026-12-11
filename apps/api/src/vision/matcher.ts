import type { Mask, Settings } from '../config.js'
import { identity, multiply } from './matrix.js'
import type { VisionPool } from './pool.js'
import type { Description, Features, MatchConfig, PairMatch } from './types.js'

export interface CachedExemplar { viewId: number; exemplarId: number; isReference: boolean; brightness: number; refHomography: number[][]; features: Features }
export interface ViewMatch { viewId: number; exemplarId: number; confidence: number; inliers: number; homography: number[][] }
export const DEFAULT_MATCH_CONFIG: MatchConfig = { minInliers: 25, ratioTest: 0.8, ransacPx: 4, maxScaleChange: 1.25, maxTranslation: 0.25 }
export class ViewMatcher {
  readonly config: MatchConfig
  constructor(readonly pool: VisionPool, config: Partial<MatchConfig> = {}) { this.config = { ...DEFAULT_MATCH_CONFIG, ...config } }
  describe(jpeg: Buffer, mask: Mask, blurThreshold = 0, darkThreshold = 0): Promise<Description> { return this.pool.describe(jpeg, { mask, blurThreshold, darkThreshold }) }
  matchPair(exemplar: Features, frame: Features): Promise<PairMatch | null> { return this.pool.match(exemplar, frame, this.config) }
  accepts(match: PairMatch | null): match is PairMatch { return !!match && match.inliers >= this.config.minInliers && match.inlierRatio >= 0.25 }
  confidence(match: PairMatch): number { return Math.round(Math.min(1, match.inliers / (3 * this.config.minInliers)) * Math.min(1, 2 * match.inlierRatio) * 1000) / 1000 }
}
export async function bestView(matcher: ViewMatcher, frame: Features, exemplars: CachedExemplar[]): Promise<ViewMatch | null> {
  let best: { score: number; match: PairMatch; exemplar: CachedExemplar } | null = null
  for (const exemplar of exemplars) {
    const match = await matcher.matchPair(exemplar.features, frame)
    if (!matcher.accepts(match)) continue
    const score = matcher.confidence(match)
    if (!best || score > best.score || (score === best.score && match.inliers > best.match.inliers)) best = { score, match, exemplar }
  }
  if (!best) return null
  const homography = multiply(best.match.homography, best.exemplar.refHomography)
  const divisor = homography[2]![2]!
  return { viewId: best.exemplar.viewId, exemplarId: best.exemplar.exemplarId, confidence: best.score, inliers: best.match.inliers, homography: homography.map((row) => row.map((v) => v / divisor)) }
}
export const toMatrix = (value: number[][] | null): number[][] => value ?? identity()
export function matcherConfig(settings: Settings): Partial<MatchConfig> { return { minInliers: settings.viewMinInliers } }
