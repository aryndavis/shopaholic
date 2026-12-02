// The screens: signing in, the wishlist, one item, adding an item, and "Me" (Shortcut setup, sign out).
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { api, ApiError, money, saleOff, type Item } from './api'
import Portal, { Want } from './Portal'
import Scene from './Scene'
import { go, Link } from './router'

const Logo = ({ as: Tag = 'h1' }: { as?: 'h1' | 'p' }) => <Tag className="logo">Shopaholic</Tag>

function Shell({ children, scene, dock = true, wide = false }: { children: ReactNode; scene: ReactNode; dock?: boolean; wide?: boolean }) {
  return (
    <div className="app">
      {scene}
      <main className={`screen${wide ? ' wide' : ''}`}>{children}</main>
      {dock && <Dock />}
    </div>
  )
}

function Dock() {
  const path = location.pathname
  const at = (p: string) => (path === p ? 'page' : undefined)
  return (
    <nav className="dock" aria-label="Main">
      <Link to="/" aria-current={at('/')} className="dock-link"><b />List</Link>
      <Link to="/?show=gift" aria-current={location.search.includes('gift') ? 'page' : undefined} className="dock-link"><b />Gifts</Link>
      <Link to="/add" className="add" aria-label="Add an item">+</Link>
      <Link to="/?show=sale" aria-current={location.search.includes('sale') ? 'page' : undefined} className="dock-link"><b />Sales</Link>
      <Link to="/me" aria-current={at('/me')} className="dock-link"><b />Me</Link>
    </nav>
  )
}

// ---------- signing in ----------

export function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (step === 'email') {
        await api.requestCode(email)
        setStep('code')
      } else {
        await api.verify(email, code)
        onSignedIn()
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell dock={false} scene={<Scene seed={3} lava={[0.05, 0.12, 0.95, 0.95]} blobs={7} sun="none" />}>
      <div className="login-hero">
        <Logo />
        <Profile />
      </div>
      <form className="panel login" onSubmit={submit}>
        {step === 'email' ? (
          <label className="field">
            <span className="mono">Email</span>
            <input type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </label>
        ) : (
          <>
            <p className="hint">If {email} is on the invite list, a 6-digit code is on its way. It works for 10 minutes.</p>
            <label className="field">
              <span className="mono">6-digit code</span>
              <input className="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            </label>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn gold" disabled={busy}>{step === 'email' ? 'Email me a code' : 'Log in'}</button>
        {step === 'code' ? (
          <button type="button" className="text-btn" onClick={() => { setStep('email'); setCode('') }}>Use a different email or get a new code</button>
        ) : (
          <p className="mono center">Invite-only</p>
        )}
      </form>
    </Shell>
  )
}

/** The line-art profile in a planet with an orbit ring (login only). */
function Profile() {
  return (
    <svg className="profile" width="220" height="220" viewBox="0 0 250 250" fill="none" aria-hidden="true">
      <ellipse cx="128" cy="96" rx="104" ry="30" stroke="#ffd166" strokeWidth="2" transform="rotate(-14 128 96)" opacity=".85" />
      <circle cx="142" cy="92" r="62" fill="#2a0f45" stroke="#ffd166" strokeWidth="2.5" />
      <g stroke="#ff8fcf" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" opacity=".9" transform="translate(-14 4)">
        <path d="M118 70 C104 72 96 86 98 100 L90 116 L99 119 L97 126 L102 130 L99 138 C102 148 112 150 124 147 L128 168 C128 182 120 196 108 206" />
      </g>
      <g stroke="#fff6e6" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M118 70 C104 72 96 86 98 100 L90 116 L99 119 L97 126 L102 130 L99 138 C102 148 112 150 124 147 L128 168 C128 182 120 196 108 206" />
        <path d="M128 168 C150 172 168 186 176 206" />
        <path d="M112 100 C116 98 120 98 124 100" />
      </g>
      <circle cx="186" cy="56" r="5" fill="#8be0c4" />
      <path d="M66 214 L74 196 L80 214 L86 200 L92 214" stroke="#8be0c4" strokeWidth="2" />
      <path d="M160 214 L166 200 L172 214 L178 194 L184 214" stroke="#8be0c4" strokeWidth="2" />
    </svg>
  )
}

// ---------- the wishlist ----------

type Filter = 'all' | 'mine' | 'gift' | 'sale'

export function Wishlist() {
  const [items, setItems] = useState<Item[] | null>(null)
  const [error, setError] = useState('')
  const show = new URLSearchParams(location.search).get('show')
  const [filter, setFilter] = useState<Filter>(show === 'gift' || show === 'sale' || show === 'mine' ? show : 'all')

  useEffect(() => {
    api.items().then(setItems, (e) => setError(e.message))
  }, [])
  useEffect(() => {
    setFilter(show === 'gift' || show === 'sale' || show === 'mine' ? show : 'all')
  }, [show])

  const shown = (items ?? []).filter((item) =>
    filter === 'all' ? true : filter === 'sale' ? saleOff(item) !== null : item.kind === filter,
  )
  const onSale = (items ?? []).filter((item) => saleOff(item) !== null).length

  return (
    <Shell wide scene={<Scene seed={7} />}>
      <header className="list-head">
        <Logo />
        {items && (
          <p className="mono">
            <span className="led" /> {items.length} {items.length === 1 ? 'item' : 'items'}{onSale ? ` · ${onSale} on sale` : ''}
          </p>
        )}
      </header>
      <div className="tabs" role="tablist" aria-label="Show">
        {(['all', 'mine', 'gift', 'sale'] as const).map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} className="tab" onClick={() => go(f === 'all' ? '/' : `/?show=${f}`)}>
            {{ all: 'All', mine: 'For me', gift: 'Gifts', sale: 'On sale' }[f]}
          </button>
        ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {items === null && !error && <p className="mono center loading">Loading…</p>}
      {items && shown.length === 0 && (
        <div className="panel empty">
          {items.length === 0 ? (
            <>
              <p>Nothing saved yet. Tap <b>+</b> to add a link, or set up the Safari Shortcut in <Link to="/me">Me</Link> to save from any store.</p>
            </>
          ) : (
            <p>Nothing here yet.</p>
          )}
        </div>
      )}
      <ul className="grid">
        {shown.map((item) => {
          const off = saleOff(item)
          return (
            <li key={item.id} className={item.status === 'bought' ? 'bought' : undefined}>
              <Link to={`/item/${item.id}`} className="card-link" aria-label={`${item.title}${item.priceCents !== null ? `, ${money(item.priceCents, item.currency)}` : ''}${off ? `, ${off}% off` : ''}`}>
                <Portal item={item} badge={off !== null ? <span className="chip sale">−{off}%</span> : undefined}>
                  <h2 className="name">{item.title}</h2>
                  <div className="bits">
                    <span className="price">{item.status === 'bought' ? 'Bought' : money(item.priceCents, item.currency)}</span>
                    <Want rating={item.rating} label={false} />
                  </div>
                </Portal>
              </Link>
            </li>
          )
        })}
      </ul>
    </Shell>
  )
}

// ---------- one item ----------

export function ItemPage({ id }: { id: string }) {
  const [item, setItem] = useState<Item | null>(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState('')

  useEffect(() => {
    api.item(id).then((i) => { setItem(i); setNote(i.note ?? '') }, (e) => setError(e.message))
  }, [id])

  async function change(changes: Record<string, unknown>, label = 'Saved') {
    setError('')
    try {
      const updated = await api.update(id, changes)
      setItem((old) => ({ ...updated, history: old?.history }))
      setSaving(label)
      setTimeout(() => setSaving(''), 1500)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save that')
    }
  }

  async function remove() {
    if (!item || !confirm(`Remove ${item.title} from your list?`)) return
    await api.remove(id)
    go('/')
  }

  if (error && !item) return <Shell scene={<Scene seed={11} sun="bottom" />}><Link to="/" className="mono back">← Wishlist</Link><p className="error" role="alert">{error}</p></Shell>
  if (!item) return <Shell scene={<Scene seed={11} sun="bottom" />}><p className="mono center loading">Loading…</p></Shell>

  const off = saleOff({ ...item, highCents: Math.max(0, ...(item.history ?? []).map((h) => h.priceCents)) || null })
  return (
    <Shell wide scene={<Scene seed={11} lava={[0.05, 0.15, 0.95, 0.95]} sun="bottom" />}>
      <div className="item-layout">
      <div className="item-art">
      <Link to="/" className="mono back">← Wishlist</Link>
      <Portal item={item} big badge={off !== null ? <span className="chip sale">−{off}%</span> : undefined}>
        <h1 className="name big">{item.title}</h1>
        <p className="mono center">{item.store}</p>
      </Portal>
      </div>
      <div className="item-info">

      <dl className="readout">
        <div><dt className="mono">Price</dt><dd className="price">{item.priceCents !== null ? money(item.priceCents, item.currency) : '—'}</dd></div>
        <div><dt className="mono">Checked</dt><dd>{item.priceCheckedAt ? new Date(item.priceCheckedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'}</dd></div>
        <div>
          <dt className="mono">Want</dt>
          <dd>
            <span className="rate" role="radiogroup" aria-label="Want level">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} role="radio" aria-checked={item.rating === n} aria-label={`${n} of 5`} className={item.rating && n <= item.rating ? 'on' : ''} onClick={() => change({ rating: n })} />
              ))}
            </span>
          </dd>
        </div>
      </dl>

      <label className="panel note">
        <span className="mono pink">My note</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (item.note ?? '') && change({ note })} rows={3} placeholder="Size, color, wait for a sale…" />
      </label>

      <div className="panel gift-row">
        <label className="check">
          <input type="checkbox" checked={item.kind === 'gift'} onChange={(e) => change({ kind: e.target.checked ? 'gift' : 'mine' })} /> It’s a gift idea
        </label>
        {item.kind === 'gift' && (
          <input aria-label="Who it’s for" placeholder="Who it’s for" defaultValue={item.giftFor ?? ''} onBlur={(e) => e.target.value !== (item.giftFor ?? '') && change({ giftFor: e.target.value })} />
        )}
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      <p className="mono center saved" aria-live="polite">{saving}</p>

      <a className="btn gold" href={item.url} target="_blank" rel="noopener noreferrer">Open in the store ↗</a>
      <div className="row">
        <button className="btn ghost" onClick={() => change({ status: item.status === 'bought' ? 'wanted' : 'bought' }, item.status === 'bought' ? 'Back on the list' : 'Marked bought')}>
          {item.status === 'bought' ? 'Not bought' : 'I bought it'}
        </button>
        <button className="btn ghost" onClick={remove}>Remove</button>
      </div>
      <p className="hint center">To check the price, open it in the store and share it to Shopaholic again.</p>
      </div>
      </div>
    </Shell>
  )
}

// ---------- adding an item ----------

export function AddItem() {
  const params = new URLSearchParams(location.search)
  const [form, setForm] = useState({ url: params.get('url') ?? '', title: params.get('title') ?? '', price: '', note: '', kind: 'mine', giftFor: '', rating: 0 })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value })

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const { item } = await api.save({ ...form, rating: form.rating || undefined, price: form.price || undefined, title: form.title || undefined })
      go(`/item/${item.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save that')
      setBusy(false)
    }
  }

  return (
    <Shell scene={<Scene seed={19} lava={[0.05, 0.6, 0.95, 0.95]} blobs={5} />}>
      <Link to="/" className="mono back">← Wishlist</Link>
      <h1 className="title">Add something</h1>
      <form className="panel form" onSubmit={submit}>
        <label className="field"><span className="mono">Link</span><input type="url" inputMode="url" required value={form.url} onChange={set('url')} placeholder="https://…" autoFocus /></label>
        <label className="field"><span className="mono">Name (optional)</span><input value={form.title} onChange={set('title')} maxLength={200} placeholder="We’ll try to fill this in" /></label>
        <label className="field"><span className="mono">Price (optional)</span><input inputMode="decimal" value={form.price} onChange={set('price')} placeholder="$" /></label>
        <fieldset className="field">
          <legend className="mono">Want level</legend>
          <span className="rate big">
            {[1, 2, 3, 4, 5].map((n) => (
              <button type="button" key={n} aria-label={`${n} of 5`} aria-pressed={form.rating === n} className={n <= form.rating ? 'on' : ''} onClick={() => setForm({ ...form, rating: n })} />
            ))}
          </span>
        </fieldset>
        <label className="check"><input type="checkbox" checked={form.kind === 'gift'} onChange={(e) => setForm({ ...form, kind: e.target.checked ? 'gift' : 'mine' })} /> It’s a gift idea</label>
        {form.kind === 'gift' && <label className="field"><span className="mono">For</span><input value={form.giftFor} onChange={set('giftFor')} maxLength={80} /></label>}
        <label className="field"><span className="mono">Note</span><textarea rows={3} value={form.note} onChange={set('note')} maxLength={2000} placeholder="Size, color, why you want it…" /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn gold" disabled={busy}>{busy ? 'Saving…' : 'Save it'}</button>
      </form>
      <p className="hint center">Most stores don’t let apps read their pages, so name and price may need typing in. The Safari Shortcut fills them in for you.</p>
    </Shell>
  )
}

// ---------- me: the Shortcut and signing out ----------

const SHORTCUT_SCRIPT = `var p = [];
document.querySelectorAll('script[type="application/ld+json"]').forEach(function (s) { p.push(s.outerHTML); });
document.querySelectorAll('meta[property^="og:"], meta[property^="product:"]').forEach(function (m) { p.push(m.outerHTML); });
p.push('<title>' + document.title.replace(/</g, '') + '</title>');
completion(JSON.stringify({ url: location.href, page: p.join('\\n').slice(0, 400000) }));`

export function Me({ onSignedOut }: { onSignedOut: () => void }) {
  const [me, setMe] = useState<{ email: string; hasShortcutKey: boolean } | null>(null)
  const [key, setKey] = useState('')
  const [copied, setCopied] = useState('')

  useEffect(() => {
    api.me().then(setMe)
  }, [])

  const copy = async (text: string, what: string) => {
    await navigator.clipboard.writeText(text)
    setCopied(what)
    setTimeout(() => setCopied(''), 1500)
  }

  return (
    <Shell scene={<Scene seed={29} lava={[0.05, 0.7, 0.95, 0.95]} blobs={4} sun="none" />}>
      <h1 className="title">Me</h1>
      <section className="panel">
        <p className="mono">Signed in as</p>
        <p className="big-text">{me?.email ?? '…'}</p>
        <button className="btn ghost" onClick={async () => { await api.logout(); onSignedOut() }}>Sign out</button>
      </section>

      <section className="panel shortcut">
        <h2 className="subtitle">Save from Safari</h2>
        <p>Add a Shopaholic button to Safari’s Share menu. It saves the page you’re on with its name, price and photo, and sharing the same item again checks its price.</p>
        {key ? (
          <>
            <p className="mono pink">Your Shortcut key (shown once)</p>
            <code className="key">{key}</code>
            <button className="btn ghost" onClick={() => copy(key, 'key')}>{copied === 'key' ? 'Copied' : 'Copy key'}</button>
          </>
        ) : (
          <button className="btn gold" onClick={async () => setKey(await api.newShortcutKey())}>{me?.hasShortcutKey ? 'Make a new key (stops the old one)' : 'Make my Shortcut key'}</button>
        )}
        <ol className="steps">
          <li>Open the <b>Shortcuts</b> app and tap <b>+</b>. Name it <b>Save to Shopaholic</b>.</li>
          <li>Tap the <b>ⓘ</b> button, turn on <b>Show in Share Sheet</b>, and set it to receive <b>Safari web pages</b>.</li>
          <li>Add <b>Run JavaScript on Web Page</b> and replace its script with this:
            <pre className="script">{SHORTCUT_SCRIPT}</pre>
            <button className="btn ghost" onClick={() => copy(SHORTCUT_SCRIPT, 'script')}>{copied === 'script' ? 'Copied' : 'Copy script'}</button>
          </li>
          <li>Add <b>Get Contents of URL</b>. URL: <code>{location.origin}/api/shortcut/save</code>. Method <b>POST</b>. Add a header <b>Authorization</b> = <code>Bearer</code> + a space + your key, and a header <b>Content-Type</b> = <code>application/json</code>. Request body: <b>File</b>, set to the JavaScript result.</li>
          <li>Add <b>Show Notification</b> with the text <b>Saved to Shopaholic ✦</b>.</li>
        </ol>
        {me?.hasShortcutKey && !key && <button className="text-btn" onClick={async () => { await api.revokeShortcutKey(); setMe({ ...me, hasShortcutKey: false }) }}>Turn off my Shortcut key</button>}
      </section>

      <section className="panel">
        <h2 className="subtitle">Add to your Home Screen</h2>
        <p>In Safari, tap <b>Share</b> → <b>Add to Home Screen</b>. Shopaholic then opens like an app.</p>
      </section>
    </Shell>
  )
}
