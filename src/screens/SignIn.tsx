import { useState, type FormEvent } from 'react'
import { errorMessage, supabase } from '@/lib/supabase'

type Mode = 'signin' | 'signup'

const USERNAME_RE = /^[a-z0-9_]{3,20}$/

export function SignIn() {
  const [mode, setMode] = useState<Mode>('signin')
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  function switchMode(next: Mode) {
    setMode(next)
    setError(null)
    setNotice(null)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setError(null)
    setNotice(null)

    if (mode === 'signup') {
      const uname = username.trim().toLowerCase()
      if (!USERNAME_RE.test(uname)) {
        setError('Username: 3–20 characters, only a–z, 0–9 and _.')
        return
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.')
        return
      }
    }

    setBusy(true)
    try {
      if (mode === 'signin') {
        const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (err) setError(errorMessage(err))
      } else {
        // signup_app = 'icell' marks this as an iCell-only account: it stays hidden inside iConnecto until the person activates iConnecto.
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              signup_app: 'icell',
              username: username.trim().toLowerCase(),
              display_name: name.trim() || username.trim(),
            },
          },
        })
        if (err) setError(errorMessage(err))
        // Supabase hides whether an email is taken: it answers "ok" with a user that has no identities and sends no email.
        else if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setError('This email already has an account (iCell or iConnecto). No new account was made. Tap Sign in below and use the same password.')
        } else if (!data.session) setNotice('Account created. Open the confirmation email we sent you, then come back and sign in.')
      }
    } catch (e2) {
      setError(errorMessage(e2))
    } finally {
      setBusy(false)
    }
  }

  const signup = mode === 'signup'

  return (
    <main className="auth">
      <div className="auth__mark" aria-hidden>iC</div>
      <h1>iCell</h1>
      <p className="auth__sub">
        {signup ? 'Create an iCell account. You do not need iConnecto.' : 'Voice calls. Sign in with your iCell or iConnecto account.'}
      </p>
      <form onSubmit={submit} className="auth__form">
        {signup ? (
          <>
            <label>
              Name
              <input type="text" autoComplete="name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              Username
              <input
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                required
                maxLength={20}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </label>
          </>
        ) : null}
        <label>
          Email
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            required
            minLength={signup ? 8 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error ? <p role="alert" className="auth__error">{error}</p> : null}
        {notice ? <p role="status" className="auth__hint">{notice}</p> : null}
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? (signup ? 'Creating…' : 'Signing in…') : signup ? 'Create account' : 'Sign in'}
        </button>
      </form>
      <p className="auth__hint">
        {signup ? 'Already have an account? ' : 'New here? '}
        <button type="button" className="btn" onClick={() => switchMode(signup ? 'signin' : 'signup')}>
          {signup ? 'Sign in' : 'Create an iCell account'}
        </button>
      </p>
    </main>
  )
}
