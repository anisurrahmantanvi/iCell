import { useRef, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Face } from '@/components/Face'
import { Icon } from '@/components/Icon'
import { User, Lock, ShieldCheck, Ban, Bell, Phone, Palette, Globe, Database, CircleHelp, Info, ChevronRight, Camera, Pencil, BadgeCheck, type LucideIcon } from 'lucide-react'
import { BlockedContacts } from './BlockedContacts'
import { disablePushForThisPhone } from '@/lib/push'
import { errorMessage, supabase } from '@/lib/supabase'
import type { IcLink } from '@/lib/iconnecto'
import { removeProfilePhoto, setProfilePhoto } from '@/services/avatar'
import { deleteMyAccount } from '@/services/account'
import { useBackLayer } from '@/lib/backstack'
import { CallAlerts } from './CallAlerts'
import { PrivacySettingsPage } from './PrivacySettings'
import { IconnectoLinkCard } from './IconnectoLink'

type Sub = 'iconnecto' | 'account' | 'delete' | 'notifications' | 'name' | 'privacy' | 'policy' | 'blocked' | 'personal' | 'username' | 'email' | 'icellid' | 'password' | 'sessions' | 'privlast' | 'privreq' | 'blockedlist' | 'callalerts' | 'calling' | 'callperms' | null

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
  const up = () => setSub(sub === 'name' || sub === 'username' || sub === 'email' || sub === 'icellid' ? 'personal' : sub === 'password' || sub === 'sessions' || sub === 'delete' ? 'account' : sub === 'privlast' || sub === 'privreq' ? 'privacy' : sub === 'blockedlist' ? 'blocked' : sub === 'callalerts' ? 'notifications' : sub === 'callperms' ? 'calling' : null)
  useBackLayer(sub !== null, up)
  const [copied, setCopied] = useState(false)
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

  const title = sub === 'iconnecto' ? 'Linked iConnecto' : sub === 'account' ? 'Account security' : sub === 'password' ? 'Change password' : sub === 'sessions' ? 'Active sessions' : sub === 'delete' ? 'Delete account' : sub === 'notifications' ? 'Notifications' : sub === 'callalerts' ? 'Incoming call alerts' : sub === 'calling' ? 'Calling preferences' : sub === 'callperms' ? 'Call permissions' : sub === 'privacy' ? 'Privacy settings' : sub === 'privlast' ? 'Last seen & online status' : sub === 'privreq' ? 'Message requests' : sub === 'blockedlist' ? 'Blocked users' : sub === 'policy' ? 'About iCell' : sub === 'blocked' ? 'Blocked contacts' : sub === 'personal' ? 'Personal information' : sub === 'name' ? 'Full name' : sub === 'username' ? 'Username' : sub === 'email' ? 'Email address' : sub === 'icellid' ? 'iCell ID' : 'Profile & Settings'

  return (
    <div className="ws">
      <header className="ws__bar">
        <button type="button" className="icon" aria-label="Back" onClick={() => (sub ? up() : onBack())}><Icon name="back" /></button>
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
              <span className="ws__cam"><Camera size={16} aria-hidden /></span>
            </button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void pickPhoto(e.target.files?.[0])} />
            {photoBusy ? <p className="muted">Saving photo…</p> : null}
            {photoError ? <p role="alert" className="notice">{photoError}</p> : null}
            {avatarUrl && !photoBusy ? <button type="button" className="btn btn--small" onClick={() => void dropPhoto()}>Remove photo</button> : null}
            <p className="ws__name">{shownName}{link.email ? <BadgeCheck className="ws__tick" size={22} aria-label="Linked to iConnecto" /> : null}</p>
            {username ? <p className="ws__user">@{username}</p> : null}
            <button type="button" className="btn btn--small ws__edit" onClick={() => { setName(displayName ?? ''); setSub('name') }}>Edit profile <Pencil size={14} aria-hidden /></button>
          </div>

          <h3 className="ws__h">Connected account</h3>
          <div className="ws__card">
            <button type="button" className="ws__item" onClick={() => setSub('iconnecto')}>
              <span className="ws__ic ws__ic--ic">iC</span>
              <span className="ws__txt"><strong>Linked iConnecto</strong><small>{link.email ?? 'Not linked yet'}</small></span>
              <em className={link.email ? 'ws__state ws__state--on' : 'ws__state'}>{link.email ? 'Connected' : 'Link'}</em>
              <ChevronRight size={18} aria-hidden />
            </button>
          </div>

          <h3 className="ws__h">Account &amp; identity</h3>
          <div className="ws__card">
            <Item icon={User} title="Personal information" sub="Name, username and profile details" onClick={() => setSub('personal')} />
            <Item icon={Lock} title="Account security" sub="Email, sign out and delete account" onClick={() => setSub('account')} />
          </div>

          <h3 className="ws__h">Privacy &amp; security</h3>
          <div className="ws__card">
            <Item icon={ShieldCheck} title="Privacy settings" sub="Last seen, online status, message requests" onClick={() => setSub('privacy')} />
            <Item icon={Ban} title="Blocked contacts" sub="Manage blocked users" onClick={() => setSub('blocked')} />
          </div>

          <h3 className="ws__h">Communication</h3>
          <div className="ws__card">
            <Item icon={Bell} title="Notifications" sub="Messages and incoming call alerts" onClick={() => setSub('notifications')} />
            <Item icon={Phone} title="Calling preferences" sub="Voice and video call settings" onClick={() => setSub('calling')} />
          </div>

          <h3 className="ws__h">App preferences</h3>
          <div className="ws__card">
            <Item icon={Palette} title="Appearance" sub="Light, dark and system theme" soon />
            <Item icon={Globe} title="Language" sub="App language" soon />
            <Item icon={Database} title="Storage &amp; data" sub="Storage usage and data saver" soon />
          </div>

          <h3 className="ws__h">Support</h3>
          <div className="ws__card">
            <Item icon={CircleHelp} title="Help &amp; support" sub="FAQs and contact support" soon />
            <Item icon={Info} title="About iCell" sub="Privacy policy and legal information" onClick={() => setSub('policy')} />
          </div>
          <p className="ws__foot">iCell</p>
        </>
      ) : null}

      {sub === 'iconnecto' ? <IconnectoLinkCard linkedEmail={link.email} linkedUserId={link.userId} onOpen={onOpenIconnecto} /> : null}

      {sub === 'account' ? (
        <>
          <p className="muted">Manage your iCell account security.</p>
          <div className="pi">
            <div className="pi__row"><span>Change password</span><button type="button" className="btn btn--small" onClick={() => setSub('password')}>Manage</button></div>
            <div className="pi__row"><span>Active sessions</span><button type="button" className="btn btn--small" onClick={() => setSub('sessions')}>Manage</button></div>
            <div className="pi__row pi__row--soon"><span>Two-step verification</span><em className="ws__state">Coming soon</em></div>
          </div>
          <div className="settings" style={{ marginTop: 20 }}>
            <button type="button" className="btn" onClick={() => void disablePushForThisPhone().finally(() => void supabase.auth.signOut())}>Sign out</button>
            <button type="button" className="btn btn--small" onClick={() => setSub('delete')}>Delete my account</button>
          </div>
        </>
      ) : null}
      {sub === 'password' ? <ChangePassword email={session.user.email ?? ''} /> : null}
      {sub === 'sessions' ? <ActiveSessions /> : null}

      {sub === 'delete' ? <DeleteAccount onDone={() => void disablePushForThisPhone().finally(() => void supabase.auth.signOut({ scope: 'local' }))} /> : null}
      {sub === 'notifications' ? (
        <>
          <p className="muted">Manage your iCell notifications.</p>
          <div className="pi">
            <div className="pi__row pi__row--soon"><span>Message notifications</span><em className="ws__state">Coming soon</em></div>
            <div className="pi__row"><span>Incoming call alerts</span><button type="button" className="btn btn--small" onClick={() => setSub('callalerts')}>Manage</button></div>
            <div className="pi__row pi__row--soon"><span>Missed call alerts</span><em className="ws__state">Coming soon</em></div>
          </div>
        </>
      ) : null}
      {sub === 'callalerts' ? <CallAlerts /> : null}
      {sub === 'calling' ? (
        <>
          <p className="muted">Manage your iCell calls.</p>
          <div className="pi">
            <div className="pi__row pi__row--soon"><span>Voice call settings</span><em className="ws__state">Coming soon</em></div>
            <div className="pi__row pi__row--soon"><span>Video call settings</span><em className="ws__state">Coming soon</em></div>
            <div className="pi__row"><span>Call permissions</span><button type="button" className="btn btn--small" onClick={() => setSub('callperms')}>Manage</button></div>
          </div>
        </>
      ) : null}
      {sub === 'callperms' ? (
        <div className="card">
          <p className="card__value">Microphone and camera</p>
          <p className="card__small">iCell asks Android for the microphone when you place or answer a call, and for the camera on video calls. To change this later, open Android Settings → Apps → iCell → Permissions.</p>
        </div>
      ) : null}
      {sub === 'personal' ? (
        <>
          <p className="muted">Manage your iCell account details.</p>
          <div className="pi">
            <div className="pi__row"><span>Full name</span><button type="button" className="btn btn--small" onClick={() => { setName(displayName ?? ''); setSub('name') }}>Manage</button></div>
            <div className="pi__row"><span>Username</span><button type="button" className="btn btn--small" onClick={() => setSub('username')}>Manage</button></div>
            <div className="pi__row"><span>Email address</span><button type="button" className="btn btn--small" onClick={() => setSub('email')}>Manage</button></div>
            <div className="pi__row pi__row--soon"><span>Phone number</span><em className="ws__state">Coming soon</em></div>
            <div className="pi__row"><span>iCell ID</span><button type="button" className="btn btn--small" onClick={() => setSub('icellid')}>Manage</button></div>
          </div>
        </>
      ) : null}
      {sub === 'username' ? (
        <div className="card">
          <p className="card__label">Your username</p>
          <p className="card__value">{username ? `@${username}` : '—'}</p>
          <p className="card__small">People find you with this name. Changing it is not available yet.</p>
        </div>
      ) : null}
      {sub === 'email' ? (
        <div className="card">
          <p className="card__label">Email</p>
          <p className="card__value">{session.user.email}</p>
          <p className="card__small">This is the email you sign in with. Changing it is not available yet.</p>
        </div>
      ) : null}
      {sub === 'icellid' ? (
        <div className="card">
          <p className="card__label">Your iCell ID</p>
          <p className="card__value" style={{ wordBreak: 'break-all' }}>{session.user.id}</p>
          <p className="card__small">Your unique account ID. Share it only if support asks for it.</p>
          <button type="button" className="btn btn--small" onClick={() => { void navigator.clipboard?.writeText(session.user.id).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => undefined) }}>{copied ? 'Copied' : 'Copy ID'}</button>
        </div>
      ) : null}
      {sub === 'blocked' ? (
        <>
          <p className="muted">Manage people you blocked.</p>
          <div className="pi"><div className="pi__row"><span>Blocked users</span><button type="button" className="btn btn--small" onClick={() => setSub('blockedlist')}>Manage</button></div></div>
        </>
      ) : null}
      {sub === 'blockedlist' ? <BlockedContacts /> : null}
      {sub === 'privacy' ? (
        <>
          <p className="muted">Manage your iCell privacy.</p>
          <div className="pi">
            <div className="pi__row"><span>Last seen &amp; online status</span><button type="button" className="btn btn--small" onClick={() => setSub('privlast')}>Manage</button></div>
            <div className="pi__row pi__row--soon"><span>Profile visibility</span><em className="ws__state">Coming soon</em></div>
            <div className="pi__row"><span>Message requests</span><button type="button" className="btn btn--small" onClick={() => setSub('privreq')}>Manage</button></div>
            <div className="pi__row pi__row--soon"><span>Call privacy</span><em className="ws__state">Coming soon</em></div>
          </div>
        </>
      ) : null}
      {sub === 'privlast' ? <PrivacySettingsPage userId={session.user.id} part="last" /> : null}
      {sub === 'privreq' ? <PrivacySettingsPage userId={session.user.id} part="requests" /> : null}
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

function Item({ icon: I, title, sub, onClick, soon }: { icon: LucideIcon; title: string; sub: string; onClick?: () => void; soon?: boolean }) {
  return (
    <button type="button" className="ws__item" disabled={soon} onClick={onClick}>
      <span className="ws__ic"><I size={20} aria-hidden /></span>
      <span className="ws__txt"><strong>{title}</strong><small>{sub}</small></span>
      {soon ? <em className="ws__state">Coming soon</em> : <ChevronRight size={18} aria-hidden />}
    </button>
  )
}

function ChangePassword({ email }: { email: string }) {
  const [cur, setCur] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const bad = pw.length < 8 || pw !== pw2 || !cur
  async function go(e: FormEvent) {
    e.preventDefault()
    if (busy || bad) return
    setBusy(true)
    setMsg(null)
    const chk = await supabase.auth.signInWithPassword({ email, password: cur })
    if (chk.error) { setMsg({ ok: false, text: 'Your current password is not correct.' }); setBusy(false); return }
    const up = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (up.error) { setMsg({ ok: false, text: errorMessage(up.error) }); return }
    setCur(''); setPw(''); setPw2('')
    setMsg({ ok: true, text: 'Password changed.' })
  }
  return (
    <form className="card" onSubmit={(e) => void go(e)}>
      <label className="card__small">Current password
        <input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
      </label>
      <label className="card__small">New password (at least 8 characters)
        <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      </label>
      <label className="card__small">Repeat new password
        <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
      </label>
      {pw2 && pw !== pw2 ? <p role="alert" className="notice">The two new passwords are different.</p> : null}
      {msg ? <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'muted' : 'notice'}>{msg.text}</p> : null}
      <button type="submit" className="btn btn--primary btn--small" disabled={busy || bad}>{busy ? 'Saving…' : 'Change password'}</button>
    </form>
  )
}

function ActiveSessions() {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function out() {
    setBusy(true)
    setMsg(null)
    const { error } = await supabase.auth.signOut({ scope: 'others' })
    setBusy(false)
    setMsg(error ? { ok: false, text: errorMessage(error) } : { ok: true, text: 'Signed out of all your other devices. This phone stays signed in.' })
  }
  return (
    <div className="card">
      <p className="card__label">Other devices</p>
      <p className="card__small">If you signed in on a phone or browser you no longer use, sign it out here. This phone stays signed in.</p>
      {msg ? <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'muted' : 'notice'}>{msg.text}</p> : null}
      <button type="button" className="btn btn--small" disabled={busy} onClick={() => void out()}>{busy ? 'Signing out…' : 'Sign out other devices'}</button>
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
