import '@fontsource/syne/800.css'
import '@fontsource/space-grotesk/400.css'
import '@fontsource/space-grotesk/500.css'
import '@fontsource/space-grotesk/700.css'
import '@fontsource/space-mono/400.css'
import '@fontsource/space-mono/700.css'
import './styles.css'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api, SIGNED_OUT } from './api'
import { go, useLocation } from './router'
import AddItem from './screens/AddItem'
import ItemPage from './screens/ItemPage'
import Me from './screens/Me'
import SignIn from './screens/SignIn'
import Wishlist from './screens/Wishlist'

function App() {
  const path = useLocation()
  const [signedIn, setSignedIn] = useState<boolean | null>(null)

  useEffect(() => {
    api.me().then(() => setSignedIn(true), () => setSignedIn(false))
    const signedOut = () => setSignedIn(false)
    addEventListener(SIGNED_OUT, signedOut)
    return () => window.removeEventListener(SIGNED_OUT, signedOut)
  }, [])

  if (signedIn === null) return <div className="app boot" />
  if (!signedIn) return <SignIn onSignedIn={() => setSignedIn(true)} />

  const pathname = path.split('?')[0]
  const item = pathname.match(/^\/item\/([0-9a-f-]{36})$/)
  if (item) return <ItemPage key={item[1]} id={item[1]} />
  if (pathname === '/add') return <AddItem />
  if (pathname === '/me') return <Me onSignedOut={() => { setSignedIn(false); go('/') }} />
  return <Wishlist />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
