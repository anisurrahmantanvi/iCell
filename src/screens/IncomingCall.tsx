import { useEffect, useRef, useState } from 'react'
import { Face } from '@/components/Face'
import { RING_WINDOW_MS } from '@/hooks/useCall'
import { startRing, stopRing } from '@/lib/ring'
import { backendFor, type CallRoute } from '@/services/callBackend'
import { personName, type Person } from '@/services/contacts'
import type { CallSession } from '@/types'

interface Incoming {
  call: CallSession
  caller: Person | null
}

/**
 * Listens (one realtime subscription) for calls addressed to the signed-in person and rings with an answer / decline sheet.
 * This sheet rings while iCell is open. When iCell is closed or the phone is locked, a phone push (CallMessagingService) rings instead
 * and tapping it brings the same sheet up through `pushedCallId`.
 */
export function IncomingCall({
  myId,
  route = 'icell',
  busy,
  pushedCallId,
  onAnswer,
}: {
  myId: string
  route?: CallRoute
  busy: boolean
  /** A call whose notification was tapped: show its sheet even though the realtime message was missed. */
  pushedCallId: string | null
  onAnswer: (callId: string) => void
}) {
  const be = backendFor(route)
  const [incoming, setIncoming] = useState<Incoming | null>(null)
  const busyRef = useRef(busy)

  useEffect(() => {
    busyRef.current = busy
  }, [busy])

  useEffect(() => {
    return be.subscribeIncoming(myId, (call) => {
      // Already in a call: tell the caller we are busy instead of ringing.
      if (busyRef.current) {
        void be.setStatus(call.id, 'declined').catch(() => undefined)
        return
      }
      void be.getPeer(call.caller_id)
        .catch(() => null)
        .then((caller) => setIncoming({ call, caller }))
    })
  }, [myId])

  useEffect(() => {
    if (!pushedCallId) return
    let off = false
    void be.getCall(pushedCallId)
      .then(async (call) => {
        if (off || !call || call.callee_id !== myId || call.status !== 'ringing') return
        if (Date.now() - new Date(call.created_at).getTime() > RING_WINDOW_MS) return
        const caller = await be.getPeer(call.caller_id).catch(() => null)
        if (!off) setIncoming({ call, caller })
      })
      .catch(() => undefined)
    return () => {
      off = true
    }
  }, [pushedCallId, myId])

  const callId = incoming?.call.id ?? null

  // Ring, and stop when the caller hangs up first or nobody answers in time.
  useEffect(() => {
    if (!callId) return
    const off = be.subscribeStatus(callId, (c) => {
      if (c.status !== 'ringing') setIncoming(null)
    })
    const t = window.setTimeout(() => setIncoming(null), RING_WINDOW_MS)
    startRing()
    return () => {
      off()
      window.clearTimeout(t)
      stopRing()
    }
  }, [callId])

  if (!incoming) return null
  const name = personName(incoming.caller)

  return (
    <div className="incoming" role="alertdialog" aria-label={`Incoming call from ${name}`}>
      <div className="call__who">
        <Face person={incoming.caller} size="large" />
        <h1>{name}</h1>
        <p className="call__status">{incoming.call.kind === 'video' ? 'Incoming video call…' : 'Incoming voice call…'}</p>
      </div>
      <div className="call__actions">
        <button
          type="button"
          className="round round--end"
          onClick={() => {
            const id = incoming.call.id
            setIncoming(null)
            void be.setStatus(id, 'declined').catch(() => undefined)
          }}
        >
          Decline
        </button>
        <button
          type="button"
          className="round round--accept"
          onClick={() => {
            const id = incoming.call.id
            setIncoming(null)
            onAnswer(id)
          }}
        >
          Answer
        </button>
      </div>
    </div>
  )
}
