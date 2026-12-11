import type { Mask } from '../config.js'
export interface Quality { ok: boolean; sharpness: number; brightness: number; reason: 'too dark' | 'too blurred' | null }
export interface Features { keypoints: Float32Array; descriptors: Uint8Array; descriptorRows: number; width: number; height: number }
export interface Description { width: number; height: number; quality: Quality; features: Features }
export interface PairMatch { inliers: number; good: number; homography: number[][]; inlierRatio: number }
export interface MatchConfig { minInliers: number; ratioTest: number; ransacPx: number; maxScaleChange: number; maxTranslation: number }
export interface DescribeOptions { mask: Mask; blurThreshold: number; darkThreshold: number; nFeatures?: number }
export interface RawPairMatch { inliers: number; good: number; homography: number[] | null }
