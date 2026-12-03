import { useEffect, useState } from 'react'
import api from '../api/client'
import { Card, Field, Modal, inputStyle, btnStyle, primaryBtn, linkBtn, money, errorText, GST_RATES, LEGACY_GST_RATES, UNITS } from '../components/ui'

interface Variant { id: number; barcode: string; name: string; size: string | null; color: string | null; price: number; stock: number }
interface Family { id: number; name: string; brand: string | null; category: string | null; hsnCode: string | null; gstRate: number; unit: string; variants: Variant[] }

const split = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean)

export default function Families() {
    const [families, setFamilies] = useState<Family[]>([])
    const [loading, setLoading] = useState(true)
    const [creating, setCreating] = useState(false)
    const [adding, setAdding] = useState<Family | null>(null)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const [f, setF] = useState({ name: '', brand: '', category: '', hsnCode: '', gstRate: '5', unit: 'pcs', sizes: '', colors: '', barcodePrefix: '', price: '', mrp: '', costPrice: '', stock: '0' })
    const [v, setV] = useState({ barcode: '', size: '', color: '', price: '', stock: '0' })

    const load = async () => {
        try { setFamilies((await api.get('/inventory/families')).data) } finally { setLoading(false) }
    }
    useEffect(() => { load() }, [])

    const preview = split(f.sizes).length * Math.max(split(f.colors).length, 1)

    const create = async () => {
        setError(''); setBusy(true)
        try {
            await api.post('/inventory/families', {
                name: f.name, brand: f.brand, category: f.category, hsnCode: f.hsnCode, gstRate: Number(f.gstRate), unit: f.unit,
                sizes: split(f.sizes), colors: split(f.colors), barcodePrefix: f.barcodePrefix,
                price: Number(f.price), mrp: f.mrp || undefined, costPrice: f.costPrice || undefined, stock: Number(f.stock) || 0
            })
            setCreating(false); load()
        } catch (e) { setError(errorText(e, 'Could not create')) } finally { setBusy(false) }
    }

    const addVariant = async () => {
        if (!adding) return
        setError(''); setBusy(true)
        try {
            await api.post(`/inventory/families/${adding.id}/variants`, { ...v, price: Number(v.price), stock: Number(v.stock) || 0 })
            setAdding(null); setV({ barcode: '', size: '', color: '', price: '', stock: '0' }); load()
        } catch (e) { setError(errorText(e, 'Could not add')) } finally { setBusy(false) }
    }

    const remove = async (fam: Family) => {
        if (!confirm(`Remove the group "${fam.name}"? Its ${fam.variants.length} products stay in your catalogue as separate items.`)) return
        await api.delete(`/inventory/families/${fam.id}`); load()
    }

    const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF(x => ({ ...x, [k]: e.target.value }))

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ flex: 1, fontSize: 13, color: 'var(--ink2)', lineHeight: 1.6 }}>
                    Group items that come in sizes and colours (shirts, shoes, jeans). Each size and colour is its own product with its own barcode, price and stock,
                    so scanning at the gate works as normal. Tax details are set once for the whole group.
                </div>
                <button style={primaryBtn} onClick={() => { setError(''); setCreating(true) }}>+ New group</button>
            </div>

            {loading ? <div>Loading...</div> : families.length === 0 ? (
                <Card><div style={{ color: 'var(--mut)' }}>No groups yet. Create one for items with sizes or colours.</div></Card>
            ) : families.map(fam => (
                <Card key={fam.id} title={`${fam.name}${fam.brand ? ` (${fam.brand})` : ''}`} right={
                    <span style={{ display: 'flex', gap: 14 }}>
                        <button style={linkBtn} onClick={() => { setError(''); setAdding(fam) }}>+ Add variant</button>
                        <button style={{ ...linkBtn, color: 'var(--red)' }} onClick={() => remove(fam)}>Remove group</button>
                    </span>
                }>
                    <div style={{ fontSize: 12, color: 'var(--mut)', marginBottom: 8 }}>
                        {fam.category || 'No category'} | HSN {fam.hsnCode || 'not set'} | GST {fam.gstRate}%
                    </div>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                        <thead><tr style={{ textAlign: 'left', color: 'var(--mut)', fontSize: 11 }}><th>BARCODE</th><th>SIZE</th><th>COLOUR</th><th style={{ textAlign: 'right' }}>PRICE</th><th style={{ textAlign: 'right' }}>STOCK</th></tr></thead>
                        <tbody>{fam.variants.map(x => (
                            <tr key={x.id} style={{ borderTop: '1px solid var(--bdr2)' }}>
                                <td style={{ padding: '7px 0' }}>{x.barcode}</td><td>{x.size || '-'}</td><td>{x.color || '-'}</td>
                                <td style={{ textAlign: 'right' }}>{money(x.price)}</td><td style={{ textAlign: 'right' }}>{x.stock}</td>
                            </tr>
                        ))}</tbody>
                    </table>
                </Card>
            ))}

            {creating && (
                <Modal title="New variant group" onClose={() => setCreating(false)}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <div style={{ display: 'flex', gap: 12 }}>
                            <Field label="Item name *" flex={2}><input style={inputStyle} value={f.name} onChange={set('name')} placeholder="Slim Fit Jeans" /></Field>
                            <Field label="Brand"><input style={inputStyle} value={f.brand} onChange={set('brand')} /></Field>
                            <Field label="Category"><input style={inputStyle} value={f.category} onChange={set('category')} /></Field>
                        </div>
                        <div style={{ display: 'flex', gap: 12 }}>
                            <Field label="HSN"><input style={inputStyle} value={f.hsnCode} onChange={set('hsnCode')} inputMode="numeric" /></Field>
                            <Field label="GST %">
                                <select style={inputStyle} value={f.gstRate} onChange={set('gstRate')}>
                                    {GST_RATES.map(r => <option key={r} value={r}>{r}%</option>)}
                                    {LEGACY_GST_RATES.map(r => <option key={r} value={r}>{r}% (old)</option>)}
                                </select>
                            </Field>
                            <Field label="Unit"><select style={inputStyle} value={f.unit} onChange={set('unit')}>{UNITS.map(u => <option key={u}>{u}</option>)}</select></Field>
                        </div>
                        <div style={{ display: 'flex', gap: 12 }}>
                            <Field label="Sizes *" hint="Comma separated: 28, 30, 32"><input style={inputStyle} value={f.sizes} onChange={set('sizes')} /></Field>
                            <Field label="Colours" hint="Comma separated: Blue, Black"><input style={inputStyle} value={f.colors} onChange={set('colors')} /></Field>
                        </div>
                        <div style={{ display: 'flex', gap: 12 }}>
                            <Field label="Barcode prefix *" hint="Barcodes become PREFIX-SIZE-COLOUR"><input style={inputStyle} value={f.barcodePrefix} onChange={set('barcodePrefix')} /></Field>
                            <Field label="Selling price *"><input style={inputStyle} type="number" value={f.price} onChange={set('price')} /></Field>
                            <Field label="MRP"><input style={inputStyle} type="number" value={f.mrp} onChange={set('mrp')} /></Field>
                            <Field label="Opening stock each"><input style={inputStyle} type="number" min={0} value={f.stock} onChange={set('stock')} /></Field>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--mut)' }}>
                            This creates {preview} product{preview === 1 ? '' : 's'}. You can print labels for them from Products. If your items already have manufacturer barcodes, add them one by one with "+ Add variant" instead.
                        </div>
                        {error && <div style={{ color: 'var(--red)', fontSize: 13 }}>{error}</div>}
                        <div><button style={primaryBtn} disabled={busy || !f.name || !f.sizes || !f.price || !f.barcodePrefix} onClick={create}>{busy ? 'Creating...' : `Create ${preview} products`}</button></div>
                    </div>
                </Modal>
            )}

            {adding && (
                <Modal title={`Add variant to ${adding.name}`} onClose={() => setAdding(null)} width={520}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <Field label="Barcode *"><input style={inputStyle} value={v.barcode} onChange={e => setV(x => ({ ...x, barcode: e.target.value }))} /></Field>
                        <div style={{ display: 'flex', gap: 12 }}>
                            <Field label="Size"><input style={inputStyle} value={v.size} onChange={e => setV(x => ({ ...x, size: e.target.value }))} /></Field>
                            <Field label="Colour"><input style={inputStyle} value={v.color} onChange={e => setV(x => ({ ...x, color: e.target.value }))} /></Field>
                        </div>
                        <div style={{ display: 'flex', gap: 12 }}>
                            <Field label="Selling price *"><input style={inputStyle} type="number" value={v.price} onChange={e => setV(x => ({ ...x, price: e.target.value }))} /></Field>
                            <Field label="Opening stock"><input style={inputStyle} type="number" min={0} value={v.stock} onChange={e => setV(x => ({ ...x, stock: e.target.value }))} /></Field>
                        </div>
                        {error && <div style={{ color: 'var(--red)', fontSize: 13 }}>{error}</div>}
                        <div style={{ display: 'flex', gap: 10 }}>
                            <button style={primaryBtn} disabled={busy || !v.barcode || !v.price} onClick={addVariant}>{busy ? 'Adding...' : 'Add variant'}</button>
                            <button style={btnStyle} onClick={() => setAdding(null)}>Cancel</button>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    )
}
