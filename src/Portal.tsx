// An item in its gold arched frame. The window behind the product cycles through palette gradients with op-art
// rays or wave bands, so the list looks hand-assembled.
import type { ReactNode } from 'react'
import { atTarget, imageFor, saleOff, type Item } from './api'

const WINDOWS = [
  ['#8fb7ff', '#c9a7ff', 'rays'],
  ['#ffd166', '#ff8a5c', 'waves'],
  ['#c2e86a', '#8be0c4', 'rays'],
  ['#ff8fcf', '#c9a7ff', 'waves'],
  ['#ffb38a', '#ff8fcf', 'rays'],
  ['#8be0c4', '#8fb7ff', 'waves'],
] as const

/** A stable pick for an item, so its window doesn't change between visits. */
export function windowFor(id: string) {
  let n = 0
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) >>> 0
  return WINDOWS[n % WINDOWS.length]
}

export function Want({ rating, label = true }: { rating: number | null; label?: boolean }) {
  return (
    <span className="want" role={label ? 'img' : undefined} aria-label={label ? (rating ? `Want level ${rating} of 5` : 'No want level yet') : undefined}>
      {[1, 2, 3, 4, 5].map((n) => (
        <i key={n} className={rating && n <= rating ? 'on' : ''} />
      ))}
    </span>
  )
}

/** The one status worth calling out on a card, most important first: sold out, a price drop, or your target price. */
export function Badges({ item }: { item: Item }) {
  const off = saleOff(item)
  if (item.inStock === false) return <span className="chip status out">Sold out</span>
  if (off !== null) return <span className="chip status">−{off}%</span>
  if (atTarget(item)) return <span className="chip status">Your price</span>
  return null
}

export function ItemWindow({ item, big = false, badge }: { item: Item; big?: boolean; badge?: ReactNode }) {
  const [from, to, pattern] = windowFor(item.id)
  const src = imageFor(item)
  return (
    <div className={`window${big ? ' big' : ''}`} style={{ background: `linear-gradient(180deg, ${from}, ${to})` }}>
      <span className={pattern} />
      {src ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="initial">{(item.store ?? item.title).charAt(0).toUpperCase()}</span>}
      {badge}
      {item.kind === 'gift' && <span className="chip gift">Gift{item.giftFor ? ` · ${item.giftFor}` : ''}</span>}
    </div>
  )
}

export default function Portal({ item, children, big = false, badge }: { item: Item; children?: ReactNode; big?: boolean; badge?: ReactNode }) {
  return (
    <div className={`portal${big ? ' big' : ''}`}>
      <div className="portal-in">
        <ItemWindow item={item} big={big} badge={badge} />
        {children}
      </div>
    </div>
  )
}
