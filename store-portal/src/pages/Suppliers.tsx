import { useEffect, useState } from 'react'
import api from '../api/client'
import { Card, Field, Modal, inputStyle, btnStyle, primaryBtn, linkBtn, errorText } from '../components/ui'

interface Supplier { id: number; name: string; phone: string | null; email: string | null; gstin: string | null; address: string | null; notes: string | null; isActive: boolean }
const EMPTY = { name: '', phone: '', email: '', gstin: '', address: '', notes: '' }

export default function Suppliers() {
    const [list, setList] = useState<Supplier[]>([])
    const [loading, setLoading] = useState(true)
    const [editing, setEditing] = useState<Supplier | 'new' | null>(null)
    const [form, setForm] = useState(EMPTY)
    const [error, setError] = useState('')
    const [saving, setSaving] = useState(false)

    const load = async () => {
        try { const { data } = await api.get('/inventory/suppliers'); setList(data) } finally { setLoading(false) }
    }
    useEffect(() => { load() }, [])

    const open = (s: Supplier | 'new') => {
        setError('')
        setForm(s === 'new' ? EMPTY : { name: s.name, phone: s.phone || '', email: s.email || '', gstin: s.gstin || '', address: s.address || '', notes: s.notes || '' })
        setEditing(s)
    }
    const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

    const save = async (e: React.FormEvent) => {
        e.preventDefault(); setError(''); setSaving(true)
        try {
            if (editing === 'new') await api.post('/inventory/suppliers', form)
            else await api.put(`/inventory/suppliers/${(editing as Supplier).id}`, form)
            setEditing(null); load()
        } catch (err) { setError(errorText(err, 'Could not save supplier')) } finally { setSaving(false) }
    }
    const remove = async (s: Supplier) => {
        if (!window.confirm(`Remove ${s.name}? Past purchase orders are kept.`)) return
        await api.delete(`/inventory/suppliers/${s.id}`); load()
    }
    const active = list.filter(s => s.isActive)

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <Card title="Suppliers" right={<button style={primaryBtn} onClick={() => open('new')}>+ Add supplier</button>}>
                {loading ? 'Loading...' : active.length === 0 ? (
                    <div style={{ color: 'var(--mut)' }}>No suppliers yet. Add the distributors you buy from so you can raise purchase orders to them.</div>
                ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
                        {active.map(s => (
                            <div key={s.id} style={{ border: '1px solid var(--bdr)', borderRadius: 10, padding: 16 }}>
                                <div style={{ fontWeight: 700, fontSize: 15 }}>{s.name}</div>
                                <div style={{ fontSize: 12, color: 'var(--mut)', margin: '6px 0 12px', lineHeight: 1.6 }}>
                                    {s.phone && <div>📞 {s.phone}</div>}
                                    {s.email && <div>✉ {s.email}</div>}
                                    {s.gstin && <div style={{ fontFamily: 'JetBrains Mono' }}>GSTIN {s.gstin}</div>}
                                    {s.address && <div>{s.address}</div>}
                                </div>
                                <div style={{ display: 'flex', gap: 14 }}>
                                    <button style={linkBtn} onClick={() => open(s)}>Edit</button>
                                    <button style={{ ...linkBtn, color: 'var(--red)' }} onClick={() => remove(s)}>Remove</button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </Card>
            {editing && (
                <Modal title={editing === 'new' ? 'Add supplier' : 'Edit supplier'} onClose={() => setEditing(null)} width={560}>
                    <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <Field label="Supplier name *"><input style={inputStyle} value={form.name} onChange={set('name')} required /></Field>
                        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                            <Field label="Phone"><input style={inputStyle} value={form.phone} onChange={set('phone')} /></Field>
                            <Field label="Email"><input style={inputStyle} type="email" value={form.email} onChange={set('email')} /></Field>
                        </div>
                        <Field label="GSTIN" hint="15 characters, e.g. 22AAAAA0000A1Z5"><input style={inputStyle} maxLength={15} value={form.gstin} onChange={set('gstin')} /></Field>
                        <Field label="Address"><textarea style={{ ...inputStyle, minHeight: 60 }} value={form.address} onChange={set('address')} /></Field>
                        <Field label="Notes"><textarea style={{ ...inputStyle, minHeight: 50 }} value={form.notes} onChange={set('notes')} /></Field>
                        {error && <div style={{ color: 'var(--red)', fontSize: 13 }}>{error}</div>}
                        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                            <button type="button" style={btnStyle} onClick={() => setEditing(null)}>Cancel</button>
                            <button type="submit" style={primaryBtn} disabled={saving}>{saving ? 'Saving...' : 'Save'}</button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    )
}
