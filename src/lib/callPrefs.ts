export interface CallPrefs {
  voiceSpeaker: boolean
  noise: boolean
  echo: boolean
  videoSpeaker: boolean
  frontCamera: boolean
  quality: 'saver' | 'standard' | 'high'
}
const KEY = 'icell.callPrefs'
export const DEFAULT_CALL_PREFS: CallPrefs = { voiceSpeaker: false, noise: true, echo: true, videoSpeaker: true, frontCamera: true, quality: 'standard' }

export function getCallPrefs(): CallPrefs {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? { ...DEFAULT_CALL_PREFS, ...(JSON.parse(raw) as Partial<CallPrefs>) } : DEFAULT_CALL_PREFS
  } catch {
    return DEFAULT_CALL_PREFS
  }
}

export function saveCallPrefs(p: CallPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    /* lasts until the app closes */
  }
}

/** Camera size the phone is asked for. These are wishes: the phone may give something close. */
export function videoSize(q: CallPrefs['quality']): { width: number; height: number; frameRate: number } {
  return q === 'saver' ? { width: 320, height: 240, frameRate: 15 } : q === 'high' ? { width: 1280, height: 720, frameRate: 30 } : { width: 640, height: 480, frameRate: 24 }
}
