// "Me": your account, the Safari Shortcut, and your data (download it, or delete the account).
import { useEffect, useState, type FormEvent } from 'react'
import { api, messageFor } from '../api'
import Scene from '../Scene'
import Shell, { ErrorNote } from './Shell'

/** A ready-made Shortcut shared from iCloud (set VITE_SHORTCUT_URL at build time). It asks for your key once. */
const SHORTCUT_URL = import.meta.env.VITE_SHORTCUT_URL as string | undefined

/** What the Shortcut runs on the page you're sharing: the product's structured data and meta tags, nothing else. */
const SHORTCUT_SCRIPT = `var p = [];
document.querySelectorAll('script[type="application/ld+json"]').forEach(function (s) { p.push(s.outerHTML); });
document.querySelectorAll('meta[property^="og:"], meta[property^="product:"]').forEach(function (m) { p.push(m.outerHTML); });
p.push('<title>' + document.title.replace(/</g, '') + '</title>');
completion(JSON.stringify({ url: location.href, page: p.join('\\n').slice(0, 400000) }));`

export default function Me({ onSignedOut }: { onSignedOut: () => void }) {
  const [me, setMe] = useState<{ email: string; hasShortcutKey: boolean } | null>(null)
  const [key, setKey] = useState('')
  const [copied, setCopied] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api.me().then(setMe, (e) => setError(messageFor(e)))
  }, [])

  /** Runs an action, showing its error if it fails. */
  const attempt = (action: () => Promise<unknown>) => async () => {
    setError('')
    try {
      await action()
    } catch (e) {
      setError(messageFor(e))
    }
  }
  const copy = (text: string, what: string) =>
    attempt(async () => {
      await navigator.clipboard.writeText(text)
      setCopied(what)
      setTimeout(() => setCopied(''), 1500)
    })

  return (
    <Shell scene={<Scene seed={29} lava={[0.05, 0.7, 0.95, 0.95]} blobs={4} sun="none" />}>
      <h1 className="title">Me</h1>
      <ErrorNote message={error} />

      <section className="panel">
        <p className="mono">Signed in as</p>
        <p className="big-text">{me?.email ?? '…'}</p>
        <button className="btn ghost" onClick={attempt(async () => { await api.logout(); onSignedOut() })}>Sign out</button>
      </section>

      <section className="panel shortcut">
        <h2 className="subtitle">Save from Safari</h2>
        <p>Add a Shopaholic button to Safari’s Share menu. It saves the page you’re on with its name, price and photo, and sharing the same item again checks its price.</p>
        <ol className="steps">
          <li>
            Make your key. The Shortcut uses it instead of your password, and you can turn it off here anytime.
            {key ? (
              <>
                <code className="key">{key}</code>
                <button className="btn ghost" onClick={copy(key, 'key')}>{copied === 'key' ? 'Copied' : 'Copy key'}</button>
              </>
            ) : (
              <button className="btn gold" onClick={attempt(async () => setKey(await api.newShortcutKey()))}>
                {me?.hasShortcutKey ? 'Make a new key (stops the old one)' : 'Make my key'}
              </button>
            )}
          </li>
          {SHORTCUT_URL ? (
            <li>
              <a className="btn gold" href={SHORTCUT_URL}>Get the Shortcut</a> Tap <b>Add Shortcut</b>, then paste your key when it asks.
            </li>
          ) : null}
        </ol>
        <details className="manual">
          <summary>{SHORTCUT_URL ? 'Or build it yourself' : 'Build the Shortcut'}</summary>
          <ol className="steps">
            <li>Open the <b>Shortcuts</b> app and tap <b>+</b>. Name it <b>Save to Shopaholic</b>.</li>
            <li>Tap <b>ⓘ</b>, turn on <b>Show in Share Sheet</b>, and set it to receive <b>Safari web pages</b>.</li>
            <li>Add <b>Run JavaScript on Web Page</b> with this script:
              <pre className="script">{SHORTCUT_SCRIPT}</pre>
              <button className="btn ghost" onClick={copy(SHORTCUT_SCRIPT, 'script')}>{copied === 'script' ? 'Copied' : 'Copy script'}</button>
            </li>
            <li>Add <b>Get Contents of URL</b>: <code>{location.origin}/api/shortcut/save</code>, method <b>POST</b>, headers <b>Authorization</b> = <code>Bearer</code> + a space + your key and <b>Content-Type</b> = <code>application/json</code>, request body <b>File</b> set to the JavaScript result.</li>
            <li>Add <b>Show Notification</b>: <b>Saved to Shopaholic ✦</b>.</li>
          </ol>
        </details>
        {me?.hasShortcutKey && !key && (
          <button className="text-btn" onClick={attempt(async () => { await api.revokeShortcutKey(); setMe({ ...me, hasShortcutKey: false }) })}>Turn off my Shortcut key</button>
        )}
      </section>

      <section className="panel">
        <h2 className="subtitle">Add to your Home Screen</h2>
        <p>In Safari, tap <b>Share</b> → <b>Add to Home Screen</b>. Shopaholic then opens like an app.</p>
      </section>

      <section className="panel">
        <h2 className="subtitle">Your data</h2>
        <a className="btn ghost" href={api.exportUrl} download>Download my data</a>
        {me && <DeleteAccount email={me.email} onDeleted={onSignedOut} />}
      </section>
    </Shell>
  )
}

/** Deleting the account asks you to type your email, so it can't happen by accident. */
function DeleteAccount({ email, onDeleted }: { email: string; onDeleted: () => void }) {
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      await api.deleteAccount(confirm)
      onDeleted()
    } catch (e) {
      setError(messageFor(e))
    }
  }
  if (!open) return <button className="text-btn" onClick={() => setOpen(true)}>Delete my account</button>
  return (
    <form onSubmit={submit} className="danger">
      <p>This deletes your account and everything you saved. It can’t be undone. Type <b>{email}</b> to confirm.</p>
      <input aria-label="Your email" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
      <ErrorNote message={error} />
      <div className="row">
        <button className="btn danger-btn" disabled={confirm.trim().toLowerCase() !== email}>Delete everything</button>
        <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  )
}
