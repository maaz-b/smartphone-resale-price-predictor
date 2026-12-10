import { useEffect, useRef, useState } from 'react'
import { checkHealth, predictPrice } from '../api'
// Dropdown values come straight from the backend repo (models/feature_options.json,
// written by unique_feature_extractor.py), so they stay in sync with the data.
import featureOptions from '../../../models/feature_options.json'
import brandHints from '../brandHints.json'
import Backdrop from './Backdrop'
import Logo from './Logo'
import SearchSelect from './SearchSelect'

const opt = (key) => featureOptions[key].values
const asText = (key) => opt(key).map(String)

const MAKES = opt('make')
const CONDITIONS = opt('condition')
const CITIES = opt('city')
const CHIPSETS = opt('chipset')
const OS_LIST = opt('os_family')
const STORAGE = asText('storage_gb')
const RAM = opt('ram_capacity')
const YEARS = asText('release_year')
const CAMERAS = asText('main_camera_mp')
const SCREENS = asText('display_size_inches')

const pickDefault = (list, preferred) => (list.includes(preferred) ? preferred : list[0])

const INITIAL = {
  make: pickDefault(MAKES, 'samsung'),
  chipset: pickDefault(CHIPSETS, brandHints.chipsetsByMake.samsung?.[0]),
  os_family: pickDefault(OS_LIST, brandHints.osByMake.samsung),
  release_year: pickDefault(YEARS, '2024'),
  condition: pickDefault(CONDITIONS, 'used'),
  storage_gb: pickDefault(STORAGE, '128'),
  ram_capacity: pickDefault(RAM, '8GB'),
  main_camera_mp: pickDefault(CAMERAS, '50'),
  battery_mah: '5000',
  display_size_inches: pickDefault(SCREENS, '6.5'),
  display_width_px: '1080',
  display_height_px: '2340',
  city: 'Karachi',
  pta_approved: true,
  is_jv: false,
  hardware_repaired: false,
}

const NUMBER_FIELDS = [
  'release_year', 'storage_gb', 'main_camera_mp',
  'battery_mah', 'display_size_inches', 'display_width_px', 'display_height_px',
]

// The dropdowns show raw listing values; the model was trained on cleaned ones
// (src/preprocessing/cleaner.py). These two functions apply the same cleaning.

// "8GB" → 8, "8/12GB" → 8 (cleaner drops the "/12" part), "12-18GB" → 12.
const ramToNumber = (ram) => Number(ram.replace(/GB/i, '').split(/[/-]/)[0])

// The model only knows "ios" and "android": anything containing "ios" is iOS.
const osToFamily = (os) => (os.toLowerCase().includes('ios') ? 'ios' : 'android')

const storageLabel = (s) => (Number(s) >= 1024 ? '1 TB' : `${s} GB`)
const ramLabel = (r) => r.replace(/GB$/i, ' GB')

// Short minimum so the "estimating" state never flashes for a split second.
const MIN_WAIT_MS = 900

const prettify = (s) =>
  s.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

const pkr = (n) => Math.round(n).toLocaleString('en-PK')

function buildPayload(form) {
  const payload = { ...form }
  for (const key of NUMBER_FIELDS) payload[key] = Number(form[key])
  payload.ram_capacity = ramToNumber(form.ram_capacity)
  payload.os_family = osToFamily(form.os_family)
  // Not a form field: derived from battery and screen size.
  payload.mah_per_inches =
    Math.round((payload.battery_mah / payload.display_size_inches) * 10) / 10
  payload.pta_approved = form.pta_approved ? 1 : 0
  payload.is_jv = form.is_jv ? 1 : 0
  payload.hardware_repaired = form.hardware_repaired ? 1 : 0
  return payload
}

function Field({ label, hint, asDiv, children }) {
  const Tag = asDiv ? 'div' : 'label'
  return (
    <Tag className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </Tag>
  )
}

function Switch({ label, hint, checked, onChange }) {
  return (
    <label className={`switch ${checked ? 'on' : ''}`}>
      <input type="checkbox" role="switch" checked={checked} onChange={onChange} />
      <span className="switch-track" aria-hidden="true"><span className="switch-thumb" /></span>
      <span className="switch-text">
        <span className="switch-label">{label}</span>
        <span className="switch-hint">{hint}</span>
      </span>
    </label>
  )
}

const CopyIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" />
  </svg>
)

const EditIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
  </svg>
)

const ThumbUp = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7 10v11H3V10z" /><path d="M7 10l4-8a3 3 0 0 1 3 3v4h5.5a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.1 21H7" />
  </svg>
)

const ThumbDown = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M17 14V3h4v11z" /><path d="M17 14l-4 8a3 3 0 0 1-3-3v-4H4.5a2 2 0 0 1-2-2.3l1.4-8A2 2 0 0 1 5.9 3H17" />
  </svg>
)

function PanelHead({ status }) {
  const state = {
    idle: null,
    loading: { text: 'Estimating', cls: 'is-loading' },
    done: { text: 'Ready', cls: 'is-ready' },
    error: { text: 'Failed', cls: 'is-error' },
  }[status]
  return (
    <div className="panel-head">
      <h2>Price estimate</h2>
      {state ? (
        <span className={`panel-state ${state.cls}`}>
          <span className="panel-dot" aria-hidden="true" />
          {state.text}
        </span>
      ) : (
        <span className="panel-dot idle" aria-hidden="true" />
      )}
    </div>
  )
}

function Waiting() {
  return (
    <div className="waiting">
      <div className="orb" aria-hidden="true"><span /></div>
      <h3>Awaiting input</h3>
      <p>
        Fill in your device details and press <strong>Run prediction</strong>.
      </p>
    </div>
  )
}

function Estimating({ slow }) {
  return (
    <div className="waiting">
      <div className="orb spinning" aria-hidden="true"><span /></div>
      <h3>Estimating price…</h3>
      <p>Comparing your phone with recent listings.</p>
      {slow && (
        <p className="slow-note">
          The prediction server is waking up. The first request can take up to a minute.
        </p>
      )}
    </div>
  )
}

function Failed({ message, onRetry }) {
  return (
    <div className="failed">
      <h3>Couldn't get a price</h3>
      <p className="failed-msg">{message}</p>
      <button type="button" className="btn2" onClick={onRetry}>Try again</button>
    </div>
  )
}

function Result({ result, onEdit }) {
  const [copied, setCopied] = useState('')
  const [feedback, setFeedback] = useState(null) // 'up' | 'down' | null
  const { min, max } = result.bargaining_range
  const pos = max > min ? ((result.asking_price - min) / (max - min)) * 100 : 50

  async function copyPrice() {
    try {
      await navigator.clipboard.writeText(`Rs ${pkr(result.asking_price)}`)
      setCopied('Copied')
    } catch {
      setCopied('Copy failed')
    }
    setTimeout(() => setCopied(''), 2000)
  }

  return (
    <div className="result-body">
      <div className="ask">
        <span className="ask-label">Suggested asking price</span>
        <div className="ask-price">
          <span className="ask-rs">Rs</span>
          <span className="ask-value">{pkr(result.asking_price)}</span>
        </div>
      </div>

      <div className="bargain">
        <div className="bargain-head">
          <span>Room to bargain</span>
          <span className="bargain-pct">±7%</span>
        </div>
        <div className="bargain-bar" aria-hidden="true">
          <div className="bargain-track" />
          <div className="bargain-marker" style={{ left: `${pos}%` }} />
        </div>
        <div className="bargain-ends">
          <div>
            <span>Lowest to accept</span>
            <strong>Rs {pkr(min)}</strong>
          </div>
          <div className="right">
            <span>Highest to ask</span>
            <strong>Rs {pkr(max)}</strong>
          </div>
        </div>
      </div>

      <div className="result-actions">
        <button type="button" className="btn2" onClick={copyPrice}>
          <CopyIcon />
          {copied || 'Copy price'}
        </button>
        <button type="button" className="btn2" onClick={onEdit}>
          <EditIcon />
          Edit details
        </button>
      </div>

      <div className="helpful">
        <span>{feedback ? 'Thanks for the feedback.' : 'Was this price helpful?'}</span>
        <div className="helpful-btns">
          <button type="button" className="thumb" aria-label="Yes, helpful"
            aria-pressed={feedback === 'up'} onClick={() => setFeedback('up')}>
            <ThumbUp />
          </button>
          <button type="button" className="thumb" aria-label="No, not helpful"
            aria-pressed={feedback === 'down'} onClick={() => setFeedback('down')}>
            <ThumbDown />
          </button>
        </div>
      </div>
    </div>
  )
}

export default function Predictor({ onBack }) {
  const [form, setForm] = useState(INITIAL)
  const [status, setStatus] = useState('idle') // idle | loading | done | error
  const [result, setResult] = useState(null)
  const [resultId, setResultId] = useState(0)
  const [error, setError] = useState('')
  const [slow, setSlow] = useState(false)
  const formRef = useRef(null)
  const brandRef = useRef(null)
  const panelRef = useRef(null)

  // Wake the (free-tier) backend early so the first prediction is faster.
  useEffect(() => {
    checkHealth().catch(() => {})
  }, [])

  useEffect(() => {
    if (status !== 'loading') return
    const t = setTimeout(() => setSlow(true), 6000)
    return () => clearTimeout(t)
  }, [status])

  const set = (key) => (e) =>
    setForm((f) => ({
      ...f,
      [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value,
    }))

  // Changing brand also suggests its usual OS and most common chipset.
  const setMake = (e) => {
    const make = e.target.value
    setForm((f) => {
      const brandChips = brandHints.chipsetsByMake[make] ?? []
      return {
        ...f,
        make,
        os_family: brandHints.osByMake[make] ?? f.os_family,
        chipset: brandChips.includes(f.chipset) ? f.chipset : brandChips[0] ?? f.chipset,
      }
    })
  }

  async function handleSubmit(e) {
    e?.preventDefault()
    setStatus('loading')
    setSlow(false)
    setError('')
    // When the layout is stacked, bring the panel into view.
    if (window.matchMedia('(max-width: 940px)').matches) {
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    const minWait = new Promise((r) => setTimeout(r, MIN_WAIT_MS))
    try {
      const [data] = await Promise.all([predictPrice(buildPayload(form)), minWait])
      setResult(data)
      setResultId((n) => n + 1)
      setStatus('done')
    } catch (err) {
      await minWait
      setError(err.message)
      setStatus('error')
    }
  }

  function editDetails() {
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    brandRef.current?.focus({ preventScroll: true })
  }

  const loading = status === 'loading'

  return (
    <div className="screen predictor">
      <Backdrop variant="form" />

      <div className="container predictor-inner">
        <header className="header">
          <Logo onClick={onBack} />
        </header>

        <div className="page-head">
          <h1 className="page-title">Price your phone</h1>
          <p className="page-lead">
            A few details about your phone, and we'll estimate a fair asking price and how far you
            can bargain.
          </p>
        </div>

        <div className="workspace">
          <form className="card form-card" ref={formRef} onSubmit={handleSubmit}>
            <fieldset disabled={loading}>
              <section className="form-section">
                <h2>Device</h2>
                <div className="grid">
                  <Field label="Brand">
                    <select ref={brandRef} value={form.make} onChange={setMake} required>
                      {MAKES.map((m) => (
                        <option key={m} value={m}>{prettify(m)}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Operating system" hint="Type to search" asDiv>
                    <SearchSelect
                      ariaLabel="Operating system"
                      value={form.os_family}
                      onChange={(os_family) => setForm((f) => ({ ...f, os_family }))}
                      options={OS_LIST}
                      priority={OS_LIST.filter((o) => o === brandHints.osByMake[form.make])}
                      priorityLabel={`Common for ${prettify(form.make)}`}
                      placeholder="Search OS versions"
                    />
                  </Field>
                  <Field label="Chipset" hint="Type to search" asDiv>
                    <SearchSelect
                      ariaLabel="Chipset"
                      value={form.chipset}
                      onChange={(chipset) => setForm((f) => ({ ...f, chipset }))}
                      options={CHIPSETS}
                      priority={brandHints.chipsetsByMake[form.make] ?? []}
                      priorityLabel={`Common for ${prettify(form.make)}`}
                      placeholder="Search chipsets"
                    />
                  </Field>
                  <Field label="Release year">
                    <select value={form.release_year} onChange={set('release_year')} required>
                      {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </Field>
                  <Field label="Condition">
                    <select value={form.condition} onChange={set('condition')} required>
                      {CONDITIONS.map((c) => (
                        <option key={c} value={c}>{prettify(c)}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="City">
                    <select value={form.city} onChange={set('city')} required>
                      {CITIES.map((c) => <option key={c}>{c}</option>)}
                    </select>
                  </Field>
                </div>
              </section>

              <div className="divider" />

              <section className="form-section">
                <h2>Specifications</h2>
                <div className="grid">
                  <Field label="Storage">
                    <select value={form.storage_gb} onChange={set('storage_gb')} required>
                      {STORAGE.map((s) => <option key={s} value={s}>{storageLabel(s)}</option>)}
                    </select>
                  </Field>
                  <Field label="RAM">
                    <select value={form.ram_capacity} onChange={set('ram_capacity')} required>
                      {RAM.map((r) => <option key={r} value={r}>{ramLabel(r)}</option>)}
                    </select>
                  </Field>
                  <Field label="Main camera (MP)">
                    <select value={form.main_camera_mp} onChange={set('main_camera_mp')} required>
                      {CAMERAS.map((c) => <option key={c} value={c}>{c} MP</option>)}
                    </select>
                  </Field>
                  <Field label="Battery (mAh)">
                    <input type="number" min="500" max="15000" step="1"
                      value={form.battery_mah} onChange={set('battery_mah')} required />
                  </Field>
                  <Field label="Screen size (inches)">
                    <select value={form.display_size_inches} onChange={set('display_size_inches')} required>
                      {SCREENS.map((d) => <option key={d} value={d}>{d}″</option>)}
                    </select>
                  </Field>
                  <Field label="Resolution (px)" hint="Width × height" asDiv>
                    <div className="pair">
                      <input type="number" min="100" step="1" aria-label="Width in pixels"
                        value={form.display_width_px} onChange={set('display_width_px')} required />
                      <span aria-hidden="true">×</span>
                      <input type="number" min="100" step="1" aria-label="Height in pixels"
                        value={form.display_height_px} onChange={set('display_height_px')} required />
                    </div>
                  </Field>
                </div>
              </section>

              <div className="divider" />

              <section className="form-section">
                <h2>Status</h2>
                <div className="switches">
                  <Switch label="PTA approved" hint="Registered with PTA"
                    checked={form.pta_approved} onChange={set('pta_approved')} />
                  <Switch label="JV / non-active" hint="Japanese-variant or locked"
                    checked={form.is_jv} onChange={set('is_jv')} />
                  <Switch label="Hardware repaired" hint="Any part replaced"
                    checked={form.hardware_repaired} onChange={set('hardware_repaired')} />
                </div>
              </section>
            </fieldset>

            <button type="submit" className="cta" disabled={loading}>
              {loading ? 'Estimating…' : 'Run prediction'}
            </button>
          </form>

          <aside
            ref={panelRef}
            className={`card panel ${status === 'done' ? 'has-result' : ''}`}
            aria-live="polite"
          >
            <PanelHead status={status} />

            {status === 'idle' && <Waiting />}
            {loading && <Estimating slow={slow} />}
            {status === 'error' && <Failed message={error} onRetry={handleSubmit} />}
            {status === 'done' && result && (
              <Result key={resultId} result={result} onEdit={editDetails} />
            )}

            {status === 'done' && (
              <p className="panel-foot">Built on real OLX listings and retrained every week.</p>
            )}
          </aside>
        </div>
      </div>
    </div>
  )
}
