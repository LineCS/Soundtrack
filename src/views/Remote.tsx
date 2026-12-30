import { primaryAction } from '../lib/logic'
import { useNext } from '../lib/remote'
import type { AdminState } from '../lib/types'
import { useLive } from '../lib/useLive'

/** Den gule knap på quizmasterens egen gæsteskærm. Viser kun næste trin og aldrig noget om svar eller ejer. */
export function Remote({ session, event }: { session: string; event: string }) {
  const { state: s, error, refresh } = useLive<AdminState>('admin_state', { p_session: session, p_event: event }, ['flow', 'guests', 'guess'])
  const { next, busy, msg } = useNext(event)
  if (!s || error) return null
  const step = primaryAction(s)
  return <section className="remote" aria-label="Styr quizzen">
    {step ? <button className="btn" disabled={busy} onClick={() => void next({ version: s.event.version, step }).then(refresh)}>{step.label}{step.hint && <small>{step.hint}</small>}</button> : <span>Du styrer quizzen</span>}
    <a href={`#/admin/${event}`}>Panel</a>
    {msg && <p role="status">{msg}</p>}
  </section>
}
