import type { ReactNode } from 'react'
import { fmtScore, genitive, list } from '../lib/logic'
import type { Finale, OwnerReview, Standing } from '../lib/types'

/** Pladen er appens gennemgående motiv. Den drejer kun, når musikken spiller. */
export function Vinyl({ spin, label, cover, className = '' }: { spin?: boolean; label?: ReactNode; cover?: string; className?: string }) {
  return (
    <div className={`vinyl ${spin ? 'spin' : ''} ${cover ? 'has-cover' : ''} ${className}`} aria-hidden="true">
      <div className="disc">
        <svg viewBox="0 0 200 200"><g fill="none" stroke="currentColor">{[94, 89, 85, 80, 74, 70, 65, 59, 54, 49, 44].map((r, i) => <circle key={r} cx="100" cy="100" r={r} strokeOpacity={i % 3 ? 0.13 : 0.3} strokeWidth={0.7} />)}</g></svg>
        <div className="shine" />
        <div className="label" style={cover ? { backgroundImage: `url("${cover}"), radial-gradient(circle, var(--gold), var(--gold-2))` } : undefined}>{!cover && label}</div>
      </div>
    </div>
  )
}

/** Hvor mange der har svaret, med en prik pr. deltager. Tæller alle ens, også den, der har valgt sangen. */
export function Answered({ n = 0, of = 0 }: { n?: number; of?: number }) {
  if (!of) return null
  return <div className="answered" role="status"><p><b>{n}</b> af {of} har svaret</p>
    {of <= 24 && <div aria-hidden="true">{Array.from({ length: of }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</div>}</div>
}

export const Note = ({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'bad' | 'good' }) =>
  <p className={`note ${tone}`} role={tone === 'bad' ? 'alert' : 'status'}>{children}</p>

/** Afsnit og **fed** skrift. Ingen HTML, så teksten kan redigeres frit i kontrolpanelet. */
export const Prose = ({ text }: { text: string }) => (
  <div className="prose">{text.split(/\n\s*\n/).filter((p) => p.trim()).map((p, i) => (
    <p key={i}>{p.split(/(\*\*[^*]+\*\*)/).map((s, j) => (s.startsWith('**') ? <strong key={j}>{s.slice(2, -2)}</strong> : s))}</p>
  ))}</div>
)

export function Board({ rows, me, percent }: { rows: Standing[]; me?: string; percent: boolean }) {
  if (!rows.some((r) => r.total_max > 0)) return <p className="muted center">Stillingen vises, når den første besvarelse er afgjort.</p>
  return (
    <table className="board">
      <thead><tr><th>Nr.</th><th>Navn</th><th className="num opt">Musik</th><th className="num opt">Person</th><th className="num opt">Egne sange</th><th className="num">Point</th>{percent && <th className="num">Score</th>}</tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.id} className={`${r.rank === 1 && r.score ? 'first' : ''} ${r.id === me ? 'me' : ''}`}>
          <td>{r.rank}</td><td>{r.name}</td>
          <td className="num opt">{r.music}<small>/{r.music_max}</small></td><td className="num opt">{r.person}<small>/{r.person_max}</small></td>
          <td className="num opt">{r.owned ? <>{r.owner}<small>/{r.owner_max}</small></> : <small>–</small>}</td>
          <td className="num">{r.total}<small>/{r.total_max}</small></td>{percent && <td className="num strong">{fmtScore(r.score)}</td>}
        </tr>))}</tbody>
    </table>
  )
}

export const AWARDS = [
  { key: 'person', title: 'Aftenens menneskekender', text: 'Kender de andre bedst' },
  { key: 'music', title: 'Aftenens musikekspert', text: 'Kendte flest af numrene' },
  { key: 'total', title: 'Aftenens samlede vinder', text: 'Bedst til både musik og mennesker' },
] as const

export function Award({ step, finale, percent }: { step: number; finale?: Finale; percent: boolean }) {
  const a = AWARDS[step - 1]
  const w = finale?.[a?.key]
  if (!a || !w) return null
  return (
    <div className="award" key={step}>
      <p className="over">{a.title}</p>
      <h1 className={w.length > 2 ? 'many' : ''}>{w.length ? list(w.map((x) => x.name)) : 'Ingen i aften'}</h1>
      <p className="lede">{w.length > 1 ? 'Delt førsteplads. ' : ''}{!w[0] ? a.text : percent ? `${a.text}. Score ${fmtScore(w[0].score)}` : `${w[0].points} point`}</p>
    </div>
  )
}

const HITS: Record<string, string> = { title: 'Ramte titlen', artist: 'Ramte kunstneren', year: 'Ramte årstallet', album: 'Ramte albummet', extra: 'Ramte ekstrasvaret' }
/** Ejerens forudsigelser over for de faktiske gæt. */
export function Compare({ r }: { r: OwnerReview }) {
  const says = (b: boolean) => b ? 'Gætter rigtigt' : 'Gætter forkert'
  return <div className="compare">
    {!!r.people.length && <table className="board"><thead><tr><th>Deltager</th><th>{genitive(r.owner)} forudsigelse</th><th>Faktisk resultat</th><th className="num">Point</th></tr></thead>
      <tbody>{r.people.map((p) => <tr key={p.name} className={p.points ? 'yes' : ''}><td>{p.name}</td><td>{p.predicted == null ? 'Intet svar' : says(p.predicted)}</td><td>{p.actual ? 'Gættede rigtigt' : 'Gættede forkert'}</td><td className="num">{p.points}</td></tr>)}</tbody></table>}
    {!!r.music.length && <table className="board"><thead><tr><th>Musikken</th><th className="num">Forudsagt</th><th className="num">Faktisk</th><th className="num">Point</th></tr></thead>
      <tbody>{r.music.map((m) => <tr key={m.category} className={m.points ? 'yes' : ''}><td>{HITS[m.category]}</td><td className="num">{m.predicted ?? '–'}</td><td className="num">{m.actual}</td><td className="num">{m.points}</td></tr>)}</tbody></table>}
    <p className="sum">{r.answered ? <>{r.owner} får <strong>{r.points}</strong> af {r.possible} mulige point</> : `${r.owner} nåede ikke at forudsige noget`}</p>
  </div>
}
