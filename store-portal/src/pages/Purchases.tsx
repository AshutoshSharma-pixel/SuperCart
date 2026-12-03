import { useEffect, useMemo, useState } from 'react'
import api from '../api/client'
import type { Product } from '../types'
import Badge from '../components/Badge'
import { Card, Field, Modal, inputStyle, btnStyle, primaryBtn, linkBtn, money, errorText } from '../components/ui'

interface PoItem { id: number; productId: number; quantity: number; costPrice: number; product?: { name: string; barcode: string; unit: string } }
interface Po { id: number; poNumber: string; status: 'DRAFT' | 'ORDERED' | 'RECEIVED' | 'CANCELLED'; total: number; createdAt: string; receivedAt: string | null; notes: string | null; supplierInvoiceNo: string | null; supplier?: { id: number; name: string } | null; items: PoItem[] }
interface Line { productId: number; name: string; barcode: string; quantity: string; costPrice: string; batchNumber: string; expiryDate: string }
interface Supplier { id: number; name: string; isActive: boolean }

const tone = (s: Po['status']) => (s === 'RECEIVED' ? 'success' : s === 'CANCELLED' ? 'error' : s === 'ORDERED' ? 'info' : 'warning')

export default function Purchases() {
    const [orders, setOrders] = useState<Po[]>([])
    const [products, setProducts] = useState<Product[]>([])
    const [suppliers, setSuppliers] = useState<Supplier[]>([])
    const [loading, setLoading] = useState(true)
    const [creating, setCreating] = useState(false)
    const [supplierId, setSupplierId] = useState('')
    const [invoiceNo, setInvoiceNo] = useState('')
    const [notes, setNotes] = useState('')
    const [lines, setLines] = useState<Line[]>([])
    const [search, setSearch] = useState('')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)

    const load = async () => {
        try {
            const [o, p, s] = await Promise.all([api.get('/inventory/purchases'), api.get('/products/store'), api.get('/inventory/suppliers')])
            setOrders(o.data); setProducts(p.data); setSuppliers(s.data.filter((x: Supplier) => x.isActive))
        } finally { setLoading(false) }
    }
    useEffect(() => { load() }, [])

    const matches = useMemo(() => {
        const q = search.trim().toLowerCase()
        if (!q) return []
        return products.filter(p => (p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q)) && !lines.some(l => l.productId === p.id)).slice(0, 6)
    }, [search, products, lines])

    const addLine = (p: Product, qty = '1') => {
        setLines(l => [...l, { productId: p.id, name: p.name, barcode: p.barcode, quantity: qty, costPrice: p.costPrice != null ? String(p.costPrice) : '', batchNumber: '', expiryDate: '' }])
        setSearch('')
    }
    const addLowStock = () => {
        const low = products.filter(p => p.stock <= p.lowStockThreshold && !lines.some(l => l.productId === p.id))
        setLines(l => [...l, ...low.map(p => ({ productId: p.id, name: p.name, barcode: p.barcode, quantity: String(Math.max(p.lowStockThreshold * 2 - p.stock, 1)), costPrice: p.costPrice != null ? String(p.costPrice) : '', batchNumber: '', expiryDate: '' }))])
        if (low.length === 0) alert('No low stock items right now.')
    }
    const patch = (i: number, k: 'quantity' | 'costPrice' | 'batchNumber' | 'expiryDate', v: string) => setLines(l => l.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
    const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.costPrice) || 0), 0)

    const reset = () => { setCreating(false); setSupplierId(''); setInvoiceNo(''); setNotes(''); setLines([]); setError('') }

    const save = async (markOrdered: boolean) => {
        setError('')
        if (lines.length === 0) return setError('Add at least one product')
        setBusy(true)
        try {
            await api.post('/inventory/purchases', {
                supplierId: supplierId || null, supplierInvoiceNo: invoiceNo || null, notes: notes || null, markOrdered,
                items: lines.map(l => ({ productId: l.productId, quantity: Number(l.quantity), costPrice: Number(l.costPrice || 0), batchNumber: l.batchNumber || undefined, expiryDate: l.expiryDate || undefined }))
            })
            reset(); load()
        } catch (e) { setError(errorText(e, 'Could not save the order')) } finally { setBusy(false) }
    }

    const act = async (po: Po, action: 'receive' | 'order' | 'cancel') => {
        const msg = action === 'receive' ? `Receive ${po.poNumber}? This adds ${po.items.reduce((s, i) => s + i.quantity, 0)} units to your stock.` : action === 'cancel' ? `Cancel ${po.poNumber}?` : null
        if (msg && !window.confirm(msg)) return
        try {
            if (action === 'receive') await api.post(`/inventory/purchases/${po.id}/receive`)
            else await api.put(`/inventory/purchases/${po.id}`, { status: action === 'order' ? 'ORDERED' : 'CANCELLED' })
            load()
        } catch (e) { alert(errorText(e, 'Action failed')) }
    }

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <Card title="Purchase orders" right={<button style={primaryBtn} onClick={() => setCreating(true)}>+ New purchase order</button>}>
                {loading ? 'Loading...' : orders.length === 0 ? (
                    <div style={{ color: 'var(--mut)' }}>No purchase orders yet. Create one when you buy stock; receiving it adds the stock and updates cost prices automatically.</div>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        {orders.map(po => (
                            <div key={po.id} style={{ border: '1px solid var(--bdr)', borderRadius: 10, padding: 16 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                                    <div>
                                        <span style={{ fontWeight: 700, fontFamily: 'JetBrains Mono' }}>{po.poNumber}</span>
                                        <span style={{ marginLeft: 12, fontSize: 13, color: 'var(--mut)' }}>{po.supplier?.name || 'No supplier'} · {new Date(po.createdAt).toLocaleDateString('en-IN')}</span>
                                    </div>
                                    <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                                        <b>{money(po.total)}</b>
                                        <Badge type={tone(po.status)}>{po.status}</Badge>
                                    </div>
                                </div>
                                <div style={{ fontSize: 12, color: 'var(--ink2)', margin: '10px 0' }}>
                                    {po.items.map(i => `${i.product?.name || 'Product'} × ${i.quantity}`).join(', ')}
                                </div>
                                {(po.status === 'DRAFT' || po.status === 'ORDERED') && (
                                    <div style={{ display: 'flex', gap: 14 }}>
                                        {po.status === 'DRAFT' && <button style={linkBtn} onClick={() => act(po, 'order')}>Mark as ordered</button>}
                                        <button style={linkBtn} onClick={() => act(po, 'receive')}>Receive stock</button>
                                        <button style={{ ...linkBtn, color: 'var(--red)' }} onClick={() => act(po, 'cancel')}>Cancel</button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </Card>

            {creating && (
                <Modal title="New purchase order" onClose={reset} width={820}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                            <Field label="Supplier">
                                <select style={inputStyle} value={supplierId} onChange={e => setSupplierId(e.target.value)}>
                                    <option value="">No supplier</option>
                                    {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                </select>
                            </Field>
                            <Field label="Supplier invoice no."><input style={inputStyle} value={invoiceNo} onChange={e => setInvoiceNo(e.target.value)} /></Field>
                        </div>

                        <div>
                            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink2)', marginBottom: 6 }}>Add products</label>
                            <div style={{ display: 'flex', gap: 10 }}>
                                <input style={inputStyle} placeholder="Search by name or barcode" value={search} onChange={e => setSearch(e.target.value)} />
                                <button type="button" style={btnStyle} onClick={addLowStock}>Add low stock</button>
                            </div>
                            {matches.length > 0 && (
                                <div style={{ border: '1px solid var(--bdr)', borderRadius: 8, marginTop: 6 }}>
                                    {matches.map(p => (
                                        <div key={p.id} onClick={() => addLine(p)} style={{ padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid var(--bdr2)', fontSize: 13 }}>
                                            {p.name} <span style={{ color: 'var(--mut)' }}>· {p.barcode} · {p.stock} in stock</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {lines.length > 0 && (
                            <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
                                <thead><tr style={{ textAlign: 'left', color: 'var(--mut)', fontSize: 11 }}><th>PRODUCT</th><th style={{ width: 100 }}>QTY</th><th style={{ width: 120 }}>COST (₹)</th><th style={{ width: 110 }}>BATCH</th><th style={{ width: 140 }}>EXPIRY</th><th style={{ width: 110, textAlign: 'right' }}>AMOUNT</th><th style={{ width: 30 }} /></tr></thead>
                                <tbody>{lines.map((l, i) => (
                                    <tr key={l.productId}>
                                        <td style={{ padding: '6px 0' }}>{l.name}<div style={{ fontSize: 11, color: 'var(--mut)' }}>{l.barcode}</div></td>
                                        <td><input style={inputStyle} type="number" min={1} value={l.quantity} onChange={e => patch(i, 'quantity', e.target.value)} /></td>
                                        <td><input style={inputStyle} type="number" min={0} step="0.01" value={l.costPrice} onChange={e => patch(i, 'costPrice', e.target.value)} /></td>
                                        <td><input style={inputStyle} value={l.batchNumber} onChange={e => patch(i, 'batchNumber', e.target.value)} /></td>
                                        <td><input style={inputStyle} type="date" value={l.expiryDate} onChange={e => patch(i, 'expiryDate', e.target.value)} /></td>
                                        <td style={{ textAlign: 'right' }}>{money((Number(l.quantity) || 0) * (Number(l.costPrice) || 0))}</td>
                                        <td><button style={{ ...linkBtn, color: 'var(--red)' }} onClick={() => setLines(x => x.filter((_, j) => j !== i))}>✕</button></td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        )}
                        <div style={{ textAlign: 'right', fontWeight: 700 }}>Total {money(total)}</div>
                        <Field label="Notes"><input style={inputStyle} value={notes} onChange={e => setNotes(e.target.value)} /></Field>
                        {error && <div style={{ color: 'var(--red)', fontSize: 13 }}>{error}</div>}
                        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                            <button style={btnStyle} onClick={reset}>Cancel</button>
                            <button style={btnStyle} disabled={busy} onClick={() => save(false)}>Save draft</button>
                            <button style={primaryBtn} disabled={busy} onClick={() => save(true)}>Save as ordered</button>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    )
}
