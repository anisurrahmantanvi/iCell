import { useCallback, useEffect, useState } from 'react'
import { Face } from '@/components/Face'
import { PreviewLine } from '@/components/AttIcon'
import { Phone } from 'lucide-react'
import { Icon } from '@/components/Icon'
import { errorMessage } from '@/lib/supabase'
import { personName, type Person } from '@/services/contacts'
import { acceptRequest, dismissRequest, listRequests, type MessageRequest } from '@/services/requests'

/** Message requests: people who are not in my contacts and wrote to me. Accept adds them to my contacts; Delete hides the request. */
export function Requests({ onBack, onOpen, onChanged }: { onBack: () => void; onOpen: (p: Person) => void; onChanged: () => void }) {
  const [rows, setRows] = useState<MessageRequest[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setRows(await listRequests())
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
      setRows((r) => r ?? [])
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  async function act(id: string, what: 'accept' | 'delete') {
    if (busy) return
    setBusy(id)
    setError(null)
    try {
      if (what === 'accept') await acceptRequest(id)
      else await dismissRequest(id)
      await reload()
      onChanged()
    } catch (e) {
      const m = errorMessage(e)
      // Already in contacts: just refresh.
      if (m.toLowerCase().includes('already exists')) {
        await reload()
        onChanged()
      } else setError(m)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="wa-pick">
      <div className="wa-pick__top">
        <button type="button" className="icon" aria-label="Back" onClick={onBack}><Icon name="back" /></button>
        <strong>Message requests</strong>
      </div>
      <p className="muted wa-pad">These people are not in your contacts. Their calls do not ring until you accept. Replying also accepts them.</p>
      {error ? <p role="alert" className="notice">{error}</p> : null}
      {rows === null ? <p className="muted wa-pad">Loading…</p> : null}
      {rows !== null && rows.length === 0 ? <p className="muted wa-pad">No requests.</p> : null}
      <ul className="wa-rows">
        {(rows ?? []).map((r) => (
          <li key={r.other_id} className="req">
            <button type="button" className="wa-row" onClick={() => r.person && onOpen(r.person)} disabled={!r.person}>
              <Face person={r.person} size="large" />
              <span className="wa-row__text">
                <span className="wa-row__top"><strong>{personName(r.person)}</strong></span>
                <span className="wa-row__bottom">
                  <span className="muted wa-row__preview">{r.calls > 0 ? <><Phone size={14} aria-hidden /> Tried to call you{r.calls > 1 ? ` (${r.calls}×)` : ''}{r.last_body ? ' · ' : ''}</> : null}<PreviewLine body={r.last_body} /></span>
                  {r.unread > 0 ? <span className="badge">{r.unread}</span> : null}
                </span>
              </span>
            </button>
            <div className="req__btns">
              <button type="button" className="btn btn--primary btn--small" disabled={busy !== null} onClick={() => void act(r.other_id, 'accept')}>Accept</button>
              <button type="button" className="btn btn--small" disabled={busy !== null} onClick={() => void act(r.other_id, 'delete')}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
