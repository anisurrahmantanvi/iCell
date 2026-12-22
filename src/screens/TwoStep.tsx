import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errorMessage, supabase } from '@/lib/supabase'
import { useI18n } from '@/lib/i18n'

type Factor = { id: string; status: string }

/** Two-step verification with an authenticator app (6-digit codes). */
export function TwoStep() {
  const { t } = useI18n()
  const [factor, setFactor] = useState<Factor | null | undefined>(undefined)
  const [setup, setSetup] = useState<{ id: string; secret: string; uri: string } | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    const r = await supabase.auth.mfa.listFactors()
    if (r.error) { setMsg({ ok: false, text: errorMessage(r.error) }); setFactor(null); return }
    setFactor((r.data.totp as Factor[]).find((f) => f.status === 'verified') ?? null)
  }, [])
  useEffect(() => { void load() }, [load])

  async function start() {
    setBusy(true)
    setMsg(null)
    const all = await supabase.auth.mfa.listFactors()
    // An earlier, unfinished try would block a new one.
    for (const f of (all.data?.all ?? []) as Factor[]) if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id })
    const r = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `iCell ${Date.now()}` })
    setBusy(false)
    if (r.error) { setMsg({ ok: false, text: errorMessage(r.error) }); return }
    setSetup({ id: r.data.id, secret: r.data.totp.secret, uri: r.data.totp.uri })
  }

  async function verifyCode(factorId: string): Promise<string | null> {
    const c = await supabase.auth.mfa.challenge({ factorId })
    if (c.error) return errorMessage(c.error)
    const v = await supabase.auth.mfa.verify({ factorId, challengeId: c.data.id, code: code.trim() })
    return v.error ? t('That code is not correct. Try the newest code.') : null
  }

  async function confirm(e: FormEvent) {
    e.preventDefault()
    if (!setup || busy) return
    setBusy(true)
    setMsg(null)
    const err = await verifyCode(setup.id)
    setBusy(false)
    if (err) { setMsg({ ok: false, text: err }); return }
    setSetup(null)
    setCode('')
    setMsg({ ok: true, text: t('Two-step verification is on.') })
    await load()
  }

  async function turnOff(e: FormEvent) {
    e.preventDefault()
    if (!factor || busy) return
    setBusy(true)
    setMsg(null)
    const err = await verifyCode(factor.id)
    if (err) { setBusy(false); setMsg({ ok: false, text: err }); return }
    const u = await supabase.auth.mfa.unenroll({ factorId: factor.id })
    setBusy(false)
    if (u.error) { setMsg({ ok: false, text: errorMessage(u.error) }); return }
    setCode('')
    setMsg({ ok: true, text: t('Two-step verification is off.') })
    await load()
  }

  if (factor === undefined) return <p className="muted">{t('Loading…')}</p>
  return (
    <div className="settings">
      {setup ? (
        <form className="card" onSubmit={(e) => void confirm(e)}>
          <p className="card__value">{t('Add iCell to your authenticator app')}</p>
          <p className="card__small">{t('Open Google Authenticator (or similar), choose “Enter a setup key” and type this key. Or tap the link below if the app is on this phone.')}</p>
          <p className="card__value" style={{ wordBreak: 'break-all', userSelect: 'all' }}>{setup.secret}</p>
          <a className="btn btn--small" href={setup.uri}>{t('Open in authenticator app')}</a>
          <label className="card__small">{t('Then type the 6-digit code it shows')}
            <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
          <p className="card__small">{t('Keep this key somewhere safe. If you lose your authenticator app and this key, you cannot sign in.')}</p>
          {msg ? <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'muted' : 'notice'}>{msg.text}</p> : null}
          <button type="submit" className="btn btn--primary btn--small" disabled={busy || code.length !== 6}>{busy ? t('Checking…') : t('Turn on')}</button>
        </form>
      ) : factor ? (
        <form className="card" onSubmit={(e) => void turnOff(e)}>
          <p className="card__value">{t('Two-step verification is on.')}</p>
          <p className="card__small">{t('When you sign in you also type a code from your authenticator app.')}</p>
          <label className="card__small">{t('To turn it off, type the current 6-digit code')}
            <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
          {msg ? <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'muted' : 'notice'}>{msg.text}</p> : null}
          <button type="submit" className="btn btn--small" disabled={busy || code.length !== 6}>{busy ? t('Checking…') : t('Turn off')}</button>
        </form>
      ) : (
        <div className="card">
          <p className="card__value">{t('Two-step verification is off.')}</p>
          <p className="card__small">{t('Add a second lock: after your password, iCell asks for a 6-digit code from an authenticator app.')}</p>
          {msg ? <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'muted' : 'notice'}>{msg.text}</p> : null}
          <button type="button" className="btn btn--primary btn--small" disabled={busy} onClick={() => void start()}>{busy ? t('Please wait…') : t('Set up')}</button>
        </div>
      )}
    </div>
  )
}
