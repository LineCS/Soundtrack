export type Cat = 'artist' | 'title' | 'album' | 'year' | 'extra' | 'person'
export type Part = 'person' | 'music' | 'all'
/** Point til deltagere (artist ...), for et årstal lige ved siden af (year_near) og til ejeren (pred_...). */
export type Points = Record<Cat | 'year_near' | `pred_${Cat}`, number>
export type Field = 'artist' | 'title' | 'album' | 'year' | 'extra' | 'own_year' | 'anecdote'
export type Screen = 'lobby' | 'round_intro' | 'entry' | 'round_done' | 'scoreboard' | 'session' | 'finale'
export type Phase = 'pending' | 'guessing' | 'locked' | 'revealing' | 'done' | 'skipped'

export interface Vals {
  artist?: string; title?: string; album?: string; year?: number; own_year?: number; anecdote?: string; extra?: string
  cover?: string; link?: string; mbid?: string; artists?: string[]; duration_ms?: number
}
export interface EventPublic {
  id: string; code: string; name: string; headline: string; subtitle: string; date: string | null; is_demo: boolean
  status: 'open' | 'live' | 'finished'; paused: boolean; submissions_open: boolean; screen: Screen; finale_step: number
  version: number; ranking: 'percent' | 'points'; compare: boolean; session_no: number; mode: 'pool' | 'rounds'; answer_mode?: 'split' | 'together'; together_seconds?: number | null; min_answers: number; min_required: boolean
  recommended_answers: number; music_status: 'idle' | 'playing' | 'paused'; now: string
}
export interface Queue {
  id: string; kind: 'pool' | 'round'; title: string; prompt: string; total: number; played: number; skipped: number
  remaining: number; people: number; categories: number
}
export interface Shown extends Vals { person?: string }
export interface Entry {
  id: string; number: number; total: number; phase: Phase; part: Part; parts: Part[]; cats: Cat[]; steps: string[]; step: number
  category: { title: string; prompt: string; points: Points; year_tolerance: number; anecdote_label: string; own_year_label: string; icon: string; extra_guess: string }
  deadline: string | null; remaining_ms: number | null; shown: Shown; guessed?: number; expected?: number
}
export interface Standing {
  id: string; name: string; rank: number; music_rank: number; person_rank: number
  total: number; total_max: number; music: number; music_max: number; person: number; person_max: number
  guest: number; guest_max: number; guest_score: number | null; owner: number; owner_max: number; owner_score: number | null; owned: number
  score: number; music_score: number; person_score: number
}
/** Ejerens forudsigelser holdt op mod det, der skete. Sendes først, når alt er afsløret. */
export interface OwnerReview {
  owner: string; answered: boolean; points: number; possible: number
  people: { name: string; predicted: boolean | null; actual: boolean; points: number }[]
  music: { category: Cat; predicted: number | null; actual: number; points: number; possible: number }[]
}
export interface SessionInfo { no: number; closed: boolean; played: number; winners: Winner[]; standings: Standing[] }
export interface Winner { name: string; points: number; max: number; score: number }
export interface Finale { person?: Winner[]; music?: Winner[]; total?: Winner[] }

export interface FieldCfg { on: boolean; req: boolean }
export interface Config {
  fields: Record<Field, FieldCfg>; points: Points; guess: Cat[]; before: Field[]; reveal: (Field | 'person')[]
  music_search: boolean; anecdote_label: string; own_year_label: string; extra_label: string; extra_guess: string; icon: string; year_tolerance: number; time_limit: number | null
}

export interface GuestQuestion {
  id: string; title: string; prompt: string; help: string; icon: string; fields: Config['fields']; music_search: boolean
  anecdote_label: string; own_year_label: string; extra_label: string; vals: Vals; missing: Field[]; ready: boolean; locked: boolean
}
/** Et gæt, eller for ejeren en forudsigelse: ja/nej pr. deltager og et antal pr. musikspørgsmål. */
export type Guess = Partial<Record<Exclude<Cat, 'person'>, string | number>> & { person?: string | Record<string, boolean> }
export interface GuestState {
  event: EventPublic; me: { id: string; name: string; submitted: boolean }; questions: GuestQuestion[]
  queue?: Queue; entry?: Entry; people?: { id: string; name: string }[]
  mine?: boolean; guess?: { vals: Guess; confirmed: Part[] } | null
  result?: { points: Partial<Record<Cat, number>>; review: OwnerReview | null }; session?: SessionInfo
  standings?: Standing[]; finale?: Finale
}
export interface DisplayState {
  event: EventPublic; guests: { joined: number; submitted: number; names: string[] }; queue?: Queue; pool: Queue
  entry?: Entry; hits?: string[]; review?: OwnerReview; session?: SessionInfo; standings?: Standing[]; finale?: Finale
}
export interface Track { artist?: string; title?: string; album?: string; year?: number; link?: string }
export interface DjState {
  event: EventPublic; music_started_at: string | null; music_elapsed_ms: number; music_seconds: number | null
  queue: Queue | null; entry: { id: string; number: number; phase: Phase; track: Track } | null; next: Track | null
}
export interface AdminQuestion {
  id: string; position: number; title: string; prompt: string; help: string; active: boolean; config: Config
  deleted: boolean; answers: number; entries: number; played: number
}
export interface AdminGuest { id: string; name: string; submitted: boolean; active: boolean; is_fake: boolean; online: boolean; answers: number }
export interface ReviewRow { id: string; name: string; own: boolean; vals: Record<string, string | number>; points: Partial<Record<Cat, number>> }
export interface AdminState {
  event: EventPublic & { expected_guests: number; welcome: string; display_token: string; dj_token: string; music_seconds: number | null; display_online: boolean; dj_online: boolean }
  guests: AdminGuest[]; questions: AdminQuestion[]; standings: Standing[]; pool: Queue; queue?: Queue
  items?: { id: string; number: number; phase: Phase }[]; entry?: Entry; waiting?: string[]; review?: ReviewRow[]; owner_review?: OwnerReview; session: SessionInfo; finale?: Finale
}
export interface EventRow { id: string; code: string; name: string; subtitle: string; date: string | null; is_demo: boolean; status: string; expected_guests: number; guests: number }
