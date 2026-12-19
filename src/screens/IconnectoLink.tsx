import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Face } from '@/components/Face'
import { Icon } from '@/components/Icon'
import { ic, linkIconnecto, searchIcPeople, unlinkIconnecto } from '@/lib/iconnecto'
import { errorMessage } from '@/lib/supabase'
import { personName, type Person } from '@/services/contacts'

/** Settings page for the iConnecto link: a clear "what you get" card to link, or the linked account with Open / Unlink. */
export function IconnectoLinkCard({ linkedEmail, linkedUserId, onOpen }: { linkedEmail: string | null; linkedUserId: string | null; onOpen: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [who, setWho] = useState<Person | null>(null)

  useEffect(() => {
    if (!linkedUserId) {
      setWho(null)
      return
    }
    let off = false
    void ic
      .from('profiles')
      .select('id, username, display_name, avatar_url')
      .eq('id', linkedUserId)
      .maybeSingle()
      .then(({ data }) => {
        if (!off && data) setWho({ ...(data as Omit<Person, 'badge'>), badge: null })
      })
    return () => {
      off = true
    }
  }, [linkedUserId])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await linkIconnecto(email, password)
      setPassword('')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (linkedEmail) {
    return (
      <div className="lk">
        <div className="lk__hero lk__hero--on">
          <div className="lk__badge" aria-hidden><Icon name="ic" /></div>
          <span className="lk__pill">● Linked</span>
          <h2>iConnecto is connected</h2>
          <p>Your iConnecto chats are in the iConnecto tab.</p>
        </div>
        <div className="lk__account">
          <Face person={who} size="large" />
          <span className="lk__who">
            <strong>{who ? personName(who) : 'iConnecto account'}</strong>
            <small>{who ? `@${who.username}` : linkedEmail}</small>
            <small>{linkedEmail}</small>
          </span>
        </div>
        <button type="button" className="btn btn--primary lk__btn" onClick={onOpen}>Open iConnecto chats</button>
        <button type="button" className="btn lk__btn" onClick={() => void unlinkIconnecto()}>Unlink this phone</button>
        <p className="lk__note">Unlinking only removes the link on this phone. You stay signed in to the iConnecto app and your iCell account is not touched. Calls to iConnecto people are not available yet.</p>
      </div>
    )
  }
  return (
    <form className="lk" onSubmit={(e) => void submit(e)}>
      <div className="lk__hero">
        <div className="lk__badge" aria-hidden><Icon name="ic" /></div>
        <h2>Link iConnecto</h2>
        <p>Read and send your iConnecto messages right here in iCell.</p>
      </div>
      <ul className="lk__perks">
        <li><span aria-hidden>✓</span> Your iConnecto chats in one extra tab</li>
        <li><span aria-hidden>✓</span> Message iConnecto people from iCell</li>
        <li><span aria-hidden>✓</span> Your iCell account stays separate</li>
      </ul>
      <label className="lk__field">
        <span>iConnecto email</span>
        <input type="email" inputMode="email" placeholder="you@example.com" autoComplete="off" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label className="lk__field">
        <span>iConnecto password</span>
        <span className="lk__pw">
          <input type={show ? 'text' : 'password'} placeholder="Your iConnecto password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <button type="button" className="lk__eye" onClick={() => setShow((v) => !v)}>{show ? 'Hide' : 'Show'}</button>
        </span>
      </label>
      {error ? <p role="alert" className="notice">{error}</p> : null}
      <button type="submit" className="btn btn--primary lk__btn" disabled={busy || !email.trim() || !password}>{busy ? 'Linking…' : 'Link iConnecto'}</button>
      <p className="lk__note">Your password goes straight to iConnecto&apos;s own sign-in. iCell does not keep it; only a sign-in session stays on this phone.</p>
    </form>
  )
}

/** "New chat" list for the iConnecto tab: find an iConnecto person by username or name. */
export function IcPicker({ icId, onPick }: { icId: string; onPick: (p: Person) => void }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Person[]>([])
  const [note, setNote] = useState<string | null>(null)
  const seq = useRef(0)

  useEffect(() => {
    const term = q.trim()
    const mine = ++seq.current
    if (term.length < 2) {
      setResults([])
      return
    }
    const t = window.setTimeout(() => {
      searchIcPeople(term, icId)
        .then((r) => {
          if (seq.current === mine) {
            setResults(r)
            setNote(null)
          }
        })
        .catch((e) => seq.current === mine && setNote(errorMessage(e)))
    }, 300)
    return () => window.clearTimeout(t)
  }, [q, icId])

  return (
    <div className="wa-list">
      <label className="wa-search">
        <span className="sr">Search iConnecto people</span>
        <input type="search" placeholder="Search iConnecto username or name" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      </label>
      {note ? <p role="alert" className="notice">{note}</p> : null}
      {q.trim().length >= 2 && results.length === 0 && !note ? <p className="muted wa-pad">No one found.</p> : null}
      <ul className="wa-rows">
        {results.map((p) => (
          <li key={p.id}>
            <button type="button" className="wa-row" onClick={() => onPick(p)}>
              <Face person={p} size="large" />
              <span className="wa-row__text">
                <span className="wa-row__top"><strong>{personName(p)}</strong></span>
                <span className="wa-row__bottom"><span className="muted">@{p.username}</span></span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
