import { useEffect, useRef } from 'react'

/**
 * Phone Back button support. Every "deeper" screen (an open chat, the menu, Settings, a group...) keeps one browser-history entry
 * while it is showing. Back then closes the top-most screen instead of leaving the app; with nothing open, Back leaves the app as usual.
 * History changes are done one at a time (a "back" finishes before the next "push"), because the browser applies them asynchronously.
 */
interface Layer {
  id: number
  close: () => void
}
const stack: Layer[] = []
let seq = 0
let listening = false

const queue: Array<() => Promise<void> | void> = []
let busy = false
let pendingBack: (() => void) | null = null

function pump() {
  if (busy) return
  const job = queue.shift()
  if (!job) return
  busy = true
  void Promise.resolve(job()).finally(() => {
    busy = false
    pump()
  })
}
function enqueue(job: () => Promise<void> | void) {
  queue.push(job)
  pump()
}

function onPop() {
  if (pendingBack) {
    const done = pendingBack
    pendingBack = null
    done() // this was our own history.back(), not the person pressing Back
    return
  }
  const top = stack.pop()
  top?.close()
}

function ensureListener() {
  if (listening || typeof window === 'undefined') return
  listening = true
  window.addEventListener('popstate', onPop)
}

function push(close: () => void): number {
  ensureListener()
  const id = ++seq
  stack.push({ id, close })
  enqueue(() => {
    try {
      window.history.pushState({ icellLayer: id }, '')
    } catch {
      /* history not available: Back just behaves as before */
    }
  })
  return id
}

/** A screen closed by its own button: take its history entry away again. */
function remove(id: number) {
  const i = stack.findIndex((l) => l.id === id)
  if (i < 0) return // already closed by the Back button
  const top = i === stack.length - 1
  stack.splice(i, 1)
  if (!top) return
  enqueue(
    () =>
      new Promise<void>((resolve) => {
        pendingBack = resolve
        try {
          window.history.back()
        } catch {
          pendingBack = null
          resolve()
          return
        }
        window.setTimeout(() => {
          if (pendingBack === resolve) {
            pendingBack = null
            resolve()
          }
        }, 400)
      }),
  )
}

/** While `active` is true, the phone Back button calls `close` (which should make `active` false). */
export function useBackLayer(active: boolean, close: () => void): void {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    if (!active) return
    const id = push(() => closeRef.current())
    return () => remove(id)
  }, [active])
}

/** The Android app asks this on the phone Back button: closes the top-most screen and answers true, or false if nothing is open. */
if (typeof window !== 'undefined') {
  ;(window as unknown as { __icellBack?: () => boolean }).__icellBack = () => {
    const top = stack.pop()
    if (!top) return false
    top.close()
    return true
  }
}
