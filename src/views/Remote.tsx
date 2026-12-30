import { primaryAction } from '../lib/logic'
import { useState } from 'react'
import { explain } from '../lib/api'
import { pauseQuiz, useNext } from '../lib/remote'
import type { AdminState } from '../lib/types'
import { useFresh, useLive, useTimeUp } from '../lib/useLive'

/** Den gule knap på quizmasterens egen gæsteskærm. Viser kun næste trin og aldrig noget om svar eller ejer. */
export function Remote({ session, event }: { session: string; event: string }) {
  const { state: s, error, refresh, offset } = useLive<AdminState>('admin_state', { p_session: session, p_event: event }, ['flow', 'guests', 'guess'])
  const { next, busy, msg } = useNext(event)
  const [err, setErr] = useState('')
  const fresh = useFresh(s?.entry)
  useTimeUp(s?.event, s?.entry, offset, refresh)
  if (!s || error) return null
  const step = primaryAction(s)
  return <section className="remote" aria-label="Styr quizzen">
    {step ? <button className="btn" disabled={busy || fresh} onClick={() => void next({ version: s.event.version, step }).then(refresh)}>{step.label}{step.hint && <small>{step.hint}</small>}</button> : <span>Du styrer quizzen</span>}
    {s.event.screen === 'entry' && s.entry?.phase === 'guessing' && !s.event.paused && <button className="btn ghost pause" onClick={() => { setErr(''); void pauseQuiz(session, event).then(refresh).catch((e) => setErr(explain(e))) }}>Pause</button>}
    <a href={`#/admin/${event}`}>Panel</a>
    {(msg || err) && <p role="status">{msg || err}</p>}
  </section>
}
