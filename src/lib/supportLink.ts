import { fetchSupportSignals, sendSupportSignal, subscribeSupportSignals, type SupportSignal } from '@/services/support'

export type LinkState = 'connecting' | 'connected' | 'failed' | 'closed'
export interface LinkHandlers {
  onState: (s: LinkState) => void
  /** JSON messages (touch, text, permissions, clipboard, pings...). */
  onCtl: (m: Record<string, unknown>) => void
  /** One JPEG picture of the owner's screen. */
  onFrame: (buf: ArrayBuffer) => void
  /** File messages: JSON text for start/end/answers, binary for the pieces. */
  onFile: (m: string | ArrayBuffer) => void
  onBye: () => void
}
export interface LinkStats { state: string; rttMs: number | null; route: 'direct' | 'relay' | 'unknown'; bytesIn: number }

/**
 * Direct phone-to-phone link for one support session (WebRTC data channels only; voice/video use a normal iCell call).
 * The owner's phone makes the offer. Signals travel through the support_signals table, which only the two people
 * in the session can read, and only while the session is open.
 */
export class SupportLink {
  private pc: RTCPeerConnection | null = null
  private ctl: RTCDataChannel | null = null
  private scr: RTCDataChannel | null = null
  private file: RTCDataChannel | null = null
  private seen = new Set<number>()
  private pendingIce: RTCIceCandidateInit[] = []
  private remoteSet = false
  private off: (() => void) | null = null
  private closed = false

  constructor(private readonly sessionId: string, private readonly myId: string, private readonly role: 'owner' | 'helper', private readonly ice: RTCIceServer[], private readonly h: LinkHandlers) {}

  async start(): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') throw new Error('This device cannot make a direct connection.')
    const pc = new RTCPeerConnection({ iceServers: this.ice })
    this.pc = pc
    pc.onicecandidate = (e) => { if (e.candidate) void sendSupportSignal(this.sessionId, 'ice', e.candidate.toJSON() as Record<string, unknown>).catch(() => undefined) }
    pc.onconnectionstatechange = () => {
      if (this.closed) return
      const s = pc.connectionState
      if (s === 'connected') this.h.onState('connected')
      else if (s === 'failed') this.h.onState('failed')
      else if (s === 'closed') this.h.onState('closed')
      else this.h.onState('connecting')
    }
    if (this.role === 'owner') {
      this.wire(pc.createDataChannel('ctl'), 'ctl')
      this.wire(pc.createDataChannel('scr'), 'scr')
      this.wire(pc.createDataChannel('file'), 'file')
    } else {
      pc.ondatachannel = (e) => this.wire(e.channel, e.channel.label as 'ctl' | 'scr' | 'file')
    }
    this.h.onState('connecting')
    this.off = subscribeSupportSignals(this.sessionId, (s) => void this.onSignal(s))
    for (const s of await fetchSupportSignals(this.sessionId)) await this.onSignal(s)
    if (this.role === 'owner' && !this.closed) {
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      await sendSupportSignal(this.sessionId, 'offer', { type: offer.type, sdp: offer.sdp })
    }
  }

  private wire(ch: RTCDataChannel, kind: 'ctl' | 'scr' | 'file'): void {
    ch.binaryType = 'arraybuffer'
    if (kind === 'ctl') {
      this.ctl = ch
      ch.onmessage = (e) => { try { this.h.onCtl(JSON.parse(String(e.data)) as Record<string, unknown>) } catch { /* ignore */ } }
    } else if (kind === 'scr') {
      this.scr = ch
      ch.onmessage = (e) => { if (e.data instanceof ArrayBuffer) this.h.onFrame(e.data) }
    } else {
      this.file = ch
      ch.onmessage = (e) => this.h.onFile(e.data as string | ArrayBuffer)
    }
  }

  private async onSignal(s: SupportSignal): Promise<void> {
    if (this.closed || this.seen.has(s.id)) return
    this.seen.add(s.id)
    if (s.kind === 'bye') { this.h.onBye(); return }
    if (s.sender_id === this.myId) return
    const pc = this.pc
    if (!pc) return
    try {
      if (s.kind === 'offer' && this.role === 'helper') {
        await pc.setRemoteDescription(s.payload as unknown as RTCSessionDescriptionInit)
        this.remoteSet = true
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        await sendSupportSignal(this.sessionId, 'answer', { type: answer.type, sdp: answer.sdp })
        await this.flush()
      } else if (s.kind === 'answer' && this.role === 'owner') {
        if (pc.signalingState !== 'have-local-offer') return
        await pc.setRemoteDescription(s.payload as unknown as RTCSessionDescriptionInit)
        this.remoteSet = true
        await this.flush()
      } else if (s.kind === 'ice') {
        const c = s.payload as unknown as RTCIceCandidateInit
        if (this.remoteSet) await pc.addIceCandidate(c).catch(() => undefined)
        else this.pendingIce.push(c)
      }
    } catch {
      this.h.onState('failed')
    }
  }

  private async flush(): Promise<void> {
    const q = this.pendingIce.splice(0)
    for (const c of q) await this.pc?.addIceCandidate(c).catch(() => undefined)
  }

  sendCtl(m: Record<string, unknown>): boolean {
    if (this.ctl?.readyState !== 'open') return false
    this.ctl.send(JSON.stringify(m))
    return true
  }
  /** Returns false (and drops the picture) when the connection is busy, so the screen never lags behind. */
  sendFrame(buf: ArrayBuffer): boolean {
    const c = this.scr
    if (!c || c.readyState !== 'open' || c.bufferedAmount > 300_000 || buf.byteLength > 240_000) return false
    c.send(buf)
    return true
  }
  async sendFile(m: string | ArrayBuffer): Promise<void> {
    const c = this.file
    if (!c || c.readyState !== 'open') throw new Error('Not connected.')
    while (c.bufferedAmount > 512_000) await new Promise((r) => setTimeout(r, 40))
    if (typeof m === 'string') c.send(m)
    else c.send(m)
  }
  ready(): boolean { return this.ctl?.readyState === 'open' }

  async stats(): Promise<LinkStats> {
    const pc = this.pc
    if (!pc) return { state: 'closed', rttMs: null, route: 'unknown', bytesIn: 0 }
    let rtt: number | null = null
    let route: LinkStats['route'] = 'unknown'
    let bytesIn = 0
    try {
      const rep = await pc.getStats()
      const byId = new Map<string, Record<string, unknown>>()
      rep.forEach((v) => byId.set(String((v as { id: string }).id), v as unknown as Record<string, unknown>))
      rep.forEach((v) => {
        const r = v as unknown as Record<string, unknown>
        if (r.type === 'candidate-pair' && (r.nominated || r.state === 'succeeded') && typeof r.currentRoundTripTime === 'number') {
          rtt = Math.round((r.currentRoundTripTime as number) * 1000)
          bytesIn = Number(r.bytesReceived ?? 0)
          const local = byId.get(String(r.localCandidateId))
          const remote = byId.get(String(r.remoteCandidateId))
          const t = `${local?.candidateType ?? ''}${remote?.candidateType ?? ''}`
          route = t.includes('relay') ? 'relay' : t ? 'direct' : 'unknown'
        }
      })
    } catch { /* ignore */ }
    return { state: pc.connectionState, rttMs: rtt, route, bytesIn }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.off?.()
    for (const c of [this.ctl, this.scr, this.file]) { try { c?.close() } catch { /* ignore */ } }
    this.pc?.close()
    this.pc = null
    this.h.onState('closed')
  }
}
