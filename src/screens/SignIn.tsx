import { useEffect, useState, type FormEvent } from 'react'
import { errorMessage, supabase } from '@/lib/supabase'
import { checkUsername, type NameState } from '@/services/username'

type Mode = 'signin' | 'signup' | 'verify'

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
  const [code, setCode] = useState('')
  const [nameState, setNameState] = useState<NameState>('idle')

  useEffect(() => {
    const u = username.trim().toLowerCase()
    if (mode !== 'signup' || !USERNAME_RE.test(u)) {
      setNameState('idle')
      return
    }
    setNameState('checking')
    let off = false
    const t = setTimeout(() => {
      void checkUsername(u).then((r) => !off && setNameState(r)).catch(() => !off && setNameState('idle'))
    }, 450)
    return () => {
      off = true
      clearTimeout(t)
    }
  }, [username, mode])

  function switchMode(next: Mode) {
    setMode(next)
    setError(null)
    setNotice(null)
  }

  async function resendCode() {
    if (busy) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const { error: err } = await supabase.auth.resend({ type: 'signup', email: email.trim() })
      if (err) setError(errorMessage(err))
      else setNotice('A new code was sent. Check your inbox and spam folder.')
    } catch (e2) {
      setError(errorMessage(e2))
    } finally {
      setBusy(false)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setError(null)
    setNotice(null)

    if (mode === 'verify') {
      const token = code.replace(/\s+/g, '')
      if (token.length < 6) {
        setError('Enter the code from the email.')
        return
      }
      setBusy(true)
      try {
        // On success the person is signed in and the app moves on by itself.
        const { error: err } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: 'signup' })
        if (err) setError(/expired|invalid/i.test(err.message) ? 'That code is wrong or has expired. Check it or tap Send a new code.' : errorMessage(err))
      } catch (e2) {
        setError(errorMessage(e2))
      } finally {
        setBusy(false)
      }
      return
    }

    if (mode === 'signup') {
      const uname = username.trim().toLowerCase()
      if (!USERNAME_RE.test(uname)) {
        setError('Username: 3–20 characters, only a–z, 0–9 and _.')
        return
      }
      if (nameState === 'taken_icell' || nameState === 'taken_iconnecto') {
        setError('That username is already taken. Please choose another one.')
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
        if (err) {
          if (/not confirmed/i.test(err.message) && email.trim()) {
            // Signed up earlier but never typed the code: send a fresh one and ask for it.
            await supabase.auth.resend({ type: 'signup', email: email.trim() }).catch(() => undefined)
            setCode('')
            setMode('verify')
            setNotice('This email is not confirmed yet. We sent a new code. Type it below.')
          } else setError(errorMessage(err))
        }
      } else {
        // signup_app = 'icell' marks this as an iCell-only account: it stays hidden inside iConnecto until the person activates iConnecto.
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              username: username.trim().toLowerCase(),
              display_name: name.trim() || username.trim(),
            },
          },
        })
        if (err) setError(errorMessage(err))
        // Supabase hides whether an email is taken: it answers "ok" with a user that has no identities and sends no email.
        else if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setError('This email already has an iCell account. No new account was made. Tap Sign in below and use the same password.')
        } else if (!data.session) {
          setCode('')
          setMode('verify')
          setNotice('We emailed you a code. Type it below to finish. Check spam if you do not see it.')
        }
      }
    } catch (e2) {
      setError(errorMessage(e2))
    } finally {
      setBusy(false)
    }
  }

  const signup = mode === 'signup'

  if (mode === 'verify') {
    return (
      <main className="auth">
        <div className="auth__mark" aria-hidden>iC</div>
        <h1>Enter the code</h1>
        <p className="auth__sub">We sent a code to {email.trim()}.</p>
        <form onSubmit={submit} className="auth__form">
          <label>
            Code from the email
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              maxLength={12}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          {error ? <p role="alert" className="auth__error">{error}</p> : null}
          {notice ? <p role="status" className="auth__hint">{notice}</p> : null}
          <button type="submit" className="btn btn--primary" disabled={busy}>{busy ? 'Checking…' : 'Confirm'}</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void resendCode()}>Send a new code</button>
          <button type="button" className="btn" onClick={() => switchMode('signin')}>Back</button>
        </form>
      </main>
    )
  }

  return (
    <main className="auth">
      <div className="auth__mark" aria-hidden>iC</div>
      <h1>iCell</h1>
      <p className="auth__sub">
        {signup ? 'Create an iCell account. You do not need iConnecto.' : 'Voice calls and messages. Sign in with your iCell account.'}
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
              {nameState === 'checking' ? <small className="muted">Checking…</small> : null}
              {nameState === 'free' ? <small>This username is free.</small> : null}
              {nameState === 'taken_icell' ? <small role="alert">Taken in iCell. Try another.</small> : null}
              {nameState === 'taken_iconnecto' ? <small role="alert">Taken in iConnecto. Try another so it stays yours in both apps.</small> : null}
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
