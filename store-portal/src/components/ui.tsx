import type { CSSProperties, ReactNode } from 'react'

export const labelStyle: CSSProperties = { display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink2)', marginBottom: 6 }
export const inputStyle: CSSProperties = { width: '100%', padding: '10px 14px', background: 'var(--bg)', border: '1px solid var(--bdr)', borderRadius: 8, fontSize: 14, fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box' }
export const btnStyle: CSSProperties = { padding: '10px 16px', border: '1px solid var(--bdr)', borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: 'pointer', outline: 'none', background: 'var(--surf)', color: 'var(--ink)' }
export const primaryBtn: CSSProperties = { ...btnStyle, background: 'var(--accent)', color: 'white', border: '1px solid var(--accent)' }
export const linkBtn: CSSProperties = { background: 'none', border: 'none', color: 'var(--blu)', fontSize: 13, fontWeight: 600, cursor: 'pointer', padding: 0 }
export const cardStyle: CSSProperties = { background: 'var(--surf)', border: '1px solid var(--bdr)', borderRadius: 12, padding: 24 }

export function Card({ title, right, children }: { title?: string; right?: ReactNode; children: ReactNode }) {
    return (
        <div style={cardStyle}>
            {(title || right) && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
                    <h3 style={{ fontFamily: 'Syne', fontWeight: 700, fontSize: 18, margin: 0 }}>{title}</h3>
                    {right}
                </div>
            )}
            {children}
        </div>
    )
}

export function Field({ label, hint, children, flex = 1 }: { label: string; hint?: string; children: ReactNode; flex?: number }) {
    return (
        <div style={{ flex, minWidth: 140 }}>
            <label style={labelStyle}>{label}</label>
            {children}
            {hint && <div style={{ fontSize: 11, color: 'var(--mut)', marginTop: 4 }}>{hint}</div>}
        </div>
    )
}

export function Modal({ title, onClose, children, width = 720 }: { title: string; onClose: () => void; children: ReactNode; width?: number }) {
    return (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 900, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 20, overflowY: 'auto' }}
            onClick={(e) => e.target === e.currentTarget && onClose()}>
            <div style={{ background: 'var(--surf)', borderRadius: 14, width: '100%', maxWidth: width, marginTop: 24, boxShadow: '0 24px 60px rgba(0,0,0,0.3)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '18px 24px', borderBottom: '1px solid var(--bdr)' }}>
                    <span style={{ fontFamily: 'Syne', fontWeight: 700, fontSize: 17 }}>{title}</span>
                    <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--mut)' }}>✕</button>
                </div>
                <div style={{ padding: 24 }}>{children}</div>
            </div>
        </div>
    )
}

export const money = (n: number | string | null | undefined) =>
    '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const GST_RATES = [0, 5, 18, 40]
export const LEGACY_GST_RATES = [0.25, 3, 12, 28]
export const UNITS = ['pcs', 'kg', 'g', 'l', 'ml', 'pack', 'box', 'dozen', 'm']

export function errorText(err: any, fallback: string) {
    return err?.response?.data?.error || err?.response?.data?.errors?.[0]?.msg || fallback
}

// ---- CSV helpers (Excel: File > Save As > CSV) ----
export function toCsv(rows: (string | number | null | undefined)[][]) {
    return rows.map(r => r.map(c => {
        const s = c === null || c === undefined ? '' : String(c)
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
    }).join(',')).join('\r\n')
}

export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
    const blob = new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = name; a.click()
    URL.revokeObjectURL(url)
}

export function parseCsv(text: string): string[][] {
    const rows: string[][] = []
    let row: string[] = [], cur = '', inQ = false
    const src = text.replace(/^﻿/, '')
    for (let i = 0; i < src.length; i++) {
        const c = src[i]
        if (inQ) {
            if (c === '"') { if (src[i + 1] === '"') { cur += '"'; i++ } else inQ = false }
            else cur += c
        } else if (c === '"') inQ = true
        else if (c === ',' || c === ';' || c === '\t') { row.push(cur); cur = '' }
        else if (c === '\n' || c === '\r') {
            if (c === '\r' && src[i + 1] === '\n') i++
            row.push(cur); cur = ''
            if (row.some(x => x.trim() !== '')) rows.push(row)
            row = []
        } else cur += c
    }
    row.push(cur)
    if (row.some(x => x.trim() !== '')) rows.push(row)
    return rows
}
