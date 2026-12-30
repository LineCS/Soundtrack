import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useState } from 'react'
import { rpc } from '../lib/api'
import { AWARDS, Board, Note } from '../ui/bits'
import { appUrl, download, list, standingsRows, toCsv } from '../lib/logic'
import type { AdminGuest, AdminState, Standing, Vals } from '../lib/types'
import { Confirm, Dialog } from '../ui/Dialog'
import type { Ctl } from './Admin'

function Copy({ text, label }: { text: string; label: string }) {
  const [ok, setOk] = useState(false)
  return <button className="btn ghost small" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1800) }) }}>{ok ? 'Kopieret' : label}</button>
}
const Qr = ({ url, size = 220 }: { url: string; size?: number }) => <div className="qr"><QRCodeSVG value={url} size={size} bgColor="#f6ecd9" fgColor="#0b1230" marginSize={2} level="M" /></div>

export function Guests({ s, ctl }: { s: AdminState; ctl: Ctl }) {
  const { event: ev } = s; const url = appUrl(`#/e/${ev.code}`)
  const [link, setLink] = useState<{ g: AdminGuest; url?: string } | null>(null); const [del, setDel] = useState<AdminGuest | null>(null)
  const done = s.guests.filter((g) => g.submitted).length
  return <div className="cols">
    <section className="panel invite"><h2>Inviter gæsterne</h2><Qr url={url} /><p className="code">{ev.code}</p><p className="muted break">{url}</p><Copy text={url} label="Kopiér link" />
      <label className="switch"><input type="checkbox" checked={ev.submissions_open} onChange={(e) => { const v = e.target.checked; void ctl.run(() => rpc('admin_update_event', { p_session: ctl.session, p_event: ctl.id, p_patch: { submissions_open: v } })) }} /><span>Åbent for besvarelser</span></label></section>
    <section className="panel"><h2>{s.guests.length} af {ev.expected_guests} gæster · {done} har sendt</h2>
      {!s.guests.length && <p className="muted">Ingen er kommet endnu. Send linket i forvejen, så er halvdelen klaret før velkomstdrinken.</p>}
      <ul className="guests">{s.guests.map((g) => <li key={g.id} className={g.active ? '' : 'gone'}><i className={g.online ? 'on' : ''} title={g.online ? 'Online' : 'Ikke aktiv lige nu'} /><div><strong>{g.name}</strong><small>{g.answers} {g.answers === 1 ? 'kategori' : 'kategorier'} · {g.submitted ? 'sendt' : 'ikke sendt endnu'}{!g.active && ' · gået hjem'}</small></div>
        <details className="menu"><summary aria-label={`Flere valg for ${g.name}`}>Mere</summary><div>
          <button onClick={() => setLink({ g })}>Nyt link til telefonen</button>
          <button onClick={() => void ctl.run(() => rpc('admin_guest_active', { p_session: ctl.session, p_guest: g.id, p_active: !g.active }))}>{g.active ? 'Er gået hjem' : 'Er tilbage'}</button>
          <button className="danger" onClick={() => setDel(g)}>Slet gæst</button></div></details></li>)}</ul></section>
    {link && <Dialog title={`Nyt link til ${link.g.name}`} onClose={() => setLink(null)}>{link.url ? <><p>Lad {link.g.name} scanne koden. Den må ikke deles med andre.</p><Qr url={link.url} /><div className="row"><Copy text={link.url} label="Kopiér link" /><button className="btn" onClick={() => setLink(null)}>Færdig</button></div></>
      : <><p>Brug det, hvis gæsten har skiftet telefon eller mistet siden. Den gamle telefon bliver koblet fra, og alle svar bevares.</p><div className="row"><button className="btn ghost" onClick={() => setLink(null)}>Fortryd</button><button className="btn" onClick={() => void ctl.run(async () => { const t = await rpc<string>('admin_guest_link', { p_session: ctl.session, p_guest: link.g.id }); setLink({ g: link.g, url: appUrl(`#/e/${ev.code}/${t}`) }) })}>Lav nyt link</button></div></>}</Dialog>}
    {del && <Confirm danger title={`Slet ${del.name}?`} yes="Slet" text="Gæstens svar, gæt og point slettes og kan ikke gendannes. Er gæsten bare gået hjem, så vælg det i stedet." onClose={() => setDel(null)} onYes={async () => { await ctl.run(() => rpc('admin_delete_guest', { p_session: ctl.session, p_guest: del.id })) }} />}
  </div>
}

export function Results({ s, ctl }: { s: AdminState; ctl: Ctl }) {
  const [rounds, setRounds] = useState<{ id: string; title: string; standings: Standing[] }[]>([])
  const played = s.pool.played
  const { session, id } = ctl
  useEffect(() => { rpc<typeof rounds>('admin_round_standings', { p_session: session, p_event: id }).then(setRounds).catch(() => {}) }, [session, id, played])
  const slug = s.event.name.replace(/[^\p{L}\p{N}]+/gu, '-')
  const leaders = { person: 'person_rank', music: 'music_rank', total: 'rank' } as const
  const exp = (what: 'csv' | 'answers' | 'json') => void ctl.run(async () => {
    const d = await rpc<{ standings: Standing[]; answers: (Vals & { question: string; name: string })[] }>('admin_export', { p_session: session, p_event: id })
    if (what === 'csv') download(`${slug}-resultater.csv`, toCsv(standingsRows(d.standings)))
    else if (what === 'answers') download(`${slug}-besvarelser.csv`, toCsv([['Kategori', 'Navn', 'Kunstner', 'Titel', 'Album', 'Udgivelsesår', 'Ekstra', 'Personligt årstal', 'Anekdote', 'Link'], ...d.answers.map((a) => [a.question, a.name, a.artist, a.title, a.album, a.year, a.extra, a.own_year, a.anecdote, a.link])]))
    else download(`${slug}.json`, JSON.stringify(d, null, 2), 'application/json')
  })
  return <div className="stack"><section className="panel"><h2>Samlet stilling</h2><Board rows={s.standings} percent={s.event.ranking === 'percent'} />
    {played > 0 && <ul className="leaders">{AWARDS.map((a) => { const w = s.standings.filter((x) => x[leaders[a.key]] === 1 && x[a.key] + (a.key === 'person' ? x.owner : 0) > 0); return <li key={a.key}><span>{a.title}</span><strong>{w.length ? list(w.map((x) => x.name)) : 'Ingen endnu'}</strong></li> })}</ul>}
    <Note>{s.event.ranking === 'percent' ? 'Scoren er andelen af de mulige gættepoint. Egne sange flytter den op eller ned, alt efter om man forudsagde de andre bedre eller dårligere end de øvrige ejere. Derfor er det ligegyldigt, hvor mange af ens egne sange der bliver spillet.' : 'Placeringen følger antal point. Det kan give en fordel at få mange eller få egne sange spillet.'}</Note></section>
    <section className="panel"><h2>Gem resultaterne</h2><div className="row wrap"><button className="btn ghost" onClick={() => exp('csv')}>Stillingen til Excel</button><button className="btn ghost" onClick={() => exp('answers')}>Alle svar til Excel (viser facit)</button><button className="btn ghost" onClick={() => exp('json')}>Alt som JSON</button></div></section>
    {rounds.map((r) => <details className="panel" key={r.id}><summary>{r.title}</summary><Board rows={r.standings} percent={s.event.ranking === 'percent'} /></details>)}</div>
}

export function Settings({ s, ctl }: { s: AdminState; ctl: Ctl }) {
  const { event: ev } = s
  const qs = s.questions.filter((q) => !q.deleted); const limits = [...new Set(qs.map((q) => q.config.time_limit ?? null))]
  const init = { answer_seconds: limits.length === 1 && limits[0] ? String(limits[0]) : '', name: ev.name, headline: ev.headline === ev.name ? '' : ev.headline, subtitle: ev.subtitle, welcome: ev.welcome, date: ev.date ?? '', expected_guests: String(ev.expected_guests), recommended_answers: String(ev.recommended_answers), min_answers: String(ev.min_answers), min_required: ev.min_required, ranking: ev.ranking as string, mode: ev.mode as string, answer_mode: (ev.answer_mode ?? 'split') as string, together_seconds: ev.together_seconds ? String(ev.together_seconds) : '', music_seconds: ev.music_seconds ? String(ev.music_seconds) : '' }
  const [f, setF] = useState(init); const [was, setWas] = useState(init.answer_seconds); const [saved, setSaved] = useState(false); const [ask, setAsk] = useState<null | 'quiz' | 'all' | 'delete'>(null)
  const set = (k: keyof typeof f, v: string | boolean) => { setF({ ...f, [k]: v }); setSaved(false) }
  const text = (k: 'name' | 'headline' | 'subtitle', l: string, opt = false) => <label className="field"><span>{l}{opt && <em>valgfrit</em>}</span><input value={f[k]} onChange={(e) => set(k, e.target.value)} maxLength={200} /></label>
  const num = (k: 'expected_guests' | 'recommended_answers' | 'min_answers' | 'music_seconds' | 'answer_seconds' | 'together_seconds', l: string, min: number, max: number) => <label className="field"><span>{l}</span><input type="number" min={min} max={max} value={f[k]} onChange={(e) => set(k, e.target.value)} /></label>
  const save = async () => setSaved(await ctl.run(async () => {
    const { answer_seconds, ...patch } = f
    await rpc('admin_update_event', { p_session: ctl.session, p_event: ctl.id, p_patch: { ...patch, together_seconds: f.together_seconds && Math.min(1800, Math.max(10, Number(f.together_seconds))), expected_guests: Number(f.expected_guests) || 12, recommended_answers: Number(f.recommended_answers) || 0, min_answers: Number(f.min_answers) || 0, music_seconds: f.music_seconds && Math.min(600, Math.max(5, Number(f.music_seconds))) } })
    if (answer_seconds === was) return
    // Svartiden ligger på hver kategori. Her sættes den ens på dem alle, og kun den.
    const time_limit = answer_seconds ? Math.min(1800, Math.max(10, Number(answer_seconds))) : null
    for (const q of qs) await rpc('admin_save_question', { p_session: ctl.session, p_event: ctl.id, p_id: q.id, p_data: { title: q.title, prompt: q.prompt, help: q.help, active: q.active, config: { ...q.config, time_limit } } })
    setWas(answer_seconds)
  }))
  const tv = appUrl('#/tv/' + ev.display_token), dj = appUrl('#/dj/' + ev.dj_token)
  const typed = ev.is_demo && ask !== 'delete' ? undefined : ev.name
  const mac = `curl -s ${new URL('mac.js', location.href.split('#')[0]).href} | caffeinate -i osascript -l JavaScript - ${ev.dj_token}`
  return <div className="stack">
    <section className="panel"><h2>Skærme</h2><div className="cols">
      <div><h3>TV eller projektor</h3><p className="muted">Åbn på den computer, der er sluttet til TV’et, og tryk på fuld skærm.</p><div className="row wrap"><a className="btn" href={tv} target="_blank" rel="noreferrer">Åbn TV-visning</a><Copy text={tv} label="Kopiér link" /></div></div>
      <div><h3>DJ-siden, kun som reserve</h3><p className="muted">Bruges, hvis Mac’en ikke kan spille. Den viser sangens navn, så den, der åbner den, kan ikke gætte med på den sang.</p><div className="row wrap"><a className="btn ghost" href={dj} target="_blank" rel="noreferrer">Åbn DJ-siden</a><Copy text={dj} label="Kopiér link" /></div><details><summary>Vis QR-kode til DJ’en</summary><Qr url={dj} size={180} /></details></div></div></section>
    <section className="panel" id="musik"><h2>Musik fra din Mac</h2><p>Mac’en spiller selv hver sang i Spotify, så ingen skal være DJ. {ev.dj_online && <strong className="ok-text">Forbundet</strong>}{!ev.dj_online && <strong>Ikke forbundet endnu</strong>}</p>
      <ol className="howto"><li>Hent <a href="https://www.spotify.com/download/mac/" target="_blank" rel="noreferrer">Spotify-programmet</a> til Mac’en, og log ind. Spotify i browseren er ikke nok. Slå beskeder om nye sange fra i Spotifys indstillinger, så titlen ikke popper op på TV’et.</li>
        <li>Dobbeltklik på arrangementets “Start musik”-fil på Mac’en.<details><summary>Har du ikke filen?</summary><p>Åbn programmet Terminal, sæt kommandoen ind med Cmd og V, og tryk Enter.</p><Copy text={mac} label="Kopiér kommandoen" /></details></li>
        <li>Spørger Mac’en, om Terminal må styre Spotify, så tryk OK. Der skal stå “Klar”. Lad vinduet være åbent hele aftenen, og læg det om bag TV-visningen.</li></ol></section>
    <form className="panel stack" onSubmit={(e) => { e.preventDefault(); void save() }}><h2>Arrangementet</h2>
      {text('name', 'Navn')}{text('headline', 'Overskrift til gæsterne', true)}{text('subtitle', 'Undertitel', true)}
      <label className="field"><span>Velkomsttekst<em>valgfrit</em></span><textarea rows={8} value={f.welcome} onChange={(e) => set('welcome', e.target.value)} maxLength={3000} /><small>Tom linje giver nyt afsnit. **To stjerner** giver fed skrift.</small></label>
      <div className="grid2"><label className="field"><span>Dato</span><input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} /></label>{num('expected_guests', 'Forventede gæster', 1, 60)}</div>
      <h2>Kategorier og point</h2>
      <div className="grid2">{num('recommended_answers', 'Anbefalet antal kategorier', 0, 30)}{num('min_answers', 'Minimum antal kategorier', 0, 30)}</div>
      <label className="switch"><input type="checkbox" checked={f.min_required} onChange={(e) => set('min_required', e.target.checked)} /><span>Minimum er obligatorisk</span></label>
      <label className="field"><span>Hvordan findes vinderen?</span><select value={f.ranking} onChange={(e) => set('ranking', e.target.value)}><option value="percent">Normaliseret score (mest retfærdigt)</option><option value="points">Flest point</option></select></label>
      <label className="field"><span>Spilform</span><select value={f.mode} onChange={(e) => set('mode', e.target.value)}><option value="pool">Blandet pulje på tværs af kategorier</option><option value="rounds">Én runde pr. kategori</option></select></label>
      <label className="field"><span>Hvordan svarer gæsterne?</span><select value={f.answer_mode} onChange={(e) => set('answer_mode', e.target.value)}><option value="split">Først personen, så musikken</option><option value="together">Det hele på én gang</option></select>
        <small>{f.answer_mode === 'together' ? 'Person og musik står på samme skærm og sendes med ét tryk.' : 'Gæsterne sender to gange pr. sang.'} Gælder fra den næste sang.</small></label>
      {f.answer_mode === 'together' ? num('together_seconds', 'Tid til at svare på det hele, i sekunder (tom = ingen)', 10, 1800)
        : num('answer_seconds', `Tid til at svare i sekunder, først for personen og igen for musikken (tom = ingen)${limits.length > 1 ? '. Lige nu er den forskellig fra kategori til kategori' : ''}`, 10, 1800)}
      {num('music_seconds', 'Musiklængde i sekunder, vises som nedtælling hos DJ’en (tom = ingen)', 5, 600)}
      <div className="row"><button className="btn" disabled={!f.name.trim()}>Gem</button>{saved && <span className="ok-text" role="status">Gemt</span>}</div></form>
    <section className="panel"><h2>Nulstil eller slet</h2><div className="row wrap"><button className="btn ghost" onClick={() => setAsk('quiz')}>Nulstil quizzen, behold svar</button><button className="btn ghost" onClick={() => setAsk('all')}>{ev.is_demo ? 'Nulstil hele demoen' : 'Slet alle gæster og svar'}</button><button className="btn danger" onClick={() => setAsk('delete')}>Slet arrangementet</button></div></section>
    {ask && <Confirm danger={ask !== 'quiz'} typed={typed} onClose={() => setAsk(null)} title={{ quiz: 'Nulstil quizzen?', all: ev.is_demo ? 'Nulstil demoen?' : 'Slet alle gæster og svar?', delete: 'Slet arrangementet?' }[ask]} yes={ask === 'delete' ? 'Slet' : 'Nulstil'}
      text={{ quiz: 'Gæt, point og rækkefølge slettes. Gæster og deres besvarelser bevares.', all: ev.is_demo ? 'Demoen starter forfra med sine 12 fiktive gæster. Rigtige arrangementer røres ikke.' : 'Alt, gæsterne har skrevet, slettes og kan ikke gendannes. Kategorierne bevares.', delete: 'Arrangementet og alle data slettes og kan ikke gendannes.' }[ask]}
      onYes={async (t) => { if (ask === 'delete') { if (await ctl.run(() => rpc('admin_delete_event', { p_session: ctl.session, p_event: ctl.id, p_confirm: t }))) location.hash = '#/admin' } else await ctl.run(() => rpc('admin_reset_event', { p_session: ctl.session, p_event: ctl.id, p_scope: ask, p_confirm: t })) }} />}
  </div>
}
