// Adding an item by hand: a link plus whatever details you know. (The Safari Shortcut fills these in for you.)
import { useState, type FormEvent } from 'react'
import { api, messageFor } from '../api'
import { go, Link } from '../router'
import Scene from '../Scene'
import Shell, { ErrorNote } from './Shell'

export default function AddItem() {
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
      setError(messageFor(e))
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
        <ErrorNote message={error} />
        <button className="btn gold" disabled={busy}>{busy ? 'Saving…' : 'Save it'}</button>
      </form>
      <p className="hint center">Most stores don’t let apps read their pages, so name and price may need typing in. The Safari Shortcut fills them in for you.</p>
    </Shell>
  )
}
