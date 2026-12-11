import { parentPort } from 'node:worker_threads'
import sharp from 'sharp'
import cvModule from '@techstark/opencv-js'

const cv = await cvModule
const alive = new Set()
const keep = (value) => { alive.add(value); return value }
function release() { for (const value of alive) { try { value.delete() } catch { /* already released */ } } alive.clear() }
function maskMat(width, height, mask) {
  const result = keep(cv.matFromArray(height, width, cv.CV_8UC1, new Uint8Array(width * height).fill(255)))
  const [x, y, w, h] = mask
  const x0 = Math.max(0, Math.floor(x * width)), x1 = Math.min(width, Math.floor((x + w) * width))
  const y0 = Math.max(0, Math.floor(y * height)), y1 = Math.min(height, Math.floor((y + h) * height))
  for (let row = y0; row < y1; row++) result.data.fill(0, row * width + x0, row * width + x1)
  return result
}
function quality(gray, options) {
  const width = gray.cols, height = gray.rows
  const mask = maskMat(width, height, options.mask), eroded = keep(new cv.Mat()), kernel = keep(cv.Mat.ones(5, 5, cv.CV_8UC1))
  cv.erode(mask, eroded, kernel)
  let count = 0, sum = 0, square = 0
  for (let i = 0; i < eroded.data.length; i++) if (eroded.data[i]) { const v = gray.data[i]; count++; sum += v; square += v * v }
  if (!count) return { ok: false, sharpness: 0, brightness: 0, reason: 'too dark' }
  const brightness = sum / count, contrast = Math.max(square / count - brightness * brightness, 1)
  const source = keep(new cv.Mat()), gx = keep(new cv.Mat()), gy = keep(new cv.Mat())
  gray.convertTo(source, cv.CV_64F); cv.Sobel(source, gx, cv.CV_64F, 1, 0, 3); cv.Sobel(source, gy, cv.CV_64F, 0, 1, 3)
  let xEnergy = 0, yEnergy = 0, used = 0
  for (let i = 0; i < eroded.data.length; i++) if (eroded.data[i]) { xEnergy += gx.data64F[i] ** 2; yEnergy += gy.data64F[i] ** 2; used++ }
  const sharpness = Math.min(xEnergy / used, yEnergy / used) / contrast
  return brightness < options.darkThreshold ? { ok: false, sharpness, brightness, reason: 'too dark' } : sharpness < options.blurThreshold ? { ok: false, sharpness, brightness, reason: 'too blurred' } : { ok: true, sharpness, brightness, reason: null }
}
async function describe(jpeg, options) {
  const { data, info } = await sharp(Buffer.from(jpeg), { limitInputPixels: 4096 * 4096 }).greyscale().raw().toBuffer({ resolveWithObject: true })
  const gray = keep(cv.matFromArray(info.height, info.width, cv.CV_8UC1, data))
  const big = keep(new cv.Mat()), normalized = keep(new cv.Mat())
  cv.resize(gray, big, new cv.Size(info.width * 2, info.height * 2), 0, 0, cv.INTER_CUBIC)
  const clahe = keep(new cv.CLAHE(2.5, new cv.Size(8, 8))); clahe.apply(big, normalized)
  const mask = maskMat(info.width * 2, info.height * 2, options.mask)
  const orb = keep(new cv.ORB(options.nFeatures ?? 1500, 1.2, 8, 31, 0, 2, cv.ORB_HARRIS_SCORE, 31, 10))
  const keypoints = keep(new cv.KeyPointVector()), descriptors = keep(new cv.Mat())
  orb.detectAndCompute(normalized, mask, keypoints, descriptors)
  const points = new Float32Array(keypoints.size() * 2)
  for (let i = 0; i < keypoints.size(); i++) { const point = keypoints.get(i).pt; points[i * 2] = point.x / (info.width * 2); points[i * 2 + 1] = point.y / (info.height * 2) }
  return { width: info.width, height: info.height, quality: quality(gray, options), features: { keypoints: points, descriptors: new Uint8Array(descriptors.data), descriptorRows: descriptors.rows, width: info.width, height: info.height } }
}
function match(exemplar, frame, options) {
  if (!exemplar.descriptorRows || !frame.descriptorRows || exemplar.descriptorRows < 2 || frame.descriptorRows < 2) return { good: 0, inliers: 0, homography: null }
  const ex = keep(cv.matFromArray(exemplar.descriptorRows, 32, cv.CV_8UC1, exemplar.descriptors))
  const current = keep(cv.matFromArray(frame.descriptorRows, 32, cv.CV_8UC1, frame.descriptors))
  const matcher = keep(new cv.BFMatcher(cv.NORM_HAMMING, false)), pairs = keep(new cv.DMatchVectorVector())
  matcher.knnMatch(ex, current, pairs, 2)
  const good = []
  for (let i = 0; i < pairs.size(); i++) { const pair = pairs.get(i); if (pair.size() > 1) { const first = pair.get(0), second = pair.get(1); if (first.distance < options.ratioTest * second.distance) good.push(first) } }
  if (good.length < Math.max(options.minInliers, 4)) return { good: good.length, inliers: 0, homography: null }
  const source = [], destination = []
  for (const m of good) { source.push(exemplar.keypoints[m.queryIdx * 2] * frame.width, exemplar.keypoints[m.queryIdx * 2 + 1] * frame.height); destination.push(frame.keypoints[m.trainIdx * 2] * frame.width, frame.keypoints[m.trainIdx * 2 + 1] * frame.height) }
  const src = keep(cv.matFromArray(good.length, 1, cv.CV_32FC2, source)), dst = keep(cv.matFromArray(good.length, 1, cv.CV_32FC2, destination)), inliers = keep(new cv.Mat())
  const homography = keep(cv.findHomography(src, dst, cv.RANSAC, options.ransacPx, inliers))
  if (homography.empty()) return { good: good.length, inliers: 0, homography: null }
  return { good: good.length, inliers: inliers.data.reduce((n, value) => n + Number(!!value), 0), homography: [...homography.data64F] }
}
parentPort.on('message', async ({ id, method, payload }) => {
  try { const result = method === 'describe' ? await describe(payload.jpeg, payload.options) : match(payload.exemplar, payload.frame, payload.options); parentPort.postMessage({ id, result }) }
  catch (error) { const detail = typeof error === 'number' ? cv.exceptionFromPtr(error)?.msg : null; parentPort.postMessage({ id, error: detail ?? (error instanceof Error ? error.message : String(error)) }) }
  finally { release() }
})
parentPort.postMessage({ ready: true })
