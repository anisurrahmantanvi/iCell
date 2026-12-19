import { useEffect, useState } from 'react'
import { Face } from '@/components/Face'
import { Icon } from '@/components/Icon'
import { errorMessage } from '@/lib/supabase'
import { addContact, listContacts, personName, removeContact, type Person } from '@/services/contacts'

/** Someone's profile, opened from the chat header: photo, name, how to reach them, and whether they are in my contacts. */
export function Profile({ person, route, onBack, onCall }: { person: Person; route: 'icell' | 'iconnecto'; onBack: () => void; onCall: (p: Person) => void }) {
  const [inContacts, setInContacts] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (route !== 'icell') return
    let off = false
    void listContacts().then((l) => !off && setInContacts(l.some((c) => c.person?.id === person.id)), () => !off && setInContacts(null))
    return () => {
      off = true
    }
  }, [route, person.id])

  async function toggle() {
    if (busy || inContacts === null) return
    setBusy(true)
    setError(null)
    try {
      if (inContacts) await removeContact(person.id)
      else await addContact(person.id)
      setInContacts(!inContacts)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wa-pick prof">
      <div className="wa-pick__top">
        <button type="button" className="icon" aria-label="Back" onClick={onBack}><Icon name="back" /></button>
        <strong>Profile</strong>
      </div>
      <div className="prof__hero">
        <Face person={person} size="large" />
        <h2>{personName(person)}</h2>
        <p className="muted">@{person.username}{route === 'iconnecto' ? ' · iConnecto' : ' · iCell'}</p>
      </div>
      {error ? <p role="alert" className="notice">{error}</p> : null}
      <div className="prof__btns">
        <button type="button" className="btn btn--primary" onClick={onBack}>Message</button>
        {route === 'icell' ? <button type="button" className="btn" onClick={() => { onBack(); onCall(person) }}>Call</button> : null}
      </div>
      {route === 'icell' && inContacts !== null ? (
        <div className="card">
          <p className="card__value">{inContacts ? 'In your contacts' : 'Not in your contacts'}</p>
          <p className="card__small">{inContacts ? 'Their calls ring on your phone.' : 'Their calls do not ring. They arrive as call requests.'}</p>
          <button type="button" className="btn btn--small" disabled={busy} onClick={() => void toggle()}>{inContacts ? 'Remove from contacts' : 'Add to contacts'}</button>
        </div>
      ) : null}
      {route === 'iconnecto' ? (
        <div className="card"><p className="card__small">This person is on iConnecto. You chat with them through your linked iConnecto account. Their full profile is in the iConnecto app.</p></div>
      ) : null}
    </div>
  )
}
