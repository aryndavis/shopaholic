// The frame every signed-in screen sits in: the animated scene, the page, and the menu bar at the bottom.
import type { ReactNode } from 'react'
import { Link } from '../router'

export const Logo = ({ as: Tag = 'h1' }: { as?: 'h1' | 'p' }) => <Tag className="logo">Shopaholic</Tag>

export function ErrorNote({ message }: { message: string }) {
  return message ? <p className="error" role="alert">{message}</p> : null
}

export default function Shell({ children, scene, dock = true, wide = false }: { children: ReactNode; scene: ReactNode; dock?: boolean; wide?: boolean }) {
  return (
    <div className="app">
      {scene}
      <main className={`screen${wide ? ' wide' : ''}`}>{children}</main>
      {dock && <Dock />}
    </div>
  )
}

function Dock() {
  const { pathname, search } = location
  const show = new URLSearchParams(search).get('show')
  const current = (match: boolean) => (match ? 'page' : undefined)
  return (
    <nav className="dock" aria-label="Main">
      <Link to="/" aria-current={current(pathname === '/' && !show)} className="dock-link"><b />List</Link>
      <Link to="/?show=gift" aria-current={current(show === 'gift')} className="dock-link"><b />Gifts</Link>
      <Link to="/add" className="add" aria-label="Add an item">+</Link>
      <Link to="/?show=sale" aria-current={current(show === 'sale')} className="dock-link"><b />Sales</Link>
      <Link to="/me" aria-current={current(pathname === '/me')} className="dock-link"><b />Me</Link>
    </nav>
  )
}
