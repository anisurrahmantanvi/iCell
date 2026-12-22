import { useEffect } from 'react'
import { Phone } from 'lucide-react'
import { useCall } from '@/hooks/useCall'
import { CallSetup, isNative } from '@/lib/native'
import { personName, type Person } from '@/services/contacts'
import { backendFor, type CallRoute } from '@/services/callBackend'
import { CallScreen, duration } from './CallScreen'

/**
 * One call from start to finish. Mounted for as long as the call lasts, even when the person goes to the chats
 * (the call screen is then hidden and a "Return to call" bar shows), so leaving the screen does not end the call.
 */
export function ActiveCall({ callId, myId, route = 'icell', minimized, onMinimize, onRestore, onClose, onHelp }: {
  callId: string
  myId: string
  route?: CallRoute
  minimized: boolean
  onMinimize: () => void
  onRestore: () => void
  onClose: () => void
  onHelp?: (peer: Person) => Promise<void>
}) {
  const api = useCall({ callId, myId, backend: backendFor(route) })

  // While connected, keep iCell alive if the person opens another app (shows a "call in progress" notification).
  const connected = api.phase === 'connected'
  useEffect(() => {
    if (!connected || !isNative()) return
    void CallSetup.keepAlive({ on: true, video: api.isVideo }).catch(() => undefined)
    return () => { void CallSetup.keepAlive({ on: false }).catch(() => undefined) }
  }, [connected, api.isVideo])

  // A finished call that is only minimized should not leave a bar behind.
  const ended = api.phase === 'ended' || api.phase === 'error'
  useEffect(() => {
    if (ended && minimized) onRestore()
  }, [ended, minimized, onRestore])

  return (
    <>
      <div style={{ display: minimized ? 'none' : 'block' }}>
        <CallScreen api={api} onClose={onClose} onHelp={onHelp} onMinimize={onMinimize} />
      </div>
      {minimized ? (
        <button type="button" className="cs__pill" onClick={onRestore}>
          <Phone size={16} aria-hidden /> Tap to return to the call with {personName(api.peer)}{connected ? ` · ${duration(api.seconds)}` : ''}
        </button>
      ) : null}
    </>
  )
}
