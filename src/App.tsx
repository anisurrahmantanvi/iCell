import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configProblem, supabase } from '@/lib/supabase'
import { SignIn } from '@/screens/SignIn'
import { Home } from '@/screens/Home'
import { MfaGate } from '@/screens/MfaGate'

export function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  // 'checked' holds the token we last asked about, so Home never shows before we know the second step is done.
  const [aal, setAal] = useState<{ token: string; need: boolean } | null>(null)

  useEffect(() => {
    if (configProblem) {
      setReady(true)
      return
    }
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const token = session?.access_token ?? null
  useEffect(() => {
    if (!token) return
    let alive = true
    void supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data }) => {
      if (alive) setAal({ token, need: data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2' })
    }).catch(() => { if (alive) setAal({ token, need: false }) })
    return () => { alive = false }
  }, [token])

  if (configProblem) {
    return (
      <main className="auth">
        <h1>iCell</h1>
        <p role="alert" className="auth__error">{configProblem}</p>
      </main>
    )
  }
  if (!ready) return <main className="auth"><p className="auth__sub">Loading…</p></main>
  if (!session) return <SignIn />
  if (!aal || aal.token !== session.access_token) return <main className="auth"><p className="auth__sub">Loading…</p></main>
  if (aal.need) return <MfaGate onDone={() => setAal({ token: session.access_token, need: false })} />
  return <Home session={session} />
}
