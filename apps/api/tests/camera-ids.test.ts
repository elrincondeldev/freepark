import { describe, expect, it } from 'vitest'
import { InvalidCameraId, normalizeCameraId, parseCameraInput, vigoCameraUrl } from '../src/camera-ids.js'

describe('Vigo camera identifiers', () => {
  it.each([['4', '04'], ['04', '04'], ['47', '47'], ['123', '123'], [' 7 ', '07']])('normalizes %s', (raw, id) => {
    expect(normalizeCameraId(raw)).toBe(id)
  })
  it.each(['', '0x4', 'madrid-12', 'c_0123456789abcdef01234567', '1234', '-1'])('rejects %s', (raw) => {
    expect(() => normalizeCameraId(raw)).toThrow(InvalidCameraId)
  })
  it('accepts official HTTP(S) URLs and shorthand', () => {
    expect(parseCameraInput('https://camaras.vigo.org/webcam/cam.php?id=47')).toBe('47')
    expect(parseCameraInput('http://camaras.vigo.org/webcam/cam.php?id=4')).toBe('04')
    expect(parseCameraInput('camaras.vigo.org/webcam/cam.php?id=4')).toBe('04')
    expect(vigoCameraUrl('4')).toBe('https://camaras.vigo.org/webcam/cam.php?id=04')
  })
  it.each([
    'https://example.com/cam.php?id=4', 'https://camaras.vigo.org/webcam/cam.php',
    'https://camaras.vigo.org/webcam/cam.php?id=madrid', 'https://u:p@camaras.vigo.org/cam.php?id=4',
    'ftp://camaras.vigo.org/cam.php?id=4', 'https://camaras.vigo.org:444/cam.php?id=4',
  ])('rejects unsupported input %s', (raw) => {
    expect(() => parseCameraInput(raw)).toThrow(InvalidCameraId)
  })
})
