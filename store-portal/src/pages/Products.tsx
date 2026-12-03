import { useState, useEffect, useMemo } from 'react'
import api from '../api/client'
import type { Product } from '../types'
import Badge from '../components/Badge'
import BarcodeScanner from '../components/BarcodeScanner'
import ImportProducts from '../components/ImportProducts'
import BarcodeLabels from '../components/BarcodeLabels'
import { Modal, Field, inputStyle, btnStyle, primaryBtn, linkBtn, GST_RATES, LEGACY_GST_RATES, UNITS, errorText, money } from '../components/ui'

interface Form {
    barcode: string; name: string; price: string; mrp: string; costPrice: string; stock: string; threshold: string
    category: string; brand: string; hsnCode: string; gstRate: string; unit: string
    size: string; color: string; variantGroup: string; batchNumber: string; expiryDate: string
}
const EMPTY: Form = {
    barcode: '', name: '', price: '', mrp: '', costPrice: '', stock: '', threshold: '5',
    category: '', brand: '', hsnCode: '', gstRate: '0', unit: 'pcs',
    size: '', color: '', variantGroup: '', batchNumber: '', expiryDate: ''
}

const fromProduct = (p: Product): Form => ({
    barcode: p.barcode, name: p.name, price: String(p.price), mrp: p.mrp != null ? String(p.mrp) : '',
    costPrice: p.costPrice != null ? String(p.costPrice) : '', stock: String(p.stock), threshold: String(p.lowStockThreshold),
    category: p.category || '', brand: p.brand || '', hsnCode: p.hsnCode || '', gstRate: String(p.gstRate ?? 0), unit: p.unit || 'pcs',
    size: p.size || '', color: p.color || '', variantGroup: p.variantGroup || '', batchNumber: p.batchNumber || '',
    expiryDate: p.expiryDate ? String(p.expiryDate).slice(0, 10) : ''
})

export default function Products() {
    const [products, setProducts] = useState<Product[]>([])
    const [loading, setLoading] = useState(true)
    const [showScanner, setShowScanner] = useState(false)
    const [showImport, setShowImport] = useState(false)
    const [labelFor, setLabelFor] = useState<Product[] | null>(null)
    const [editing, setEditing] = useState<Product | 'new' | null>(null)
    const [form, setForm] = useState<Form>(EMPTY)
    const [saving, setSaving] = useState(false)
    const [formError, setFormError] = useState('')
    const [query, setQuery] = useState('')
    const [categoryFilter, setCategoryFilter] = useState('')
    const [selected, setSelected] = useState<Set<number>>(new Set())

    const fetchProducts = async () => {
        try {
            const { data } = await api.get('/products/store')
            setProducts(data || [])
        } catch (err) {
            console.error('Failed to load products:', err)
        } finally {
            setLoading(false)
        }
    }
    useEffect(() => { fetchProducts() }, [])

    const categories = useMemo(() => [...new Set(products.map(p => p.category).filter(Boolean) as string[])].sort(), [products])
    const brands = useMemo(() => [...new Set(products.map(p => p.brand).filter(Boolean) as string[])].sort(), [products])

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase()
        return products.filter(p =>
            (!categoryFilter || p.category === categoryFilter) &&
            (!q || p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q) || (p.brand || '').toLowerCase().includes(q))
        )
    }, [products, query, categoryFilter])

    const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

    const openNew = () => { setForm(EMPTY); setFormError(''); setEditing('new') }
    const openEdit = (p: Product) => { setForm(fromProduct(p)); setFormError(''); setEditing(p) }

    const save = async (e: React.FormEvent) => {
        e.preventDefault()
        setFormError('')
        const isNew = editing === 'new'
        if (!form.barcode || !form.name || !form.price) return setFormError('Barcode, name and price are required')
        const payload: Record<string, unknown> = {
            name: form.name, price: form.price,
            mrp: form.mrp || null, costPrice: form.costPrice || null,
            category: form.category || null, brand: form.brand || null,
            hsnCode: form.hsnCode || null, gstRate: Number(form.gstRate), unit: form.unit,
            size: form.size || null, color: form.color || null, variantGroup: form.variantGroup || null,
            batchNumber: form.batchNumber || null, expiryDate: form.expiryDate || null
        }
        setSaving(true)
        try {
            if (isNew) {
                await api.post('/products', {
                    ...payload, barcode: form.barcode,
                    stock: parseInt(form.stock || '0'), lowStockThreshold: parseInt(form.threshold || '5')
                })
            } else {
                await api.put(`/products/${(editing as Product).id}`, payload)
            }
            setEditing(null)
            fetchProducts()
        } catch (err) {
            setFormError(errorText(err, 'Failed to save product'))
        } finally { setSaving(false) }
    }

    const handleDelete = async (id: number) => {
        if (!window.confirm('Delete this product?')) return
        try {
            await api.delete(`/products/${id}`)
            setSelected(s => { const n = new Set(s); n.delete(id); return n })
            fetchProducts()
        } catch { alert('Failed to delete') }
    }

    const toggle = (id: number) => setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
    const selectedProducts = products.filter(p => selected.has(p.id))
    const expiryState = (p: Product) => {
        if (!p.expiryDate) return null
        const days = Math.floor((new Date(String(p.expiryDate).slice(0, 10)).getTime() - Date.now()) / 86400000)
        return days < 0 ? 'expired' : days <= 30 ? `${days}d left` : null
    }

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {showScanner && (
                <BarcodeScanner
                    onDetected={(barcode) => { setForm(f => ({ ...f, barcode })); setShowScanner(false) }}
                    onClose={() => setShowScanner(false)}
                />
            )}
            {showImport && <ImportProducts onClose={() => setShowImport(false)} onDone={fetchProducts} />}
            {labelFor && <BarcodeLabels products={labelFor} onClose={() => setLabelFor(null)} />}

            {/* Toolbar */}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <input style={{ ...inputStyle, maxWidth: 280 }} placeholder="Search name, barcode or brand" value={query} onChange={e => setQuery(e.target.value)} />
                <select style={{ ...inputStyle, maxWidth: 200 }} value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
                    <option value="">All categories</option>
                    {categories.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <div style={{ flex: 1 }} />
                {selected.size > 0 && (
                    <button style={btnStyle} onClick={() => setLabelFor(selectedProducts)}>🏷 Print labels ({selected.size})</button>
                )}
                <button style={btnStyle} onClick={() => setShowImport(true)}>⬆ Import CSV</button>
                <button style={primaryBtn} onClick={openNew}>+ Add product</button>
            </div>

            {/* Edit / Add modal */}
            {editing && (
                <Modal title={editing === 'new' ? 'Add product' : `Edit ${(editing as Product).name}`} onClose={() => setEditing(null)}>
                    <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                        <Section title="Basics" />
                        <div style={row}>
                            <Field label="Barcode *" flex={1}>
                                <div style={{ display: 'flex', gap: 8 }}>
                                    <input style={inputStyle} value={form.barcode} onChange={set('barcode')} disabled={editing !== 'new'} placeholder="8901234567890" required />
                                    {editing === 'new' && <button type="button" onClick={() => setShowScanner(true)} style={btnStyle}>📷</button>}
                                </div>
                            </Field>
                            <Field label="Product name *" flex={2}><input style={inputStyle} value={form.name} onChange={set('name')} placeholder="e.g. Aashirvaad Atta 5kg" required /></Field>
                        </div>
                        <div style={row}>
                            <Field label="Category"><input style={inputStyle} list="cat-list" value={form.category} onChange={set('category')} placeholder="Grocery, Clothing..." /></Field>
                            <Field label="Brand"><input style={inputStyle} list="brand-list" value={form.brand} onChange={set('brand')} /></Field>
                            <Field label="Unit">
                                <select style={inputStyle} value={form.unit} onChange={set('unit')}>{UNITS.map(u => <option key={u}>{u}</option>)}</select>
                            </Field>
                        </div>
                        <datalist id="cat-list">{categories.map(c => <option key={c} value={c} />)}</datalist>
                        <datalist id="brand-list">{brands.map(b => <option key={b} value={b} />)}</datalist>

                        <Section title="Pricing and tax" />
                        <div style={row}>
                            <Field label="Selling price (₹) *" hint="What the customer pays, GST included"><input style={inputStyle} type="number" step="0.01" min="0" value={form.price} onChange={set('price')} required /></Field>
                            <Field label="MRP (₹)" hint="Printed maximum retail price"><input style={inputStyle} type="number" step="0.01" min="0" value={form.mrp} onChange={set('mrp')} /></Field>
                            <Field label="Cost price (₹)" hint="What you pay, for profit reports"><input style={inputStyle} type="number" step="0.01" min="0" value={form.costPrice} onChange={set('costPrice')} /></Field>
                        </div>
                        <div style={row}>
                            <Field label="GST rate" hint="Current slabs: 0, 5, 18, 40">
                                <select style={inputStyle} value={form.gstRate} onChange={set('gstRate')}>
                                    {GST_RATES.map(r => <option key={r} value={r}>{r}%</option>)}
                                    <optgroup label="Older / special rates">{LEGACY_GST_RATES.map(r => <option key={r} value={r}>{r}%</option>)}</optgroup>
                                </select>
                            </Field>
                            <Field label="HSN code" hint="4, 6 or 8 digits"><input style={inputStyle} inputMode="numeric" maxLength={8} value={form.hsnCode} onChange={set('hsnCode')} placeholder="1101" /></Field>
                        </div>

                        {editing === 'new' && (
                            <>
                                <Section title="Stock" />
                                <div style={row}>
                                    <Field label="Opening stock"><input style={inputStyle} type="number" min="0" value={form.stock} onChange={set('stock')} placeholder="0" /></Field>
                                    <Field label="Low stock alert at"><input style={inputStyle} type="number" min="1" value={form.threshold} onChange={set('threshold')} /></Field>
                                </div>
                            </>
                        )}

                        <Section title="Variants, batch and expiry (optional)" />
                        <div style={row}>
                            <Field label="Size"><input style={inputStyle} value={form.size} onChange={set('size')} placeholder="M, XL, 500ml" /></Field>
                            <Field label="Colour"><input style={inputStyle} value={form.color} onChange={set('color')} /></Field>
                            <Field label="Variant group" hint="Same text on all sizes/colours of one item"><input style={inputStyle} value={form.variantGroup} onChange={set('variantGroup')} placeholder="TSHIRT-01" /></Field>
                        </div>
                        <div style={row}>
                            <Field label="Batch number"><input style={inputStyle} value={form.batchNumber} onChange={set('batchNumber')} /></Field>
                            <Field label="Expiry date"><input style={inputStyle} type="date" value={form.expiryDate} onChange={set('expiryDate')} /></Field>
                        </div>

                        {formError && <div style={{ color: 'var(--red)', fontSize: 13 }}>{formError}</div>}
                        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                            <button type="button" style={btnStyle} onClick={() => setEditing(null)}>Cancel</button>
                            <button type="submit" style={primaryBtn} disabled={saving}>{saving ? 'Saving...' : 'Save product'}</button>
                        </div>
                    </form>
                </Modal>
            )}

            {/* Product Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 20 }}>
                {loading ? (
                    <div style={{ padding: 40, color: 'var(--mut)' }}>Loading catalog...</div>
                ) : visible.length === 0 ? (
                    <div style={{ padding: 40, color: 'var(--mut)' }}>
                        {products.length === 0 ? 'No products yet. Add one, or import your whole catalogue from a CSV.' : 'No products match your search.'}
                    </div>
                ) : visible.map(p => {
                    const exp = expiryState(p)
                    return (
                        <div key={p.id} style={{ background: 'var(--surf)', border: `1px solid ${selected.has(p.id) ? 'var(--blu)' : 'var(--bdr)'}`, borderRadius: 12, padding: 20, display: 'flex', flexDirection: 'column' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12, gap: 8 }}>
                                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontFamily: 'JetBrains Mono', fontSize: 11, color: 'var(--mut)' }}>
                                    <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} /> {p.barcode}
                                </label>
                                <Badge type={p.stock === 0 ? 'error' : p.stock <= p.lowStockThreshold ? 'warning' : 'success'}>
                                    {p.stock === 0 ? 'OUT OF STOCK' : p.stock <= p.lowStockThreshold ? 'LOW STOCK' : 'IN STOCK'}
                                </Badge>
                            </div>
                            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink)' }}>{p.name}</div>
                            <div style={{ fontSize: 12, color: 'var(--mut)', margin: '2px 0 8px', minHeight: 16 }}>
                                {[p.brand, p.category, p.size, p.color].filter(Boolean).join(' · ')}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                                <div style={{ fontFamily: 'Syne', fontWeight: 700, fontSize: 22, color: 'var(--ink)' }}>{money(p.price)}</div>
                                {p.mrp != null && Number(p.mrp) > Number(p.price) && <span style={{ fontSize: 13, color: 'var(--mut)', textDecoration: 'line-through' }}>{money(p.mrp)}</span>}
                                {p.isDiscountActive && p.discountValue && (
                                    <Badge type="info">{p.discountType === 'PERCENTAGE' ? `${p.discountValue}% OFF` : `₹${p.discountValue} OFF`}</Badge>
                                )}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--mut)', marginBottom: 14, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                                <span>GST {p.gstRate ?? 0}%</span>
                                {p.hsnCode ? <span>HSN {p.hsnCode}</span> : <span style={{ color: 'var(--red)' }}>No HSN</span>}
                                {exp && <span style={{ color: 'var(--red)', fontWeight: 700 }}>Expiry: {exp}</span>}
                            </div>
                            <div style={{ marginTop: 'auto', paddingTop: 14, borderTop: '1px solid var(--bdr2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <div style={{ fontSize: 13, color: 'var(--ink2)' }}><strong style={{ color: 'var(--ink)' }}>{p.stock}</strong> {p.unit || 'pcs'} in stock</div>
                                <div style={{ display: 'flex', gap: 12 }}>
                                    <button style={linkBtn} onClick={() => setLabelFor([p])}>Label</button>
                                    <button style={linkBtn} onClick={() => openEdit(p)}>Edit</button>
                                    <button onClick={() => handleDelete(p.id)} style={{ ...linkBtn, color: 'var(--red)' }}>Delete</button>
                                </div>
                            </div>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}

const row: React.CSSProperties = { display: 'flex', gap: 16, flexWrap: 'wrap' }
function Section({ title }: { title: string }) {
    return <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--mut)', textTransform: 'uppercase', borderBottom: '1px solid var(--bdr2)', paddingBottom: 6 }}>{title}</div>
}
