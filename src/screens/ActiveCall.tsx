import { useCall } from '@/hooks/useCall'
import type { Person } from '@/services/contacts'
import { CallScreen } from './CallScreen'

/** One call from start to finish. Mounted only while a call is open, so leaving it ends the call. */
export function ActiveCall({ callId, myId, onClose, onHelp }: { callId: string; myId: string; onClose: () => void; onHelp?: (peer: Person) => Promise<void> }) {
  const api = useCall({ callId, myId })
  return <CallScreen api={api} onClose={onClose} onHelp={onHelp} />
}
