import { useState, type FormEvent } from 'react'
import { errorMessage, supabase } from '@/lib/supabase'

/** Shown after the password is right but the account has two-step verification on. */
export function MfaGate({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function go(e: FormEvent) {
    e.preventDefault()
    if (busy || code.length !== 6) return
    setBusy(true)
    setError(null)
    try {
      const f = await supabase.auth.mfa.listFactors()
      const factor = f.data?.totp.find((x) => x.status === 'verified')
      if (!factor) { onDone(); return }
      const c = await supabase.auth.mfa.challenge({ factorId: factor.id })
      if (c.error) throw c.error
      const v = await supabase.auth.mfa.verify({ factorId: factor.id, challengeId: c.data.id, code })
      if (v.error) { setError('That code is not correct. Try the newest code.'); setBusy(false); return }
      onDone()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <main className="auth">
      <h1>iCell</h1>
      <p className="auth__sub">Type the 6-digit code from your authenticator app.</p>
      <form className="auth__form" onSubmit={(e) => void go(e)}>
        <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="6-digit code" />
        {error ? <p role="alert" className="auth__error">{error}</p> : null}
        <button type="submit" className="btn btn--primary" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Continue'}</button>
        <button type="button" className="btn" onClick={() => void supabase.auth.signOut()}>Sign out</button>
      </form>
    </main>
  )
}
