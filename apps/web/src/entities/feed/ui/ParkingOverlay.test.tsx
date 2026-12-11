import { render, waitFor } from '@testing-library/react'
import type { OverlayZone } from '../model/types'
import { ParkingOverlay } from './ParkingOverlay'

const zones: OverlayZone[] = [
  {
    zoneId: 1,
    name: 'Right curb',
    spaces: 1,
    available: [
      {
        polygon: [
          [0.1, 0.8],
          [0.3, 0.8],
          [0.3, 0.9],
        ],
        spaces: 1,
      },
    ],
    occupied: [
      {
        polygon: [
          [0.4, 0.8],
          [0.6, 0.8],
          [0.6, 0.9],
        ],
      },
      {
        polygon: [
          [0.7, 0.8],
          [0.8, 0.8],
          [0.8, 0.9],
        ],
      },
    ],
  },
]

test('draws green available and red occupied curb stretches', () => {
  render(<ParkingOverlay frameKey="f1" zones={zones} />)
  const available = document.querySelectorAll('[data-kind="available"]')
  const occupied = document.querySelectorAll('[data-kind="occupied"]')
  expect(available).toHaveLength(1)
  expect(occupied).toHaveLength(2)
  expect(available[0].getAttribute('class')).toContain('stroke-free')
  expect(occupied[0].getAttribute('class')).toContain('stroke-busy')
})

test('shapes are static: no per-shape transform animation', () => {
  render(<ParkingOverlay frameKey="f1" zones={zones} />)
  for (const el of document.querySelectorAll('[data-kind]')) {
    expect((el as SVGElement).style.transform).toBe('')
  }
})

test('fades out without a result', async () => {
  const { rerender } = render(<ParkingOverlay frameKey="f1" zones={zones} />)
  rerender(<ParkingOverlay frameKey="f1" zones={undefined} />)
  await waitFor(() => expect(document.querySelector('[data-testid="overlay"]')).toBeNull())
})
