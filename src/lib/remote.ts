import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, explain, rpc } from './api'
import { primaryAction, type Primary } from './logic'
import type { AdminState } from './types'

/** Quizmasterens login ligger i browseren. Er det der, kan gæsteskærmen og TV-visningen også tage næste trin. */
export const adminSession = () => { try { return localStorage.getItem('quizmaster') } catch { return null } }
const REST = 1200

/**
 * Tager det trin, den store knap i panelet viser lige nu. Hviler kort bagefter, så dobbelttryk aldrig giver to trin.
 * seen er det trin, man så på knappen. Er quizzen nået videre imens, sker der ingenting.
 */
export function useNext(event: string | undefined) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('')
  const lock = useRef(false); const timers = useRef<number[]>([])
  useEffect(() => { const t = timers.current; return () => t.forEach(clearTimeout) }, [])
  const later = (f: () => void, ms: number) => { timers.current.push(window.setTimeout(f, ms)) }
  const tell = useCallback((t: string) => { setMsg(t); later(() => setMsg(''), 4000) }, [])
  const next = useCallback(async (seen?: { version: number; step: Primary }) => {
    const session = adminSession()
    if (!event || lock.current) return
    if (!session) { tell('Log ind i kontrolpanelet i denne browser for at styre herfra.'); return }
    lock.current = true; setBusy(true)
    try {
      let v = seen?.version, step: Primary | null = seen?.step ?? null
      if (!seen) { const s = await rpc<AdminState>('admin_state', { p_session: session, p_event: event }); v = s.event.version; step = primaryAction(s) }
      if (step) await rpc('admin_flow', { p_session: session, p_event: event, p_action: step.action, p_version: v, p_arg: step.arg ?? null })
    } catch (e) {
      tell(e instanceof ApiError && e.code === 'NOT_ADMIN' ? 'Log ind i kontrolpanelet i denne browser for at styre herfra.' : explain(e))
    } finally { later(() => { lock.current = false; setBusy(false) }, REST) }
  }, [event, tell])
  return { next, busy, msg }
}

/** Sætter quizzen på pause. Skifter trinnet i samme øjeblik, prøves der igen, for en pause er altid ment. */
export async function pauseQuiz(session: string, event: string) {
  for (let i = 0; i < 4; i++) {
    const s = await rpc<AdminState>('admin_state', { p_session: session, p_event: event })
    if (s.event.paused) return
    const r = await rpc<{ stale: boolean }>('admin_flow', { p_session: session, p_event: event, p_action: 'pause', p_version: s.event.version, p_arg: null })
    if (!r.stale) return
  }
}

/** Mellemrum, Enter, højre pil og Page Down (de fleste præsentationsfjernbetjeninger) tager næste trin. */
export function useNextKey(next: () => void) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (![' ', 'Enter', 'ArrowRight', 'PageDown'].includes(e.key) || e.metaKey || e.ctrlKey || e.altKey) return
      // Står fokus på en knap, trykker mellemrum og Enter på den i stedet.
      if ((e.key === ' ' || e.key === 'Enter') && e.target instanceof HTMLElement && e.target.closest('button, a, input')) return
      e.preventDefault()
      if (!e.repeat) next()
    }
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f)
  }, [next])
}
