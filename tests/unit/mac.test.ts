import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const src = readFileSync('public/mac.js', 'utf8')
type Do = { do: string; uri?: string; act?: string; text?: string }
const step = new Function(src + '; return step')() as (s: object, p: object, m: object, now: number) => Do[]
const L = (c: string) => 'https://open.spotify.com/track/' + c.repeat(22)
const S = (id: string | null, x: object = {}, paused = false) => ({ event: { paused }, entry: id && { id, number: 1, phase: 'guessing', track: { link: L(id), title: 'Hemmelig' }, ...x } })
const P = (id: string | null, playing = true, position = 10) => ({ id, playing, position, length: 200 })
const acts = (d: Do[]) => d.filter((x) => x.do !== 'say').map((x) => x.do + (x.act ? ':' + x.act : ''))

it('spiller, holder pause, gentager og skifter sang uden at sige titlen', () => {
  const m = {}; const log: Do[] = []; const go = (s: object, p: object, t: number) => { const d = step(s, p, m, t); log.push(...d); return acts(d) }
  expect(go(S(null), P(null, false), 0)).toEqual([])
  expect(go(S('a'), P(null, false), 1000)).toEqual(['play', 'report:play'])
  expect(go(S('a'), P('x'), 2000)).toEqual([])
  expect(go(S('a'), P('anden-udgave'), 6000)).toEqual([]) // Spotify valgte en anden udgave, og det er fint
  expect(go(S('a'), P('anden-udgave'), 7000)).toEqual([])
  expect(go(S('a', { phase: 'revealing' }), P('anden-udgave', true, 197), 8000)).toEqual(['restart'])
  expect(go(S('a'), P('radio'), 9000)).toEqual(['play'])
  expect(go(S('a', {}, true), P('a'), 10000)).toEqual(['pause', 'report:pause'])
  expect(go(S('a', {}, true), P('a', false), 11000)).toEqual([])
  expect(go(S('a'), P('a', false), 12000)).toEqual(['resume', 'report:resume'])
  expect(go(S('b'), P('a'), 13000)).toEqual(['play', 'report:play'])
  expect(go(S('c', { track: { title: 'Hemmelig' } }), P('b'), 20000)).toEqual(['pause'])
  expect(go(S(null), P('b', false), 21000)).toEqual([])
  expect(JSON.stringify(log)).not.toContain('Hemmelig')
})
it('prøver igen, når Spotify ikke starter, og giver så besked', () => {
  const m = {}; step(S('a'), P(null, false), m, 0)
  const d = [5, 10, 15, 20, 25].map((t) => step(S('a'), P(null, false), m, t * 1000))
  expect(d.slice(0, 3).every((x) => x[0].do === 'play')).toBe(true); expect(d[3][0].text).toContain('Åbn Spotify'); expect(d[4]).toEqual([])
})

it('skjuler Spotify og henter TV-visningen tilbage, også når Spotify hopper frem', () => {
  const hidden = new Function(src + '; return playHidden')() as (u: string, d: object) => string
  const go = (o: object = {}) => {
    const log: string[] = []; let front = 'com.google.Chrome', n = 0
    const d = { spotify: 'com.spotify.client', last: null as string | null, say: (t: string) => log.push(t), front: () => front, wait: () => { if (++n === 6) front = 'com.spotify.client' },
      curtain: (on: boolean) => log.push(on ? 'for' : 'fra'), play: () => log.push('play'), hide: () => { if (n > 8 && front === 'com.spotify.client') front = 'com.apple.finder' }, show: (id: string) => { front = id; log.push('show ' + id) }, ...o }
    return { log, d, run: () => hidden('u', d) }
  }
  const a = go(); expect(a.run()).toBe('com.google.Chrome'); expect(a.log).toEqual(['for', 'play', 'show com.google.Chrome', 'fra'])
  const b = go({ play: () => { throw new Error('x') } }); expect(b.run).toThrow(); expect(b.log).toEqual(['for', 'fra']) // forhænget må aldrig blive hængende
  const c = go({ curtain: () => { throw new Error('nej') } }); expect(c.run()).toBe('com.google.Chrome') // uden forhæng skjules der stadig
})

it('vælger TV’et og ikke Mac’ens egen skærm', () => {
  const pick = new Function(readFileSync('public/tv.js', 'utf8') + '; return pickTv')() as (s: { builtin: boolean }[]) => number
  const mac = { builtin: true }, tv = { builtin: false }
  expect([pick([mac]), pick([tv]), pick([]), pick([mac, tv]), pick([tv, mac]), pick([mac, mac])]).toEqual([-1, -1, -1, 1, 0, 1])
})
