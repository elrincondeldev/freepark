import { render, screen } from '@testing-library/react'
import { resetGitHubStars } from '../api/github'
import { LandingPage } from './LandingPage'

beforeEach(() => {
  sessionStorage.clear()
  resetGitHubStars()
})

test('leads to the street list and to the GitHub repository with its star count', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ stargazers_count: 1234 }), { status: 200 })),
  )
  render(<LandingPage />)
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    'Find a free spot before you get there.',
  )
  const ctas = screen.getAllByRole('link', { name: /free streets/i })
  expect(ctas.length).toBeGreaterThanOrEqual(2)
  for (const link of ctas) expect(link).toHaveAttribute('href', '/app')
  const stars = await screen.findAllByRole('link', { name: /Star on GitHub \(1234 stars\)/ })
  expect(stars[0]).toHaveAttribute('href', 'https://github.com/elrincondeldev/freepark')
  expect(screen.getAllByText('1.2k').length).toBeGreaterThan(0)
})

test('the star button still works when GitHub cannot be reached', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
  render(<LandingPage />)
  const links = screen.getAllByRole('link', { name: 'Star on GitHub' })
  expect(links[0]).toHaveAttribute('href', 'https://github.com/elrincondeldev/freepark')
})

test('no copy asks visitors for a personal AI key', () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
  const { container } = render(<LandingPage />)
  const text = container.textContent ?? ''
  expect(text).not.toMatch(/replicate/i)
  expect(text).not.toMatch(/your (own )?(ai )?(key|token)/i)
  expect(text).not.toMatch(/runs in your browser/i)
})
