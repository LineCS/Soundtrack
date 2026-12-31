import { describe, expect, it } from 'vitest'
import { fmtPct, genitive, guide, list, primaryAction, toCsv } from '../../src/lib/logic'
import { cleanQuery, playable, trackLink, spotifyUrl, toHits } from '../../src/lib/music'
import type { AdminState } from '../../src/lib/types'

const S = (ev: object, x: object = {}) => ({ event: { screen: 'lobby', mode: 'pool', paused: false, finale_step: 0, ...ev }, pool: { total: 5, remaining: 5, played: 0 }, questions: [], ...x }) as unknown as AdminState
const e = (phase: string, step = 0, part = 'music') => ({ phase, step, part, parts: ['person', 'music'], steps: ['artist', 'person'], guessed: 3, expected: 12 })

describe('den store knap', () => {
  it('fører gennem hele forløbet', () => {
    expect(primaryAction(S({}))).toMatchObject({ action: 'start_pool', label: 'Start quizzen' })
    expect(primaryAction(S({ screen: 'round_intro' }))?.action).toBe('next')
    expect(primaryAction(S({ screen: 'entry' }, { entry: e('guessing', 0, 'person') }))).toMatchObject({ action: 'next_part', label: 'Videre til musikken' })
    expect(primaryAction(S({ screen: 'session' }))?.label).toBe('Start næste session')
    expect(primaryAction(S({ screen: 'entry' }, { entry: e('guessing') }))).toMatchObject({ action: 'lock', hint: '3 af 12 har svaret' })
    expect(primaryAction(S({ screen: 'entry' }, { entry: e('locked') }))?.label).toBe('Afslør kunstneren')
    expect(primaryAction(S({ screen: 'entry' }, { entry: e('revealing', 1) }))?.label).toBe('Afslør personen')
    expect(primaryAction(S({ screen: 'entry' }, { entry: e('done', 2), queue: { remaining: 2 } }))).toMatchObject({ action: 'show_scoreboard', label: 'Vis stillingen' })
    expect(primaryAction(S({ screen: 'scoreboard' }, { queue: { remaining: 2 }, items: [{ phase: 'done' }, { phase: 'pending' }] }))).toMatchObject({ action: 'next', label: 'Næste besvarelse' })
    // Vises stillingen midt i en besvarelse, går knappen tilbage til den. Den må aldrig springe den over eller gå i ring
    expect(primaryAction(S({ screen: 'scoreboard' }, { queue: { remaining: 2 }, items: [{ phase: 'locked' }] }))?.action).toBe('hide_scoreboard')
    expect(primaryAction(S({ screen: 'entry' }, { entry: e('done', 2), queue: { remaining: 2 }, items: [{ phase: 'done' }, { phase: 'revealing' }] }))?.action).toBe('next')
    expect(primaryAction(S({ screen: 'scoreboard' }, { queue: { remaining: 0 }, items: [{ phase: 'done' }] }))?.action).toBe('hide_scoreboard')
    expect(primaryAction(S({ screen: 'entry' }, { entry: e('done', 2), queue: { remaining: 0 } }))?.label).toBe('Afslut puljen')
    expect(primaryAction(S({ screen: 'round_done' }, { queue: { remaining: 0 } }))?.action).toBe('finale')
    expect(primaryAction(S({ screen: 'finale', finale_step: 4 }))).toBeNull()
    expect(primaryAction(S({ paused: true, screen: 'entry' }))?.action).toBe('resume')
    expect(primaryAction(S({}, { pool: { total: 0, remaining: 0, played: 0 } }))).toBeNull()
  })
})
describe('vejledningen', () => {
  it('nævner altid den knap, der faktisk vises', () => {
    for (const s of [S({}), S({ screen: 'round_intro' }), S({ paused: true }), S({ screen: 'session' }), S({ screen: 'scoreboard' }), S({ screen: 'finale' }), ...['guessing', 'locked', 'revealing', 'done'].map((p) => S({ screen: 'entry' }, { entry: e(p), queue: { remaining: 2 } })), S({ screen: 'entry' }, { entry: e('guessing', 0, 'person') })]) expect(guide(s)).toContain(`“${primaryAction(s)!.label}”`)
    expect(guide(S({}, { pool: { total: 0, remaining: 0, played: 0 } }))).toContain('Send linket')
  })
})
describe('hjælpefunktioner', () => {
  it('CSV til dansk Excel er sikker', () => expect(toCsv([['a;b', '=SUM(1)', 'x"y', 3, null]])).toBe('\ufeff"a;b";\'=SUM(1);"x""y";3;'))
  it('navne og procent', () => { expect(genitive('Line')).toBe('Lines'); expect(genitive('Niclas')).toBe('Niclas’'); expect(list(['A', 'B', 'C'])).toBe('A, B og C'); expect(fmtPct(1, 3)).toBe('33,3 %'); expect(fmtPct(0, 0)).toBe('0 %') })
})
describe('musikopslag', () => {
  it('samler udgaver og vælger tidligste år og rigtigt album', () => {
    const h = toHits([
      { id: 'a', title: 'Dancing Queen', score: 100, 'first-release-date': '2006-10-16', 'artist-credit': [{ name: 'ABBA' }], releases: [{ title: 'Arrival', date: '2006', 'release-group': { id: 'rg1', 'primary-type': 'Album' } }] },
      { id: 'b', title: 'Dancing Queen', score: 95, 'first-release-date': '1976-08-15', 'artist-credit': [{ name: 'ABBA' }], releases: [{ title: 'Gold', date: '1992', 'release-group': { id: 'x', 'primary-type': 'Album', 'secondary-types': ['Compilation'] } }] },
      { id: 'c', title: 'Noget andet', score: 20, 'artist-credit': [{ name: 'X' }] },
    ])
    expect(h).toHaveLength(1); expect(h[0]).toMatchObject({ year: 1976, album: 'Arrival' }); expect(h[0].cover).toContain('rg1')
  })
  it('fjerner søgesyntaks', () => expect(cleanQuery('AC/DC T.N.T. (OR "x")')).toBe('AC DC T.N.T. or x'))
  it('kan sangen spille på Mac’en', () => {
    const id = '4xiaE15ARCs5CVPA6J8gmC'
    for (const l of [`https://open.spotify.com/track/${id}`, `https://open.spotify.com/intl-da/track/${id}?si=abc`]) { expect(playable({ link: l })).toBe(true); expect(trackLink(`Hør den her ${l}`)).toBe(`https://open.spotify.com/track/${id}`) }
    for (const l of [undefined, '', `https://open.spotify.com/album/${id}`, `https://open.spotify.com/playlist/${id}`, 'https://spotify.link/abc', 'https://open.spotify.com/track/kort']) expect(playable({ link: l })).toBe(false)
  })
  it('Spotify-link', () => { expect(spotifyUrl({ link: 'https://open.spotify.com/track/1' })).toContain('/track/1'); expect(spotifyUrl({ artist: 'Björk', title: 'Jóga' })).toBe('https://open.spotify.com/search/Bj%C3%B6rk%20J%C3%B3ga') })
})
