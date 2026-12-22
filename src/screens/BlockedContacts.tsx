import { useEffect, useState } from 'react'
import { Face } from '@/components/Face'
import { errorMessage, supabase } from '@/lib/supabase'
import { unblockPerson } from '@/services/blocks'

type P = { id: string; username: string; display_name: string | null; avatar_url: string | null; badge: null }

/** People I blocked, with an Unblock button. */
export function BlockedContacts() {
  const [list, setList] = useState<P[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      const b = await supabase.from('blocks').select('blocked_id')
      if (!alive) return
      if (b.error) { setError(b.error.message); setList([]); return }
      const ids = (b.data ?? []).map((r) => r.blocked_id as string)
      if (ids.length === 0) { setList([]); return }
      const p = await supabase.from('profiles').select('id, username, display_name, avatar_url').in('id', ids)
      if (!alive) return
      if (p.error) { setError(p.error.message); setList([]); return }
      setList((p.data ?? []).map((x) => ({ ...(x as Omit<P, 'badge'>), badge: null })))
    })()
    return () => { alive = false }
  }, [])

  async function undo(id: string) {
    setBusyId(id)
    setError(null)
    try {
      await unblockPerson(id)
      setList((l) => (l ?? []).filter((x) => x.id !== id))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusyId(null)
    }
  }

  if (list === null) return <p className="muted">Loading…</p>
  return (
    <div className="settings">
      {error ? <p role="alert" className="notice">{error}</p> : null}
      {list.length === 0 ? <p className="muted">You have not blocked anyone.</p> : null}
      {list.map((p) => (
        <div key={p.id} className="row">
          <Face person={p} size="small" />
          <span style={{ flex: 1 }}><strong>{p.display_name || p.username}</strong><br /><small className="muted">@{p.username}</small></span>
          <button type="button" className="btn btn--small" disabled={busyId === p.id} onClick={() => void undo(p.id)}>{busyId === p.id ? '…' : 'Unblock'}</button>
        </div>
      ))}
    </div>
  )
}
