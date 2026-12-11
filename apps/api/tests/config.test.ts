import { describe, expect, it } from 'vitest'
import { DEFAULT_REPLICATE_MODEL, loadSettings, VIGO_CAMERA_ORIGIN } from '../src/config.js'

describe('settings', () => {
  it('loads production defaults and fixed Vigo source', () => {
    const s = loadSettings({})
    expect(s.apiPort).toBe(4000)
    expect(s.replicateModel).toBe(DEFAULT_REPLICATE_MODEL)
    expect(s.viewMask).toEqual([0, 0, 1, 0.09])
    expect(VIGO_CAMERA_ORIGIN).toBe('https://camaras.vigo.org')
    expect('sourceUrlTemplate' in s).toBe(false)
  })
  it('parses lists, numeric values, masks and blank defaults', () => {
    const s = loadSettings({ CORS_ORIGIN: 'https://a.test, https://b.test', VIEW_MASK: '0,0.1,1,0.2', API_PORT: '5000', REPLICATE_MODEL: '' })
    expect(s.corsOrigin).toEqual(['https://a.test', 'https://b.test'])
    expect(s.viewMask).toEqual([0, 0.1, 1, 0.2])
    expect(s.apiPort).toBe(5000)
    expect(s.replicateModel).toBe(DEFAULT_REPLICATE_MODEL)
  })
  it.each(['nan', '-1', '1.5'])('rejects invalid integer API_PORT %s', (value) => {
    expect(() => loadSettings({ API_PORT: value })).toThrow()
  })
  it('validates detector, output and masks', () => {
    expect(() => loadSettings({ DETECTOR: 'other' })).toThrow()
    expect(() => loadSettings({ REPLICATE_OUTPUT_FORMAT: 'other' })).toThrow()
    expect(() => loadSettings({ VIEW_MASK: '1,2' })).toThrow()
    expect(loadSettings({ DETECTOR: 'fake' }).detector).toBe('fake')
  })
  it('loads city-wide defaults and validates the admin token and freshness', () => {
    const s = loadSettings({})
    expect(s).toMatchObject({ activePollSeconds: 10, idlePollSeconds: 120, sourceMaxRequestsPerSecond: 2, maxPredictionsPerHour: 300, resultFreshSeconds: 240, resultExpireSeconds: 900, candidateMaxPerCamera: 6, workerHeartbeatMaxAgeSeconds: 30 })
    expect(s.adminToken).toBeUndefined(); expect(s.replicateApiToken).toBeUndefined()
    expect(loadSettings({ POLL_INTERVAL_SECONDS: '7' }).activePollSeconds).toBe(7)
    expect(() => loadSettings({ ADMIN_TOKEN: 'short' })).toThrow('ADMIN_TOKEN')
    expect(loadSettings({ ADMIN_TOKEN: 'x'.repeat(32), REPLICATE_API_TOKEN: ' r8_abc ' })).toMatchObject({ adminToken: 'x'.repeat(32), replicateApiToken: 'r8_abc' })
    expect(() => loadSettings({ RESULT_FRESH_SECONDS: '600', RESULT_EXPIRE_SECONDS: '300' })).toThrow('RESULT_EXPIRE_SECONDS')
    expect(() => loadSettings({ MAX_PREDICTIONS_PER_HOUR: '1.5' })).toThrow()
  })
})
