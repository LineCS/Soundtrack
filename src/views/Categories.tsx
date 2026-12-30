import { useState } from 'react'
import { rpc } from '../lib/api'
import { LABEL } from '../lib/logic'
import type { AdminQuestion, AdminState, Cat, Config, Field } from '../lib/types'
import { Note } from '../ui/bits'
import { Confirm } from '../ui/Dialog'
import type { Ctl } from './Admin'

const FIELDS: Field[] = ['artist', 'title', 'album', 'year', 'extra', 'own_year', 'anecdote']
const CATS: Cat[] = ['title', 'artist', 'year', 'album', 'extra', 'person']
const blank: Config = {
  fields: { artist: { on: true, req: true }, title: { on: true, req: true }, album: { on: false, req: false }, year: { on: true, req: false }, extra: { on: false, req: false }, own_year: { on: false, req: false }, anecdote: { on: true, req: false } },
  points: { artist: 2, title: 2, album: 2, year: 2, year_near: 1, extra: 2, person: 3, pred_artist: 2, pred_title: 2, pred_album: 2, pred_year: 2, pred_extra: 2, pred_person: 1 }, guess: ['title', 'artist', 'year', 'person'], before: ['anecdote', 'own_year'], reveal: ['year', 'artist', 'title', 'person'],
  music_search: true, anecdote_label: 'Hvad er historien bag?', own_year_label: 'Hvilket år skete det for dig?', extra_label: '', extra_guess: '', icon: '🎵', year_tolerance: 1, time_limit: null,
}

export function Categories({ s, ctl }: { s: AdminState; ctl: Ctl }) {
  const [edit, setEdit] = useState<string | 'new' | null>(null); const [del, setDel] = useState<AdminQuestion | null>(null)
  const qs = s.questions.filter((q) => !q.deleted); const gone = s.questions.filter((q) => q.deleted)
  const move = (i: number, d: number) => { const ids = qs.map((q) => q.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; void ctl.run(() => rpc('admin_order_questions', { p_session: ctl.session, p_event: ctl.id, p_ids: ids })) }
  const save = async (id: string | null, d: Draft) => { if (await ctl.run(() => rpc('admin_save_question', { p_session: ctl.session, p_event: ctl.id, p_id: id, p_data: d }))) setEdit(null) }
  return <div className="stack"><div className="row between"><p className="muted">{qs.filter((q) => q.active).length} aktive kategorier. Ændringer slår igennem med det samme, og svar, der allerede er givet, bevares.</p><button className="btn" onClick={() => setEdit('new')}>Ny kategori</button></div>
    {edit === 'new' && <Editor init={{ title: '', prompt: '', help: '', active: true, config: blank }} onSave={(d) => save(null, d)} onCancel={() => setEdit(null)} />}
    <ul className="qs">{qs.map((q, i) => <li key={q.id} className={q.active ? '' : 'inactive'}>{edit === q.id ? <Editor played={q.played > 0} init={q} onSave={(d) => save(q.id, d)} onCancel={() => setEdit(null)} /> : <>
      <div className="order"><button aria-label={`Flyt ${q.title} op`} disabled={!i} onClick={() => move(i, -1)}>▲</button><button aria-label={`Flyt ${q.title} ned`} disabled={i === qs.length - 1} onClick={() => move(i, 1)}>▼</button></div>
      <div className="q"><strong>{q.config.icon} {q.title}</strong><p>{q.prompt}</p><small>{q.answers} svar · gæt på {q.config.guess.map((g) => LABEL[g].toLowerCase()).join(', ')}{q.active ? '' : ' · slået fra'}</small></div>
      <div className="row"><button className="btn ghost small" onClick={() => setEdit(q.id)}>Ret</button><button className="text danger small" onClick={() => setDel(q)}>Slet</button></div></>}</li>)}</ul>
    {gone.length > 0 && <details className="panel"><summary>Slettede kategorier ({gone.length})</summary><ul className="rounds">{gone.map((q) => <li key={q.id}><span>{q.title}</span><small>{q.answers} svar bevaret</small><button className="btn ghost small" onClick={() => void ctl.run(() => rpc('admin_restore_question', { p_session: ctl.session, p_event: ctl.id, p_id: q.id }))}>Gendan</button></li>)}</ul></details>}
    {del && <Confirm danger title={`Slet “${del.title}”?`} yes="Slet" text={del.answers ? `${del.answers} svar tages ud af quizzen. Du kan gendanne kategorien nederst på siden.` : 'Du kan gendanne kategorien nederst på siden.'} onClose={() => setDel(null)} onYes={async () => { await ctl.run(() => rpc('admin_delete_question', { p_session: ctl.session, p_event: ctl.id, p_id: del.id })) }} />}</div>
}

interface Draft { title: string; prompt: string; help: string; active: boolean; config: Config }
function Editor({ init, onSave, onCancel, played }: { init: Draft; onSave: (d: Draft) => Promise<void>; onCancel: () => void; played?: boolean }) {
  const [d, setD] = useState<Draft>(() => ({ title: init.title, prompt: init.prompt, help: init.help, active: init.active, config: structuredClone(init.config) })); const [busy, setBusy] = useState(false)
  const c = d.config; const cfg = (p: Partial<Config>) => setD({ ...d, config: { ...c, ...p } })
  const field = (k: Field, p: Partial<Config['fields'][Field]>) => { const fields = { ...c.fields, [k]: { ...c.fields[k], ...p } }; cfg({ fields, guess: c.guess.filter((g) => g === 'person' || fields[g].on) }) }
  const toggle = <T,>(l: T[], v: T, on: boolean) => on ? [...l.filter((x) => x !== v), v] : l.filter((x) => x !== v)
  // Rækkefølgen for afsløring: alt, der ikke vises på forhånd, og som enten gættes eller er valgt til.
  const shownBefore = (k: string) => c.before.includes(k as Field) && !c.guess.includes(k as Cat)
  const order = [...c.reveal, ...CATS.filter((k) => c.guess.includes(k) && !c.reveal.includes(k))].filter((k) => !shownBefore(k) && (k === 'person' || c.fields[k].on))
  const swap = (i: number, n: number) => { const o = [...order]; [o[i], o[i + n]] = [o[i + n], o[i]]; cfg({ reveal: o }) }
  return <form className="panel editor stack" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave({ ...d, config: { ...c, reveal: order } }); setBusy(false) }}>
    <div className="row"><label className="field icon-f"><span>Ikon</span><input value={c.icon} onChange={(e) => cfg({ icon: e.target.value })} maxLength={8} /></label><label className="field grow"><span>Titel</span><input value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} maxLength={160} /></label></div>
    <label className="field"><span>Spørgsmål</span><textarea rows={3} value={d.prompt} onChange={(e) => setD({ ...d, prompt: e.target.value })} maxLength={400} /></label>
    <label className="field"><span>Hjælpetekst<em>valgfrit</em></span><input value={d.help} onChange={(e) => setD({ ...d, help: e.target.value })} maxLength={400} /></label>
    <label className="switch"><input type="checkbox" checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} /><span>Aktiv</span></label>
    <h3>Felter og gæt</h3>
    <div className="scroll"><table className="cfg"><thead><tr><th>Oplysning</th><th>Gæsten udfylder</th><th>Obligatorisk</th><th>Vises før gæt</th><th>Skal gættes</th><th>Point</th><th>Ejerens point</th></tr></thead><tbody>
      {FIELDS.map((k) => { const g = CATS.includes(k as Cat) ? (k as Cat) : null; const on = c.fields[k].on; return <tr key={k}><th>{LABEL[k]}</th>
        <td><input type="checkbox" aria-label={`${LABEL[k]}: gæsten udfylder`} checked={on} onChange={(e) => field(k, { on: e.target.checked })} /></td>
        <td><input type="checkbox" aria-label={`${LABEL[k]}: obligatorisk`} disabled={!on} checked={on && c.fields[k].req} onChange={(e) => field(k, { req: e.target.checked })} /></td>
        <td><input type="checkbox" aria-label={`${LABEL[k]}: vises før gæt`} disabled={!on || (!!g && c.guess.includes(g))} checked={on && shownBefore(k)} onChange={(e) => cfg({ before: toggle(c.before, k, e.target.checked) })} /></td>
        <td>{g && <input type="checkbox" aria-label={`${LABEL[k]}: skal gættes`} disabled={!on} checked={on && c.guess.includes(g)} onChange={(e) => cfg({ guess: CATS.filter((x) => toggle(c.guess, g, e.target.checked).includes(x)), before: c.before.filter((x) => x !== k) })} />}</td>
        <td>{g && <Num label={`${LABEL[k]}: point`} value={c.points[g]} onChange={(v) => cfg({ points: { ...c.points, [g]: v } })} />}</td><td>{g && <Num label={`${LABEL[k]}: ejerens point`} value={c.points[`pred_${g}`]} onChange={(v) => cfg({ points: { ...c.points, [`pred_${g}`]: v } })} />}</td></tr> })}
      <tr><th>Personen bag</th><td /><td /><td /><td><input type="checkbox" aria-label="Personen: skal gættes" checked={c.guess.includes('person')} onChange={(e) => cfg({ guess: toggle(c.guess, 'person', e.target.checked) })} /></td><td><Num label="Personen: point" value={c.points.person} onChange={(v) => cfg({ points: { ...c.points, person: v } })} /></td><td><Num label="Personen: ejerens point pr. deltager" value={c.points.pred_person} onChange={(v) => cfg({ points: { ...c.points, pred_person: v } })} /></td></tr></tbody></table></div>
    <p className="fine">Ejeren får point pr. deltager, hvis gæt på personen er forudsagt rigtigt, og for det rigtige antal træf i musikken.</p>
    {played && <Note>Kategorien er i brug. Nye point og årstalstolerance gælder også det, der er spillet. Resten gælder kun kommende besvarelser.</Note>}
    <h3>Rækkefølge, når facit afsløres</h3><ol className="steps">{order.map((k, i) => <li key={k}><span>{LABEL[k]}</span><button type="button" aria-label={`Flyt ${LABEL[k]} op`} disabled={!i} onClick={() => swap(i, -1)}>▲</button><button type="button" aria-label={`Flyt ${LABEL[k]} ned`} disabled={i === order.length - 1} onClick={() => swap(i, 1)}>▼</button></li>)}</ol>
    <div className="grid2"><label className="field"><span>Årstal må ramme ved siden af med</span><Num label="Tolerance i år" value={c.year_tolerance} onChange={(v) => cfg({ year_tolerance: v })} /></label>
      <label className="field"><span>Point for et årstal inden for det</span><Num label="Point for næsten rigtigt årstal" value={c.points.year_near} onChange={(v) => cfg({ points: { ...c.points, year_near: v } })} /></label>
      <label className="field"><span>Tidsgrænse i sekunder (tom = ingen)</span><input type="number" min={10} max={1800} value={c.time_limit ?? ''} onChange={(e) => cfg({ time_limit: e.target.value ? Number(e.target.value) : null })} /></label></div>
    <label className="field"><span>Spørgsmål til anekdoten</span><input value={c.anecdote_label} onChange={(e) => cfg({ anecdote_label: e.target.value })} maxLength={160} /></label>
    {c.fields.extra.on && <div className="grid2"><label className="field"><span>Ekstra spørgsmål til den, der svarer</span><input value={c.extra_label} onChange={(e) => cfg({ extra_label: e.target.value })} maxLength={160} placeholder="Hvor hørte du den første gang?" /></label>
      <label className="field"><span>Samme spørgsmål til dem, der gætter</span><input value={c.extra_guess} onChange={(e) => cfg({ extra_guess: e.target.value })} maxLength={160} placeholder="Hvor hørte personen den første gang?" /></label></div>}
    {c.fields.own_year.on && <label className="field"><span>Spørgsmål til det personlige årstal</span><input value={c.own_year_label} onChange={(e) => cfg({ own_year_label: e.target.value })} maxLength={160} /></label>}
    <label className="switch"><input type="checkbox" checked={c.music_search} onChange={(e) => cfg({ music_search: e.target.checked })} /><span>Slå nummeret op automatisk</span></label>
    <div className="row"><button type="button" className="btn ghost" onClick={onCancel}>Fortryd</button><button className="btn" disabled={busy || !d.title.trim() || !c.guess.length}>Gem kategorien</button></div>
    {!c.guess.length && <Note tone="bad">Vælg mindst én ting, der skal gættes.</Note>}</form>
}
const Num = ({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) => <input className="numf" type="number" min={0} max={100} aria-label={label} value={value} onChange={(e) => onChange(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
