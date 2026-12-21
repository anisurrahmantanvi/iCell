import { useRef, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Face } from '@/components/Face'
import { Icon } from '@/components/Icon'
import { disablePushForThisPhone } from '@/lib/push'
import { errorMessage, supabase } from '@/lib/supabase'
import type { IcLink } from '@/lib/iconnecto'
import { removeProfilePhoto, setProfilePhoto } from '@/services/avatar'
import { deleteMyAccount } from '@/services/account'
import { useBackLayer } from '@/lib/backstack'
import { CallAlerts } from './CallAlerts'
import { PrivacySettingsPage } from './PrivacySettings'
import { IconnectoLinkCard } from './IconnectoLink'
import { SupportHub } from './Support'

type Sub = 'iconnecto' | 'account' | 'delete' | 'notifications' | 'support' | 'name' | 'privacy' | 'policy' | null

/** WhatsApp-style settings: profile on top, then rows. Only rows that really work are shown. */
export function Settings({
  session,
  username,
  displayName,
  avatarUrl,
  link,
  onBack,
  onNameSaved,
  onAvatarChanged,
  onOpenIconnecto,
}: {
  session: Session
  username: string | null
  displayName: string | null
  avatarUrl: string | null
  link: IcLink
  onBack: () => void
  onNameSaved: (name: string) => void
  onAvatarChanged: (url: string | null) => void
  onOpenIconnecto: () => void
}) {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [sub, setSub] = useState<Sub>(null)
  useBackLayer(sub !== null, () => setSub(null))
  const [name, setName] = useState(displayName ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const shownName = displayName || username || session.user.email || 'You'
  const person = { id: session.user.id, username: username ?? '', display_name: shownName, avatar_url: avatarUrl, badge: null }

  async function pickPhoto(file: File | undefined) {
    if (!file || photoBusy) return
    setPhotoBusy(true)
    setPhotoError(null)
    try {
      onAvatarChanged(await setProfilePhoto(session.user.id, file))
    } catch (e) {
      setPhotoError(errorMessage(e))
    } finally {
      setPhotoBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function dropPhoto() {
    if (photoBusy) return
    setPhotoBusy(true)
    setPhotoError(null)
    try {
      await removeProfilePhoto(session.user.id)
      onAvatarChanged(null)
    } catch (e) {
      setPhotoError(errorMessage(e))
    } finally {
      setPhotoBusy(false)
    }
  }

  async function saveName(e: FormEvent) {
    e.preventDefault()
    const v = name.trim()
    if (!v || saving) return
    setSaving(true)
    setError(null)
    const { error: err } = await supabase.from('profiles').update({ display_name: v }).eq('id', session.user.id)
    setSaving(false)
    if (err) setError(errorMessage(err))
    else {
      onNameSaved(v)
      setSub(null)
    }
  }

  const title = sub === 'iconnecto' ? 'Linked iConnecto' : sub === 'account' ? 'Account' : sub === 'delete' ? 'Delete account' : sub === 'notifications' ? 'Notifications' : sub === 'support' ? 'Remote assistance' : sub === 'privacy' ? 'Privacy' : sub === 'policy' ? 'Privacy policy' : sub === 'name' ? 'Edit name' : 'Settings'

  return (
    <div className="ws">
      <header className="ws__bar">
        <button type="button" className="icon" aria-label="Back" onClick={() => (sub ? setSub(null) : onBack())}><Icon name="back" /></button>
        <strong>{title}</strong>
        {sub === null ? (
          <button type="button" className="icon" aria-label="Edit name" onClick={() => { setName(displayName ?? ''); setSub('name') }}><Icon name="pencil" /></button>
        ) : <span />}
      </header>

      {sub === null ? (
        <>
          <div className="ws__profile">
            <button type="button" className="ws__avatar" aria-label="Change profile photo" disabled={photoBusy} onClick={() => fileRef.current?.click()}>
              <Face person={person} size="large" />
            </button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void pickPhoto(e.target.files?.[0])} />
            {photoBusy ? <p className="muted">Saving photo…</p> : null}
            {photoError ? <p role="alert" className="notice">{photoError}</p> : null}
            {avatarUrl && !photoBusy ? <button type="button" className="btn btn--small" onClick={() => void dropPhoto()}>Remove photo</button> : null}
            <p className="ws__name">{shownName}</p>
            {username ? <p className="ws__user">@{username}</p> : null}
          </div>
          <ul className="ws__rows">
            <li>
              <button type="button" className="ws__row" onClick={() => setSub('iconnecto')}>
                <Icon name="link" />
                <span><strong>Linked iConnecto</strong><small>{link.email ? `Linked as ${link.email}` : 'Not linked. Link your iConnecto account'}</small></span>
              </button>
            </li>
            <li>
              <button type="button" className="ws__row" onClick={() => setSub('privacy')}>
                <Icon name="lock" />
                <span><strong>Privacy</strong><small>Last seen, online status, message requests</small></span>
              </button>
            </li>
            <li>
              <button type="button" className="ws__row" onClick={() => setSub('account')}>
                <Icon name="key" />
                <span><strong>Account</strong><small>Email, sign out</small></span>
              </button>
            </li>
            <li>
              <button type="button" className="ws__row" onClick={() => setSub('support')}>
                <Icon name="link" />
                <span><strong>Remote assistance</strong><small>Help a contact, or get help, with your permission</small></span>
              </button>
            </li>
            <li>
              <button type="button" className="ws__row" onClick={() => setSub('notifications')}>
                <Icon name="bell" />
                <span><strong>Notifications</strong><small>Incoming call alerts</small></span>
              </button>
            </li>
          </ul>
        </>
      ) : null}

      {sub === 'iconnecto' ? <IconnectoLinkCard linkedEmail={link.email} linkedUserId={link.userId} onOpen={onOpenIconnecto} /> : null}

      {sub === 'account' ? (
        <div className="settings">
          <div className="card">
            <p className="card__label">Email</p>
            <p className="card__value">{session.user.email}</p>
          </div>
          <button type="button" className="btn" onClick={() => void disablePushForThisPhone().finally(() => void supabase.auth.signOut())}>Sign out</button>
          <button type="button" className="btn btn--small" onClick={() => setSub('delete')}>Delete my account</button>
        </div>
      ) : null}

      {sub === 'delete' ? <DeleteAccount onDone={() => void disablePushForThisPhone().finally(() => void supabase.auth.signOut({ scope: 'local' }))} /> : null}
      {sub === 'notifications' ? <CallAlerts /> : null}
      {sub === 'support' ? <SupportHub myId={session.user.id} /> : null}
      {sub === 'privacy' ? <PrivacySettingsPage userId={session.user.id} onOpenPolicy={() => setSub('policy')} /> : null}
      {sub === 'policy' ? <iframe className="policy" title="Privacy policy" src="privacy.html" /> : null}

      {sub === 'name' ? (
        <form className="card" onSubmit={(e) => void saveName(e)}>
          <label className="card__small">Name
            <input type="text" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </label>
          {error ? <p role="alert" className="notice">{error}</p> : null}
          <button type="submit" className="btn btn--primary btn--small" disabled={saving || !name.trim()}>{saving ? 'Saving…' : 'Save'}</button>
        </form>
      ) : null}
    </div>
  )
}

function DeleteAccount({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function go(e: FormEvent) {
    e.preventDefault()
    if (busy || word.trim() !== 'DELETE' || !password) return
    setBusy(true)
    setError(null)
    try {
      await deleteMyAccount(password)
      onDone()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }
  return (
    <form className="card" onSubmit={(e) => void go(e)}>
      <p className="card__label">Delete my account</p>
      <p className="card__small">This removes your login, profile, photos, messages and call history from iCell for good. It cannot be undone. Your linked iConnecto account is not touched. Groups you started stay with the other members.</p>
      <label className="card__small">Your password
        <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <label className="card__small">Type DELETE to confirm
        <input type="text" autoCapitalize="characters" autoComplete="off" value={word} onChange={(e) => setWord(e.target.value)} />
      </label>
      {error ? <p role="alert" className="notice">{error}</p> : null}
      <button type="submit" className="btn btn--primary btn--small" disabled={busy || word.trim() !== 'DELETE' || !password}>{busy ? 'Deleting…' : 'Delete forever'}</button>
    </form>
  )
}
