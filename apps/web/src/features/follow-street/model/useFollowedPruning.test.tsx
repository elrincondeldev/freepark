import { act, render } from '@testing-library/react'
import { useFollowedStore, useStreetStore } from '@/entities/street'
import { street } from '@/test/streets'
import { useFollowedPruning } from './useFollowedPruning'

function Pruner() {
  useFollowedPruning()
  return null
}

test('followed streets missing from the street list are removed once it loads', () => {
  useStreetStore.setState({ streets: null })
  useFollowedStore.setState({ ids: ['gran-via', 'gone'] })
  render(<Pruner />)
  expect(useFollowedStore.getState().ids).toEqual(['gran-via', 'gone']) // nothing loaded yet
  act(() =>
    useStreetStore
      .getState()
      .apply({ type: 'streets', streets: [street('gran-via', 'Gran Vía')], generatedAt: 'now' }),
  )
  expect(useFollowedStore.getState().ids).toEqual(['gran-via'])
})
