import { useEffect, useState } from 'react'
import { Face } from '@/components/Face'
import { errorMessage, supabase } from '@/lib/supabase'
import { listCallLog, type CallLogEntry } from '@/services/calls'
import { personName, type Person } from '@/services/contacts'

const PERSON_COLS = 'id, username, display_name, avatar_url, badge'

function label(e: CallLogEntry): { text: string; bad: boolean } {
  const r = label0(e)
  return e.kind === 'video' ? { ...r, text: `Video · ${r.text}` } : r
}

function label0(e: CallLogEntry): { text: string; bad: boolean } {
  if (e.status === 'accepted' || e.status === 'ended') {
    const secs = e.started_at && e.ended_at ? Math.max(0, Math.round((new Date(e.ended_at).getTime() - new Date(e.started_at).getTime()) / 1000)) : 0
    return { text: `${e.outgoing ? 'Outgoing' : 'Incoming'}${secs ? ` · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : ''}`, bad: false }
  }
  if (e.status === 'request') return { text: e.outgoing ? 'Outgoing · call request sent' : 'Call request', bad: false }
  if (e.outgoing) return { text: e.status === 'declined' ? 'Outgoing · declined' : e.status === 'failed' ? 'Outgoing · failed' : 'Outgoing · no answer', bad: false }
  return { text: e.status === 'declined' ? 'Incoming · declined' : 'Missed call', bad: e.status !== 'declined' }
}

function when(iso: string): string {
  const d = new Date(iso)
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { day: '2-digit', month: 'short' }) + ', ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** Call history, WhatsApp style. Tap a row to call that person again. */
export function Calls({ myId, onCall, version }: { myId: string; onCall: (p: Person) => void; version: number }) {
  const [log, setLog] = useState<CallLogEntry[] | null>(null)
  const [people, setPeople] = useState<Map<string, Person>>(new Map())
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let off = false
    void (async () => {
      try {
        const rows = await listCallLog(myId)
        const ids = [...new Set(rows.map((r) => r.otherId))]
        const map = new Map<string, Person>()
        if (ids.length) {
          const res = await supabase.from('profiles').select(PERSON_COLS).in('id', ids)
          if (res.error) throw new Error(res.error.message)
          for (const p of (res.data ?? []) as Person[]) map.set(p.id, p)
        }
        if (off) return
        setPeople(map)
        setLog(rows)
        setError(null)
      } catch (e) {
        if (!off) {
          setError(errorMessage(e))
          setLog([])
        }
      }
    })()
    return () => {
      off = true
    }
  }, [myId, version])

  return (
    <div className="wa-list">
      {error ? <p role="alert" className="notice">{error}</p> : null}
      {log === null ? <p className="muted wa-pad">Loading…</p> : null}
      {log !== null && log.length === 0 && !error ? <p className="muted wa-pad">No calls yet. Tap + on the Chats tab, choose a person and tap Call.</p> : null}
      <ul className="wa-rows">
        {(log ?? []).map((e) => {
          const p = people.get(e.otherId) ?? null
          const l = label(e)
          return (
            <li key={e.id}>
              <button type="button" className="wa-row" onClick={() => p && onCall(p)} disabled={!p}>
                <Face person={p} size="large" />
                <span className="wa-row__text">
                  <span className="wa-row__top">
                    <strong className={l.bad ? 'wa-bad' : undefined}>{personName(p)}</strong>
                    <span className="wa-row__time">{when(e.created_at)}</span>
                  </span>
                  <span className="wa-row__bottom">
                    <span className={l.bad ? 'muted wa-row__preview wa-bad' : 'muted wa-row__preview'}>{l.text}</span>
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
