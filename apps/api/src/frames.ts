import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { normalizeCameraId } from './camera-ids.js'

const FRAME_ID_RE = /^\d+-[0-9a-f]{8}$/
export const makeFrameId = (epoch: number, data: Buffer) => `${epoch}-${createHash('sha256').update(data).digest('hex').slice(0, 8)}`
const exists = async (p: string) => { try { return (await stat(p)).isFile() } catch { return false } }

export class FrameStore {
  readonly exemplarsDir: string
  readonly candidatesDir: string
  /** `protect` returns frame IDs of a camera that pruning must keep (e.g. frames of published results). */
  constructor(readonly dataDir: string, readonly retention: number, readonly framesDir = path.join(dataDir, 'frames'), private readonly protect?: (cameraId: string) => Set<string>) {
    this.exemplarsDir = path.join(dataDir, 'exemplars')
    this.candidatesDir = path.join(dataDir, 'candidates')
  }
  private cameraDir(cameraId: string) { return path.join(this.framesDir, normalizeCameraId(cameraId)) }
  async path(cameraId: string, frameId: string): Promise<string | null> {
    if (!FRAME_ID_RE.test(frameId)) return null
    const candidate = this.cameraDir(cameraId) + path.sep + `${frameId}.jpg`
    return await exists(candidate) ? candidate : null
  }
  async save(cameraId: string, frameId: string, data: Buffer, protectedFrames = new Set<string>()): Promise<string> {
    if (!FRAME_ID_RE.test(frameId)) throw new Error('invalid frame id')
    const directory = this.cameraDir(cameraId); await mkdir(directory, { recursive: true })
    const target = path.join(directory, `${frameId}.jpg`), temporary = path.join(directory, `${frameId}.${randomUUID()}.tmp`)
    await writeFile(temporary, data); await rename(temporary, target); await this.prune(cameraId, protectedFrames); return target
  }
  async listFrames(cameraId: string): Promise<string[]> {
    let files: string[]
    try { files = await readdir(this.cameraDir(cameraId)) } catch { return [] }
    return files.filter((f) => f.endsWith('.jpg') && FRAME_ID_RE.test(f.slice(0, -4))).map((f) => f.slice(0, -4)).sort((a, b) => Number(a.split('-')[0]) - Number(b.split('-')[0]) || a.localeCompare(b))
  }
  async prune(cameraId: string, protectedFrames = new Set<string>()): Promise<void> {
    if (this.protect) protectedFrames = new Set([...protectedFrames, ...this.protect(normalizeCameraId(cameraId))])
    const frames = await this.listFrames(cameraId); let excess = frames.length - this.retention
    for (const id of frames) { if (excess <= 0) break; if (protectedFrames.has(id)) continue; await unlink(path.join(this.cameraDir(cameraId), `${id}.jpg`)).catch(() => {}); excess-- }
  }
  async saveExemplar(viewId: number, data: Buffer): Promise<string> {
    const directory = path.join(this.exemplarsDir, String(viewId)); await mkdir(directory, { recursive: true })
    const target = path.join(directory, `${randomUUID().replaceAll('-', '')}.jpg`); await writeFile(target, data)
    return path.relative(this.dataDir, target)
  }
  exemplarPath(relative: string): string {
    const root = path.resolve(this.dataDir), target = path.resolve(root, relative)
    if (target !== root && !target.startsWith(root + path.sep)) throw new Error('invalid exemplar path')
    return target
  }
  async readExemplar(relative: string): Promise<Buffer> { return readFile(this.exemplarPath(relative)) }
  async saveCandidate(candidateId: number, data: Buffer): Promise<string> {
    await mkdir(this.candidatesDir, { recursive: true })
    const target = path.join(this.candidatesDir, `${candidateId}.jpg`), temporary = `${target}.${randomUUID()}.tmp`
    await writeFile(temporary, data); await rename(temporary, target)
    return path.relative(this.dataDir, target)
  }
  async deleteCandidateFile(relative: string): Promise<void> { await unlink(this.exemplarPath(relative)).catch(() => {}) }
  async deleteExemplarFiles(viewId: number): Promise<void> { await rm(path.join(this.exemplarsDir, String(viewId)), { recursive: true, force: true }) }
}
