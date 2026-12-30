import { useEffect, useRef, useState, type ReactNode } from 'react'

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; d?.showModal(); return () => d?.close() }, [])
  return <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => { if (e.target === ref.current) onClose() }}>
    <div className="dialog"><h2>{title}</h2>{children}</div></dialog>
}

export function Confirm({ title, text, yes, danger, typed, onYes, onClose }: { title: string; text: string; yes: string; danger?: boolean; typed?: string; onYes: (t: string) => Promise<void> | void; onClose: () => void }) {
  const [t, setT] = useState(''); const [busy, setBusy] = useState(false)
  const ok = !typed || t.trim().toLowerCase() === typed.toLowerCase()
  return <Dialog title={title} onClose={onClose}><p>{text}</p>
    {typed && <label className="field"><span>Skriv “{typed}” for at bekræfte</span><input value={t} onChange={(e) => setT(e.target.value)} autoComplete="off" /></label>}
    <div className="row"><button className="btn ghost" onClick={onClose}>Fortryd</button>
      <button className={`btn ${danger ? 'danger' : ''}`} disabled={!ok || busy} onClick={async () => { setBusy(true); try { await onYes(t); onClose() } finally { setBusy(false) } }}>{yes}</button></div></Dialog>
}
