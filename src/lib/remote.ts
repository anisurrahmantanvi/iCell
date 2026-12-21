import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export interface RemoteStatus { accessibility: boolean; sdk: number; model: string; android: string }
export interface CaptureOpts { fps: number; width: number; quality: number }
export interface FrameEvent { data: string; w: number; h: number }

interface RemoteSupportPlugin {
  status(): Promise<RemoteStatus>
  openAccessibilitySettings(): Promise<void>
  startCapture(o: CaptureOpts): Promise<void>
  setCapture(o: CaptureOpts): Promise<void>
  stopCapture(): Promise<void>
  /** Allows remote touch / typing until the given time (epoch ms). Anything else is refused by the phone itself. */
  arm(o: { control: boolean; type: boolean; untilMs: number }): Promise<void>
  disarm(): Promise<void>
  tap(o: { x: number; y: number }): Promise<void>
  swipe(o: { x1: number; y1: number; x2: number; y2: number; ms: number }): Promise<void>
  text(o: { value: string }): Promise<void>
  nav(o: { action: 'back' | 'home' | 'recents' }): Promise<void>
  addListener(ev: 'frame', cb: (f: FrameEvent) => void): Promise<PluginListenerHandle>
  addListener(ev: 'stopped', cb: (e: { reason: string }) => void): Promise<PluginListenerHandle>
}

/** Native part written for iCell (mobile/RemoteSupportPlugin.java). Only exists inside the Android app. */
export const RemoteSupport = registerPlugin<RemoteSupportPlugin>('RemoteSupport')
export const canShareScreen = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('RemoteSupport')
