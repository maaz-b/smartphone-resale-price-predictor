import { useEffect, useId, useMemo, useRef, useState } from 'react'

// Searchable dropdown for long lists (chipset, OS). Only values from `options`
// can be chosen; `priority` items (e.g. common for the chosen brand) are shown first.
export default function SearchSelect({
  value,
  onChange,
  options,
  priority = [],
  priorityLabel,
  placeholder = 'Search',
  ariaLabel,
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const wrapRef = useRef(null)
  const listRef = useRef(null)
  const listId = useId()

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const match = (o) => !q || o.toLowerCase().includes(q)
    const top = priority.filter(match)
    const topSet = new Set(top)
    const rest = options.filter((o) => !topSet.has(o) && match(o))
    return [
      { label: priorityLabel, items: top },
      { label: q ? 'Other matches' : 'All', items: rest },
    ].filter((g) => g.items.length)
  }, [query, priority, options, priorityLabel])

  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups])

  useEffect(() => {
    if (!open) return
    const onDoc = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDoc)
    return () => document.removeEventListener('pointerdown', onDoc)
  }, [open])

  useEffect(() => {
    if (!open) return
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  const openList = () => {
    setQuery('')
    setActive(Math.max(flat.indexOf(value), 0))
    setOpen(true)
  }

  const pick = (item) => {
    onChange(item)
    setOpen(false)
    setQuery('')
  }

  const onKeyDown = (e) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      e.preventDefault()
      openList()
      return
    }
    if (!open) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => Math.min(i + 1, flat.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (flat[active]) pick(flat[active])
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      setOpen(false)
    }
  }

  let index = -1

  return (
    <div className={`combo ${open ? 'open' : ''}`} ref={wrapRef}>
      <input
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && flat[active] ? `${listId}-${active}` : undefined}
        value={open ? query : value}
        placeholder={open ? value || placeholder : placeholder}
        onFocus={openList}
        onClick={() => !open && openList()}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
          if (!open) setOpen(true)
        }}
        onKeyDown={onKeyDown}
        autoComplete="off"
        spellCheck={false}
      />
      <span className="combo-caret" aria-hidden="true" />

      {open && (
        <div className="combo-list" id={listId} role="listbox" ref={listRef}>
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label}>
              <div className="combo-group">{g.label}</div>
              {g.items.map((item) => {
                index += 1
                const i = index
                return (
                  <div
                    key={item}
                    id={`${listId}-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={item === value}
                    className={`combo-option ${i === active ? 'active' : ''} ${item === value ? 'selected' : ''}`}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => pick(item)}
                    onPointerEnter={() => setActive(i)}
                  >
                    {item}
                    {item === value && <span className="combo-check" aria-hidden="true">✓</span>}
                  </div>
                )
              })}
            </div>
          ))}
          {!flat.length && <div className="combo-empty">No match for “{query.trim()}”.</div>}
        </div>
      )}
    </div>
  )
}
