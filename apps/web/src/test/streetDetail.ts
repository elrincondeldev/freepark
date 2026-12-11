import type { StreetDetail, StreetSummary } from '@/entities/street'

export const detail = (
  summary: StreetSummary,
  patch: Partial<StreetDetail> = {},
): StreetDetail => ({
  street: summary,
  entries: [
    {
      cameraId: '47',
      cameraName: 'Gran Vía / Urzaiz',
      viewId: 3,
      viewName: 'Towards the port',
      frameId: 'f-123',
      frameUrl: '/api/cameras/47/frames/f-123.jpg',
      capturedAt: new Date(Date.now() - 2 * 60_000).toISOString(),
      freshness: 'fresh',
      freeSpaces: 1,
      zones: [
        {
          zoneId: 11,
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
          ],
        },
      ],
    },
  ],
  ...patch,
})
