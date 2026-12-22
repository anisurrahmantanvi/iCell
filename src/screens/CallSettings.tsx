import { useState } from 'react'
import { getCallPrefs, saveCallPrefs, type CallPrefs } from '@/lib/callPrefs'
import { useI18n } from '@/lib/i18n'

function Switch({ title, hint, on, onChange }: { title: string; hint: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="ws__row pv__switch" onClick={() => onChange(!on)}>
      <span><strong>{title}</strong><small>{hint}</small></span>
      <span className={on ? 'sw sw--on' : 'sw'} aria-hidden><i /></span>
    </button>
  )
}

/** Voice and video call settings. They are kept on this phone and used from the next call. */
export function CallSettings({ part }: { part: 'voice' | 'video' }) {
  const { t } = useI18n()
  const [p, setP] = useState<CallPrefs>(getCallPrefs())
  function change(next: CallPrefs) {
    setP(next)
    saveCallPrefs(next)
  }
  if (part === 'voice') {
    return (
      <div className="settings">
        <Switch title={t('Start voice calls on the loudspeaker')} hint={t('Off: the sound comes from the ear speaker.')} on={p.voiceSpeaker} onChange={(v) => change({ ...p, voiceSpeaker: v })} />
        <Switch title={t('Noise suppression')} hint={t('Cuts background noise on your side.')} on={p.noise} onChange={(v) => change({ ...p, noise: v })} />
        <Switch title={t('Echo cancellation')} hint={t('Stops the other person hearing themselves.')} on={p.echo} onChange={(v) => change({ ...p, echo: v })} />
        <p className="card__small">{t('Changes apply from your next call.')}</p>
      </div>
    )
  }
  const opts: Array<{ v: CallPrefs['quality']; label: string }> = [
    { v: 'saver', label: t('Data saver (small picture)') },
    { v: 'standard', label: t('Standard') },
    { v: 'high', label: t('High (uses more data)') },
  ]
  return (
    <div className="settings">
      <Switch title={t('Start video calls on the loudspeaker')} hint={t('Off: the sound comes from the ear speaker.')} on={p.videoSpeaker} onChange={(v) => change({ ...p, videoSpeaker: v })} />
      <Switch title={t('Start with the front camera')} hint={t('Off: starts with the back camera.')} on={p.frontCamera} onChange={(v) => change({ ...p, frontCamera: v })} />
      <fieldset className="pv">
        <legend>{t('Picture quality')}</legend>
        <p className="pv__hint">{t('Your phone may give a size close to this.')}</p>
        {opts.map((o) => (
          <label key={o.v} className="pv__opt">
            <input type="radio" name="vq" checked={p.quality === o.v} onChange={() => change({ ...p, quality: o.v })} />
            <span>{o.label}</span>
          </label>
        ))}
      </fieldset>
      <p className="card__small">{t('Changes apply from your next call.')}</p>
    </div>
  )
}
