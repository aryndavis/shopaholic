// One item: its frame, price and want level, your note, gift details, a target price, and editing the details
// (name, price, store, photo) for stores that couldn't be read automatically.
import { useEffect, useState, type FormEvent } from 'react'
import { api, messageFor, priceText, type Item } from '../api'
import Portal, { Badges } from '../Portal'
import { go, Link } from '../router'
import Scene from '../Scene'
import Shell, { ErrorNote } from './Shell'

const dollars = (cents: number | null) => (cents === null ? '' : (cents / 100).toFixed(cents % 100 ? 2 : 0))
const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—')

export default function ItemPage({ id }: { id: string }) {
  const [item, setItem] = useState<Item | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    api.item(id).then(setItem, (e) => setError(messageFor(e)))
  }, [id])

  /** Saves changes and shows a short confirmation, or the reason it didn't work. */
  async function change(changes: Record<string, unknown>, done = 'Saved') {
    setError('')
    try {
      const updated = await api.update(id, changes)
      setItem((old) => ({ ...updated, history: old?.history }))
      setStatus(done)
      setTimeout(() => setStatus(''), 1500)
      return true
    } catch (e) {
      setError(messageFor(e))
      return false
    }
  }

  async function remove() {
    if (!item || !confirm(`Remove ${item.title} from your list?`)) return
    try {
      await api.remove(id)
      go('/')
    } catch (e) {
      setError(messageFor(e))
    }
  }

  const scene = <Scene seed={11} lava={[0.05, 0.15, 0.95, 0.95]} sun="bottom" />
  if (!item) {
    return (
      <Shell scene={scene}>
        <Link to="/" className="mono back">← Wishlist</Link>
        {error ? <ErrorNote message={error} /> : <p className="mono center loading">Loading…</p>}
      </Shell>
    )
  }

  const highest = Math.max(0, ...(item.history ?? []).map((h) => h.priceCents)) || null
  return (
    <Shell wide scene={scene}>
      <div className="item-layout">
        <div className="item-art">
          <Link to="/" className="mono back">← Wishlist</Link>
          <Portal item={item} big badge={<Badges item={{ ...item, highCents: highest }} />}>
            <h1 className="name big">{item.title}</h1>
            <p className="mono center">{item.store}</p>
          </Portal>
        </div>

        <div className="item-info">
          <dl className="readout">
            <div>
              <dt className="mono">Price</dt>
              <dd className="price">{priceText(item).main || '—'}</dd>
              {priceText(item).atStore && <dd className="at-store">{priceText(item).atStore} at the store</dd>}
            </div>
            <div><dt className="mono">Checked</dt><dd>{shortDate(item.priceCheckedAt)}</dd></div>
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
            <textarea defaultValue={item.note ?? ''} onBlur={(e) => e.target.value !== (item.note ?? '') && change({ note: e.target.value })} rows={3} placeholder="Size, color, wait for a sale…" />
          </label>

          <div className="panel settings">
            <label className="field">
              <span className="mono">Tell me when it’s at or under (US$)</span>
              <input inputMode="decimal" placeholder="$" defaultValue={dollars(item.targetCents)} onBlur={(e) => e.target.value !== dollars(item.targetCents) && change({ target: e.target.value }, 'Target saved')} />
            </label>
            <label className="check">
              <input type="checkbox" checked={item.kind === 'gift'} onChange={(e) => change({ kind: e.target.checked ? 'gift' : 'mine' })} /> It’s a gift idea
            </label>
            {item.kind === 'gift' && (
              <input aria-label="Who it’s for" placeholder="Who it’s for" defaultValue={item.giftFor ?? ''} onBlur={(e) => e.target.value !== (item.giftFor ?? '') && change({ giftFor: e.target.value })} />
            )}
          </div>

          {editing ? <EditDetails item={item} onSave={async (changes) => (await change(changes, 'Details saved')) && setEditing(false)} onCancel={() => setEditing(false)} /> : (
            <button className="text-btn left" onClick={() => setEditing(true)}>Edit name, price, store or photo</button>
          )}

          <ErrorNote message={error} />
          <p className="mono center saved" aria-live="polite">{status}</p>

          <a className="btn gold" href={item.url} target="_blank" rel="noopener noreferrer">Open in the store ↗</a>
          <div className="row">
            <button className="btn ghost" onClick={() => change({ status: item.status === 'bought' ? 'wanted' : 'bought' }, item.status === 'bought' ? 'Back on the list' : 'Moved to Bought')}>
              {item.status === 'bought' ? 'Not bought' : 'I bought it'}
            </button>
            <button className="btn ghost" onClick={remove}>Remove</button>
          </div>
          <p className="hint">To check the price, open it in the store and share it to Shopaholic again.</p>
        </div>
      </div>
    </Shell>
  )
}

/** Fixing the details by hand. Only fields that changed are sent. */
function EditDetails({ item, onSave, onCancel }: { item: Item; onSave: (changes: Record<string, unknown>) => void; onCancel: () => void }) {
  const initial = { title: item.title, price: dollars(item.priceCents), store: item.store ?? '', imageUrl: item.imageUrl ?? '' }
  const [form, setForm] = useState(initial)
  const field = (key: keyof typeof form, label: string, props: Record<string, unknown> = {}) => (
    <label className="field">
      <span className="mono">{label}</span>
      <input value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} />
    </label>
  )
  function submit(event: FormEvent) {
    event.preventDefault()
    const changes = Object.fromEntries(Object.entries(form).filter(([key, value]) => value !== initial[key as keyof typeof form]))
    onSave(changes)
  }
  return (
    <form className="panel" onSubmit={submit}>
      {field('title', 'Name', { required: true, maxLength: 200 })}
      {field('price', 'Price (US$)', { inputMode: 'decimal', placeholder: '$' })}
      {field('store', 'Store', { maxLength: 80 })}
      {field('imageUrl', 'Photo link', { type: 'url', placeholder: 'https://…' })}
      <div className="row">
        <button className="btn gold">Save</button>
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}
