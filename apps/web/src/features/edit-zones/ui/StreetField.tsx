import { useEffect, useId, useState } from 'react'
import { zoneApi, type StreetSuggestion } from '@/entities/zone'

const DEBOUNCE_MS = 200

/** Street name input that offers existing street names for reuse. */
export function StreetField({
  value,
  maxLength,
  onChange,
}: {
  value: string
  maxLength: number
  onChange: (street: string) => void
}) {
  const listId = useId()
  const inputId = useId()
  const [suggestions, setSuggestions] = useState<StreetSuggestion[]>([])

  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      zoneApi
        .suggestStreets(value.trim())
        .then((streets) => !cancelled && setSuggestions(streets))
        .catch(() => !cancelled && setSuggestions([]))
    }, DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [value])

  return (
    <div className="flex flex-col gap-1 text-sm">
      <label htmlFor={inputId} className="text-xs text-muted">
        Street
      </label>
      <input
        id={inputId}
        value={value}
        list={listId}
        maxLength={maxLength}
        required
        placeholder="e.g. Gran Vía"
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        className="rounded-lg border border-line bg-surface px-3 py-1.5"
      />
      <datalist id={listId} data-testid="street-suggestions">
        {suggestions.map((s) => (
          <option key={s.id} value={s.name} />
        ))}
      </datalist>
      <span className="text-[11px] text-muted">
        Curbs with the same street name are added up on the public street list.
      </span>
    </div>
  )
}
