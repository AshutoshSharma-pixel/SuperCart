import { useEffect, useState } from 'react'
import api from '../api/client'
import { Card, Field, inputStyle, primaryBtn, errorText } from '../components/ui'

export default function BusinessProfile() {
    const [form, setForm] = useState({ name: '', legalName: '', gstin: '', shopAddress: '', ownerPhone: '', city: '', pincode: '' })
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        api.get('/stores/profile/me').then(({ data }) => setForm({
            name: data.name || '', legalName: data.legalName || '', gstin: data.gstin || '',
            shopAddress: data.shopAddress || '', ownerPhone: data.ownerPhone || '', city: data.city || '', pincode: data.pincode || ''
        }))
    }, [])
    const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

    const save = async (e: React.FormEvent) => {
        e.preventDefault(); setMsg(null); setSaving(true)
        try {
            const { data } = await api.put('/stores/profile/me', form)
            setForm(f => ({ ...f, gstin: data.gstin || '' }))
            // keep the sidebar name in sync
            try {
                const info = JSON.parse(localStorage.getItem('store_info') || 'null')
                if (info) localStorage.setItem('store_info', JSON.stringify({ ...info, name: data.name }))
            } catch { /* ignore */ }
            setMsg({ ok: true, text: 'Saved. New bills will use these details.' })
        } catch (err) { setMsg({ ok: false, text: errorText(err, 'Could not save') }) } finally { setSaving(false) }
    }

    return (
        <Card title="Business and GST details">
            <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 640 }}>
                <div style={{ fontSize: 13, color: 'var(--ink2)', lineHeight: 1.6 }}>
                    These print on every customer bill. If you are GST registered, add your GSTIN: bills then show as <b>Tax Invoice</b> with your GSTIN,
                    HSN codes and a CGST/SGST breakup. Without a GSTIN, bills are plain invoices. Check your registration type and rules with your CA.
                </div>
                <Field label="Shop name (shown to customers)"><input style={inputStyle} value={form.name} onChange={set('name')} required /></Field>
                <Field label="Legal / trade name" hint="As on your GST registration, if different"><input style={inputStyle} value={form.legalName} onChange={set('legalName')} /></Field>
                <Field label="GSTIN" hint="15 characters, e.g. 22AAAAA0000A1ZC. Leave empty if not registered."><input style={inputStyle} maxLength={15} value={form.gstin} onChange={set('gstin')} /></Field>
                <Field label="Shop address (printed on bills)"><textarea style={{ ...inputStyle, minHeight: 70 }} value={form.shopAddress} onChange={set('shopAddress')} /></Field>
                <div style={{ display: 'flex', gap: 12 }}>
                    <Field label="City" hint="Needed for e-invoice files"><input style={inputStyle} value={form.city} onChange={set('city')} /></Field>
                    <Field label="Pincode" hint="6 digits"><input style={inputStyle} maxLength={6} inputMode="numeric" value={form.pincode} onChange={set('pincode')} /></Field>
                </div>
                <Field label="Contact phone"><input style={inputStyle} value={form.ownerPhone} onChange={set('ownerPhone')} /></Field>
                {msg && <div style={{ color: msg.ok ? 'var(--grn, #16a34a)' : 'var(--red)', fontSize: 13 }}>{msg.text}</div>}
                <div><button type="submit" style={primaryBtn} disabled={saving}>{saving ? 'Saving...' : 'Save details'}</button></div>
            </form>
        </Card>
    )
}
