import { act, render, screen } from '@testing-library/react'
import { useStreetStore } from '@/entities/street'
import { street } from '@/test/streets'
import { HomePage } from './HomePage'

test('shows a reconnecting indicator and then the current snapshot', () => {
  useStreetStore.setState({ streets: null, connection: 'open' })
  render(<HomePage />)
  act(() =>
    useStreetStore
      .getState()
      .apply({ type: 'streets', streets: [street('colon', 'Colón')], generatedAt: 't1' }),
  )
  act(() => useStreetStore.getState().setConnection('reconnecting'))
  expect(screen.getByText('Reconnecting…')).toBeInTheDocument()
  act(() => {
    useStreetStore.getState().setConnection('open')
    useStreetStore.getState().apply({
      type: 'streets',
      streets: [street('urzaiz', 'Urzaiz', { status: 'free', freeSpaces: 1 })],
      generatedAt: 't2',
    })
  })
  expect(screen.queryByText('Colón')).not.toBeInTheDocument()
  expect(screen.getByText('Urzaiz')).toBeInTheDocument()
})
