// Signing in: email first, then the 6-digit code that arrives. The line-art profile lives only on this screen.
import { useState, type FormEvent } from 'react'
import { api, messageFor } from '../api'
import Scene from '../Scene'
import Shell, { ErrorNote, Logo } from './Shell'

export default function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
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
      setError(messageFor(e))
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
        <ErrorNote message={error} />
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

/** The line-art profile in a planet with an orbit ring. */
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
