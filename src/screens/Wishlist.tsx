// The wishlist: every saved item in a gold frame, with tabs for what's for you, gifts, deals and what you bought.
import { useEffect, useState } from 'react'
import { api, atTarget, isDeal, messageFor, priceText, saleOff, type Item } from '../api'
import Portal, { Badges, Want } from '../Portal'
import { go, Link } from '../router'
import Scene from '../Scene'
import Shell, { ErrorNote, Logo } from './Shell'

const TABS = { all: 'All', mine: 'For me', gift: 'Gifts', sale: 'On sale', bought: 'Bought' } as const
type Tab = keyof typeof TABS

const inTab = (item: Item, tab: Tab) =>
  tab === 'bought' ? item.status === 'bought'
  : item.status !== 'wanted' ? false
  : tab === 'all' ? true
  : tab === 'sale' ? isDeal(item)
  : item.kind === tab

export default function Wishlist() {
  const [items, setItems] = useState<Item[] | null>(null)
  const [error, setError] = useState('')
  const show = new URLSearchParams(location.search).get('show')
  const tab: Tab = show && show in TABS ? (show as Tab) : 'all'

  useEffect(() => {
    api.items().then(setItems, (e) => setError(messageFor(e)))
  }, [])

  const wanted = (items ?? []).filter((item) => item.status === 'wanted')
  const deals = wanted.filter(isDeal).length
  const shown = (items ?? []).filter((item) => inTab(item, tab))

  return (
    <Shell wide scene={<Scene seed={7} />}>
      <header className="list-head">
        <Logo />
        {items && (
          <p className="mono">
            <span className="led" /> {wanted.length} {wanted.length === 1 ? 'item' : 'items'}{deals ? ` · ${deals} on sale` : ''}
          </p>
        )}
      </header>
      <div className="tabs" role="tablist" aria-label="Show">
        {(Object.keys(TABS) as Tab[]).map((key) => (
          <button key={key} role="tab" aria-selected={tab === key} className="tab" onClick={() => go(key === 'all' ? '/' : `/?show=${key}`)}>
            {TABS[key]}
          </button>
        ))}
      </div>
      <ErrorNote message={error} />
      {items === null && !error && <p className="mono center loading">Loading…</p>}
      {items && shown.length === 0 && (
        <div className="panel empty">
          {items.length === 0 ? (
            <p>Nothing saved yet. Tap <b>+</b> to add a link, or set up the Safari Shortcut in <Link to="/me">Me</Link> to save from any store.</p>
          ) : (
            <p>Nothing here yet.</p>
          )}
        </div>
      )}
      <ul className="grid">
        {shown.map((item) => (
          <li key={item.id} className={item.status === 'bought' ? 'bought' : undefined}>
            <Link to={`/item/${item.id}`} className="card-link" aria-label={describe(item)}>
              <Portal item={item} badge={<Badges item={item} />}>
                <h2 className="name">{item.title}</h2>
                <div className="bits">
                  <span className="price">{priceText(item).main}</span>
                  <Want rating={item.rating} label={false} />
                </div>
              </Portal>
            </Link>
          </li>
        ))}
      </ul>
    </Shell>
  )
}

/** What a screen reader hears for a card. */
function describe(item: Item): string {
  const off = saleOff(item)
  return [
    item.title,
    priceText(item).main,
    priceText(item).atStore && `${priceText(item).atStore} at the store`,
    off && `${off}% off`,
    atTarget(item) && 'at your target price',
    item.inStock === false && 'sold out',
    item.kind === 'gift' && `gift${item.giftFor ? ` for ${item.giftFor}` : ''}`,
  ].filter(Boolean).join(', ')
}
