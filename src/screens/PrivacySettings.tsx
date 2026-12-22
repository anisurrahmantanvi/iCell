import { useEffect, useState } from 'react'
import { errorMessage } from '@/lib/supabase'
import { DEFAULT_PRIVACY, loadPrivacy, savePrivacy, type CallsWho, type LastSeenWho, type PrivacySettings } from '@/services/privacy'

function Choice<T extends string>({ title, hint, value, options, onChange }: { title: string; hint: string; value: T; options: Array<{ v: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <fieldset className="pv">
      <legend>{title}</legend>
      <p className="pv__hint">{hint}</p>
      {options.map((o) => (
        <label key={o.v} className="pv__opt">
          <input type="radio" name={title} checked={value === o.v} onChange={() => onChange(o.v)} />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  )
}

function Switch({ title, hint, on, onChange }: { title: string; hint: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="ws__row pv__switch" onClick={() => onChange(!on)}>
      <span><strong>{title}</strong><small>{hint}</small></span>
      <span className={on ? 'sw sw--on' : 'sw'} aria-hidden><i /></span>
    </button>
  )
}

/** Privacy: who sees my last seen and online status, how message requests work, and the policy. */
export function PrivacySettingsPage({ userId, part }: { userId: string; part: 'last' | 'requests' | 'calls' }) {
  const [s, setS] = useState<PrivacySettings | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void loadPrivacy(userId).then(setS).catch((e) => {
      setError(errorMessage(e))
      setS(DEFAULT_PRIVACY)
    })
  }, [userId])

  async function change(next: PrivacySettings) {
    const prev = s
    setS(next)
    setError(null)
    try {
      await savePrivacy(userId, next)
    } catch (e) {
      setError(errorMessage(e))
      if (prev) setS(prev)
    }
  }

  if (part === 'requests') {
    return (
      <div className="card">
        <p className="card__value">Message requests</p>
        <p className="card__small">When someone who is not in your contacts writes to you, the chat waits in Message requests until you accept, reply or delete it. Always on.</p>
      </div>
    )
  }
  if (!s) return <p className="muted">Loading…</p>
  if (part === 'calls') {
    return (
      <div className="settings">
        {error ? <p role="alert" className="notice">{error}</p> : null}
        <Choice<CallsWho>
          title="Who can call me"
          hint="Blocked people can never call you."
          value={s.calls_from}
          options={[{ v: 'everyone', label: 'Everyone' }, { v: 'contacts', label: 'My contacts only' }, { v: 'nobody', label: 'Nobody' }]}
          onChange={(v) => void change({ ...s, calls_from: v })}
        />
      </div>
    )
  }
  return (
    <div className="settings">
      {error ? <p role="alert" className="notice">{error}</p> : null}
      <Switch
        title="Show last seen"
        hint="When off, nobody can see when you were last in iCell."
        on={s.last_seen !== 'nobody'}
        onChange={(on) => void change({ ...s, last_seen: on ? 'everyone' : 'nobody' })}
      />
      {s.last_seen !== 'nobody' ? (
        <Choice<LastSeenWho>
          title="Who sees my last seen"
          hint="Choose the audience."
          value={s.last_seen}
          options={[{ v: 'everyone', label: 'Everyone' }, { v: 'contacts', label: 'My contacts' }]}
          onChange={(v) => void change({ ...s, last_seen: v })}
        />
      ) : null}
      <Switch
        title="Show online status"
        hint="When off, nobody sees the green “online” mark next to you."
        on={s.online !== 'off'}
        onChange={(on) => void change({ ...s, online: on ? 'everyone' : 'off' })}
      />
    </div>
  )
}
