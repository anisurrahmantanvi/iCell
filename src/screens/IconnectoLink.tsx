import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Face } from '@/components/Face'
import { linkIconnecto, searchIcPeople, unlinkIconnecto } from '@/lib/iconnecto'
import { errorMessage } from '@/lib/supabase'
import { personName, type Person } from '@/services/contacts'

/** Settings card: link / unlink the person's own iConnecto account. The password goes straight to iConnecto's login, nowhere else. */
export function IconnectoLinkCard({ linkedEmail }: { linkedEmail: string | null }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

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
      <div className="card">
        <p className="card__value">iConnecto</p>
        <p className="card__small">Linked as {linkedEmail}. Your iConnecto chats are in the iConnecto tab. Calls to iConnecto people are not available yet.</p>
        <button type="button" className="btn btn--small" onClick={() => void unlinkIconnecto()}>Unlink iConnecto</button>
      </div>
    )
  }
  return (
    <form className="card" onSubmit={(e) => void submit(e)}>
      <p className="card__value">Link iConnecto</p>
      <p className="card__small">Sign in with your iConnecto email and password to read and send iConnecto messages here. This does not change your iCell account.</p>
      <label className="card__small">iConnecto email
        <input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label className="card__small">iConnecto password
        <input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </label>
      {error ? <p role="alert" className="notice">{error}</p> : null}
      <button type="submit" className="btn btn--primary btn--small" disabled={busy || !email.trim() || !password}>{busy ? 'Linking…' : 'Link iConnecto'}</button>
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
