import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, navigate, resolveRoute, useRoute } from './router'

test('resolves every public and admin route', () => {
  expect(resolveRoute('/')).toEqual({ name: 'landing' })
  expect(resolveRoute('/app')).toEqual({ name: 'home' })
  expect(resolveRoute('/app/')).toEqual({ name: 'home' })
  expect(resolveRoute('/app/streets/gran-via')).toEqual({ name: 'street', id: 'gran-via' })
  expect(resolveRoute('/app/streets/r%C3%BAa-urzaiz')).toEqual({ name: 'street', id: 'rúa-urzaiz' })
  expect(resolveRoute('/app/whatever')).toEqual({ name: 'home' })
  expect(resolveRoute('/admin')).toEqual({ name: 'admin' })
  expect(resolveRoute('/admin/cameras/47')).toEqual({ name: 'adminCamera', id: '47' })
  expect(resolveRoute('/elsewhere')).toEqual({ name: 'landing' })
})

function Current() {
  const route = useRoute()
  return (
    <>
      <p data-testid="route">{JSON.stringify(route)}</p>
      <Link to="/app/streets/colon">Colón</Link>
    </>
  )
}

test('links and navigate() update the route without reloading; back restores it', async () => {
  window.history.replaceState({}, '', '/app')
  render(<Current />)
  expect(screen.getByTestId('route')).toHaveTextContent('"home"')

  await userEvent.click(screen.getByRole('link', { name: 'Colón' }))
  expect(window.location.pathname).toBe('/app/streets/colon')
  expect(screen.getByTestId('route')).toHaveTextContent('"street"')

  act(() => navigate('/admin'))
  expect(screen.getByTestId('route')).toHaveTextContent('"admin"')

  act(() => {
    window.history.replaceState({}, '', '/app')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  expect(screen.getByTestId('route')).toHaveTextContent('"home"')
})

test('a link keeps its real href for sharing and modified clicks', () => {
  window.history.replaceState({}, '', '/app')
  render(<Current />)
  expect(screen.getByRole('link', { name: 'Colón' })).toHaveAttribute('href', '/app/streets/colon')
})
