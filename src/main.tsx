import '@fontsource-variable/bodoni-moda/index.css'
import '@fontsource-variable/jost/index.css'
import { Component, StrictMode, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { Vinyl } from './ui/bits'
import { Admin } from './views/Admin'
import { Display } from './views/Display'
import { Dj } from './views/Dj'
import { Guest } from './views/Guest'

function useHash() {
  const [h, set] = useState(location.hash)
  useEffect(() => { const f = () => { set(location.hash); window.scrollTo(0, 0) }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f) }, [])
  return h.replace(/^#\/?/, '').split('/').map((x) => { try { return decodeURIComponent(x) } catch { return '' } })
}

function App() {
  const [page, a, b] = useHash()
  if (page === 'e' && a) return <Guest key={a.toUpperCase()} code={a.toUpperCase()} handover={b && /^[0-9a-f]{48}$/.test(b) ? b : undefined} />
  if (page === 'tv' && a) return <Display key={a} token={a} />
  if (page === 'dj' && a) return <Dj key={a} token={a} />
  if (page === 'admin') return <Admin id={a} tab={b} />
  return <Landing />
}

function Landing() {
  const [code, setCode] = useState('')
  return <main className="phone center-page"><Vinyl spin /><h1>Soundtracket til vores liv</h1><p className="muted">Scan QR-koden på skærmen, eller skriv koden her.</p>
    <form className="stack wide" onSubmit={(e) => { e.preventDefault(); if (code.trim()) location.hash = `#/e/${code.trim().toUpperCase()}` }}>
      <label className="field"><span>Kode</span><input className="codef" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={8} autoComplete="off" autoCapitalize="characters" /></label><button className="btn" disabled={!code.trim()}>Gå til festen</button></form>
    <a className="text" href="#/admin">Quizmaster</a></main>
}

class Safety extends Component<{ children: ReactNode }, { bad: boolean }> {
  state = { bad: false }
  static getDerivedStateFromError() { return { bad: true } }
  render() { return this.state.bad ? <main className="phone center-page"><Vinyl /><h1>Pladen hoppede</h1><p className="muted">Alt er gemt. Genindlæs siden for at fortsætte.</p><button className="btn" onClick={() => location.reload()}>Genindlæs</button></main> : this.props.children }
}

createRoot(document.getElementById('root')!).render(<StrictMode><Safety><App /></Safety></StrictMode>)
