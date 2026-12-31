import type { AdminState, Cat, Field, Part, Standing } from './types'

export const LABEL: Record<Cat | Field, string> = {
  artist: 'Kunstner', title: 'Sangtitel', album: 'Album', year: 'Udgivelsesår', person: 'Personen bag', extra: 'Ekstra spørgsmål', anecdote: 'Anekdote', own_year: 'Personligt årstal',
}
export const REVEAL_VERB: Record<string, string> = {
  artist: 'Afslør kunstneren', title: 'Afslør titlen', album: 'Afslør albummet', year: 'Afslør årstallet', person: 'Afslør personen', extra: 'Afslør ekstrasvaret', anecdote: 'Vis anekdoten', own_year: 'Vis det personlige årstal',
}

/** Spørgsmålet i den svarfase, der er åben. “all”: person og musik på én gang. */
export const ASK: Record<Part, string> = { person: 'Hvem har valgt sangen?', music: 'Hvilket nummer er det?', all: 'Hvem har valgt sangen, og hvad hedder den?' }

export interface Primary { action: string; label: string; hint?: string; arg?: string }

/** Er en besvarelse åben, uden at facit er vist helt? Så skal stillingen føre tilbage til den og ikke videre. */
const open = (s: AdminState) => !!s.items?.some((x) => ['guessing', 'locked', 'revealing'].includes(x.phase))

/** Den ene store knap. Quizmasteren skal kunne komme gennem hele aftenen ved kun at trykke på den. */
export function primaryAction(s: AdminState): Primary | null {
  const { event: ev, entry, queue, pool } = s
  if (ev.paused) return { action: 'resume', label: 'Fortsæt quizzen' }
  if (ev.screen === 'finale') {
    const next = ['Kår aftenens menneskekender', 'Kår aftenens musikekspert', 'Kår aftenens samlede vinder', 'Vis hele stillingen'][ev.finale_step]
    return next ? { action: 'finale_next', label: next } : null
  }
  if (ev.screen === 'scoreboard' && queue && queue.remaining > 0 && !open(s)) return { action: 'next', label: 'Næste besvarelse', hint: `${queue.remaining} tilbage` }
  if (ev.screen === 'scoreboard') return { action: 'hide_scoreboard', label: 'Tilbage til quizzen' }
  if (ev.screen === 'session') return pool.remaining ? { action: 'next', label: 'Start næste session', hint: `${pool.remaining} besvarelser tilbage` } : { action: 'finale', label: 'Gå til aftenens kåring' }
  if (ev.screen === 'entry' && entry) {
    if (entry.phase === 'guessing' && entry.part !== entry.parts.at(-1)) return { action: 'next_part', label: 'Videre til musikken', hint: `${entry.guessed} af ${entry.expected} har svaret` }
    if (entry.phase === 'guessing') return { action: 'lock', label: 'Luk for gæt', hint: `${entry.guessed} af ${entry.expected} har svaret` }
    if (entry.phase === 'locked' || entry.phase === 'revealing') return { action: 'reveal', label: REVEAL_VERB[entry.steps[entry.step]] ?? 'Afslør mere', hint: `Trin ${entry.step + 1} af ${entry.steps.length}` }
    // Stillingen kommer mellem sangene, men ikke efter den sidste, så kåringen stadig er en overraskelse.
    if (queue && queue.remaining > 0 && !open(s)) return { action: 'show_scoreboard', label: 'Vis stillingen', hint: `${queue.remaining} tilbage` }
    return queue && queue.remaining > 0 ? { action: 'next', label: 'Næste besvarelse', hint: `${queue.remaining} tilbage` } : { action: 'next', label: queue?.kind === 'round' ? 'Afslut runden' : 'Afslut puljen' }
  }
  if (ev.screen === 'round_intro') return { action: 'next', label: 'Vis første besvarelse' }
  if (ev.screen === 'round_done' && queue && queue.remaining > 0) return { action: 'next', label: 'Næste besvarelse', hint: 'Der er kommet nye besvarelser' }
  if (ev.screen === 'round_done' && ev.mode === 'pool') return { action: 'finale', label: 'Gå til kåringen' }
  if (ev.mode === 'rounds') {
    const q = s.questions.find((x) => x.active && !x.deleted && x.answers > x.entries)
    return q ? { action: 'start_round', label: `Start runden: ${q.title}`, arg: q.id } : pool.played ? { action: 'finale', label: 'Gå til kåringen' } : null
  }
  if (!pool.total) return null
  return pool.remaining ? { action: 'start_pool', label: pool.played ? 'Fortsæt quizzen' : 'Start quizzen', hint: `${pool.remaining} besvarelser klar` } : { action: 'finale', label: 'Gå til kåringen' }
}

/** Én sætning om, hvad quizmasteren skal gøre lige nu. Må aldrig afsløre facit eller ejeren. */
export function guide(s: AdminState): string {
  const { event: ev, entry, pool } = s; const next = primaryAction(s)?.label
  const tap = next ? `Tryk på “${next}”` : ''
  if (ev.paused) return `${tap}, når I er klar igen.`
  if (ev.screen === 'entry' && entry) {
    const all = (entry.guessed ?? 0) >= (entry.expected ?? 1)
    if (entry.phase === 'guessing' && entry.deadline && !all) return entry.part !== entry.parts.at(-1) ? `Quizzen går selv videre til musikken, når tiden er gået. ${tap}, hvis I er klar før.` : `Der lukkes selv for svar, når tiden er gået. ${tap}, hvis I er klar før.`
    if (entry.phase === 'guessing' && entry.part === 'person') return all ? `Alle har svaret. ${tap}.` : `Læs teksten højt. Gæsterne gætter på deres telefon, hvem der har valgt den. ${tap}, når de fleste har svaret.`
    if (entry.phase === 'guessing' && entry.part === 'all') return all ? `Alle har svaret. ${tap}.` : `Gæsterne gætter både personen og nummeret på deres telefon. ${tap}, når de fleste har svaret.`
    if (entry.phase === 'guessing') return all ? `Alle har svaret. ${tap}.` : `Nu gætter gæsterne nummeret på deres telefon. ${tap}, når de fleste har svaret.`
    if (entry.phase === 'locked') return `Ingen kan ændre deres svar nu. ${tap}, så kommer facit på TV’et ét trin ad gangen.`
    if (entry.phase === 'revealing') return `Lad folk reagere. ${tap}, når I er klar til mere.`
    return `Sangen er færdig, og pointene er talt op. ${tap}, når I vil videre.`
  }
  if (ev.screen === 'round_intro') return `TV’et viser startbilledet. ${tap}, når alle er klar.`
  if (ev.screen === 'scoreboard') return `TV’et viser stillingen. ${tap}, når I vil spille videre.`
  if (ev.screen === 'session') return `TV’et viser sessionens vinder. ${tap}, når I vil videre.`
  if (ev.screen === 'finale') return next ? `${tap}, når I er klar til næste vinder.` : 'Quizzen er slut.'
  if (!pool.total) return 'Send linket til gæsterne, så de kan vælge deres sange. Quizzen kan starte, når det første svar er sendt.'
  return pool.remaining ? `${tap}, når alle er samlet. Nye svar kan stadig komme til undervejs.` : `Alt er spillet. ${tap}, når I vil finde vinderne.`
}

export const pct = (n: number, max: number) => (max ? Math.round((1000 * n) / max) / 10 : 0)
export const fmtPct = (n: number, max: number) => pct(n, max).toLocaleString('da-DK', { maximumFractionDigits: 1 }) + ' %'
export const fmtScore = (s: number) => (s * 100).toLocaleString('da-DK', { maximumFractionDigits: 1 }) + ' %'
/** Lines, Niclas', Max' */
export const genitive = (n: string) => n + (/[sxz]$/i.test(n) ? '’' : 's')
export const list = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} og ${names.at(-1)}`
export const fmtDate = (d: string | null) => d ? new Date(d + 'T12:00:00').toLocaleDateString('da-DK', { day: 'numeric', month: 'long', year: 'numeric' }) : ''

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  // Semikolon og BOM, så dansk Excel åbner filen rigtigt. Indledende =+-@ neutraliseres.
  const cell = (v: string | number | null | undefined) => {
    let t = v == null ? '' : String(v)
    if (typeof v === 'string' && /^[=+\-@\t]/.test(t)) t = "'" + t
    return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  return '\ufeff' + rows.map((r) => r.map(cell).join(';')).join('\r\n')
}
const num = (n: number | null) => n == null ? '' : (Math.round(n * 1000) / 10).toLocaleString('da-DK')
export const standingsRows = (s: Standing[]) => [
  ['Placering', 'Navn', 'Samlet score i %', 'Point i alt', 'Gættepoint', 'Mulige gættepoint', 'Gættescore i %', 'Ejerpoint', 'Mulige ejerpoint', 'Ejerscore i %', 'Egne sange spillet', 'Musikpoint', 'Mulige musikpoint', 'Personpoint', 'Mulige personpoint'],
  ...s.map((x) => [x.rank, x.name, num(x.score), x.total, x.guest, x.guest_max, num(x.guest_score), x.owner, x.owner_max, num(x.owner_score), x.owned, x.music, x.music_max, x.person, x.person_max]),
]
export function download(name: string, text: string, type = 'text/csv') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' })); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
export const appUrl = (hash: string) => location.origin + location.pathname + hash
export const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('')
