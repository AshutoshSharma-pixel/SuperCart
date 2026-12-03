import { useEffect, useState } from 'react'
import api from '../api/client'
import { Card, Field, inputStyle, btnStyle, money, downloadCsv, errorText } from '../components/ui'

type Tab = 'sales' | 'gst' | 'stock' | 'expiry'

const isoDay = (d: Date) => new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10)
const today = () => isoDay(new Date())
const daysAgo = (n: number) => isoDay(new Date(Date.now() - n * 86400000))

export default function Reports() {
    const [tab, setTab] = useState<Tab>('sales')
    const [from, setFrom] = useState(daysAgo(29))
    const [to, setTo] = useState(today())
    const [data, setData] = useState<any>(null)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)

    useEffect(() => {
        let alive = true
        setLoading(true); setError(''); setData(null)
        const url = tab === 'sales' ? `/inventory/reports/sales?from=${from}&to=${to}`
            : tab === 'gst' ? `/inventory/reports/gst?from=${from}&to=${to}`
            : tab === 'stock' ? '/inventory/reports/stock-valuation'
            : '/inventory/reports/expiry?days=60'
        api.get(url).then(r => alive && setData(r.data)).catch(e => alive && setError(errorText(e, 'Could not load report'))).finally(() => alive && setLoading(false))
        return () => { alive = false }
    }, [tab, from, to])

    const usesRange = tab === 'sales' || tab === 'gst'
    const preset = (n: number) => { setFrom(daysAgo(n)); setTo(today()) }

    const exportCsv = () => {
        if (!data) return
        if (tab === 'sales') downloadCsv(`sales-${from}-to-${to}.csv`, [['Product', 'Barcode', 'Category', 'Units', 'Revenue', 'Est. profit'], ...data.topProducts.map((p: any) => [p.name, p.barcode, p.category, p.units, p.revenue, p.profit ?? ''])])
        if (tab === 'gst') downloadCsv(`gst-summary-${from}-to-${to}.csv`, [['GST rate %', 'HSN', 'Taxable value', 'CGST', 'SGST', 'IGST', 'Total'], ...data.rows.map((r: any) => [r.rate, r.hsn, r.taxable, r.cgst, r.sgst, r.igst, r.total]), ['Total', '', data.totals.taxable, data.totals.cgst, data.totals.sgst, data.totals.igst, data.totals.total]])
        if (tab === 'stock') downloadCsv('stock-valuation.csv', [['Category', 'Products', 'Units', 'Cost value', 'Retail value'], ...data.rows.map((r: any) => [r.category, r.products, r.units, r.costValue, r.retailValue])])
        if (tab === 'expiry') downloadCsv('expiry.csv', [['Product', 'Barcode', 'Batch', 'Expiry', 'Stock'], ...data.items.map((i: any) => [i.name, i.barcode, i.batchNumber ?? '', i.expiryDate, i.stock])])
    }

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {([['sales', 'Sales'], ['gst', 'GST summary'], ['stock', 'Stock value'], ['expiry', 'Expiry']] as [Tab, string][]).map(([k, label]) => (
                    <button key={k} onClick={() => setTab(k)} style={{ ...btnStyle, background: tab === k ? 'var(--accent)' : 'var(--surf)', color: tab === k ? 'white' : 'var(--ink)' }}>{label}</button>
                ))}
            </div>

            {usesRange && (
                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                    <Field label="From" flex={0}><input style={inputStyle} type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} /></Field>
                    <Field label="To" flex={0}><input style={inputStyle} type="date" value={to} min={from} onChange={e => setTo(e.target.value)} /></Field>
                    <button style={btnStyle} onClick={() => preset(6)}>7 days</button>
                    <button style={btnStyle} onClick={() => preset(29)}>30 days</button>
                    <button style={btnStyle} onClick={() => preset(89)}>90 days</button>
                    <div style={{ flex: 1 }} />
                    <button style={btnStyle} onClick={exportCsv} disabled={!data}>⬇ Export CSV</button>
                </div>
            )}
            {!usesRange && <div><button style={btnStyle} onClick={exportCsv} disabled={!data}>⬇ Export CSV</button></div>}

            {error && <div style={{ color: 'var(--red)' }}>{error}</div>}
            {loading && <div style={{ color: 'var(--mut)' }}>Loading...</div>}

            {data && tab === 'sales' && <Sales d={data} />}
            {data && tab === 'gst' && <Gst d={data} from={from} to={to} />}
            {data && tab === 'stock' && <Stock d={data} />}
            {data && tab === 'expiry' && <Expiry d={data} />}
        </div>
    )
}

const th: React.CSSProperties = { textAlign: 'left', padding: '8px 10px', fontSize: 11, color: 'var(--mut)', borderBottom: '1px solid var(--bdr)' }
const td: React.CSSProperties = { padding: '9px 10px', fontSize: 13, borderBottom: '1px solid var(--bdr2)' }
const num: React.CSSProperties = { textAlign: 'right' }

function Stat({ label, value }: { label: string; value: string }) {
    return (
        <div style={{ flex: 1, minWidth: 150, background: 'var(--surf)', border: '1px solid var(--bdr)', borderRadius: 12, padding: 18 }}>
            <div style={{ fontSize: 11, color: 'var(--mut)', fontWeight: 700, letterSpacing: '0.06em' }}>{label}</div>
            <div style={{ fontFamily: 'Syne', fontWeight: 700, fontSize: 22, marginTop: 6 }}>{value}</div>
        </div>
    )
}

function Sales({ d }: { d: any }) {
    const max = Math.max(1, ...d.daily.map((x: any) => x.revenue))
    return (
        <>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                <Stat label="REVENUE" value={money(d.totals.revenue)} />
                <Stat label="ORDERS" value={String(d.totals.orders)} />
                <Stat label="UNITS SOLD" value={String(d.totals.units)} />
                <Stat label="AVG ORDER" value={money(d.totals.averageOrder)} />
                <Stat label="EST. PROFIT" value={d.totals.estimatedProfit == null ? 'Add cost prices' : money(d.totals.estimatedProfit)} />
            </div>
            <Card title="Daily revenue">
                {d.daily.length === 0 ? <div style={{ color: 'var(--mut)' }}>No sales in this period.</div> : (
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 150, overflowX: 'auto' }}>
                        {d.daily.map((x: any) => (
                            <div key={x.day} title={`${x.day}: ${money(x.revenue)} (${x.orders} orders)`} style={{ flex: '1 0 14px', minWidth: 14, background: 'var(--accent)', borderRadius: '4px 4px 0 0', height: `${Math.max(3, (x.revenue / max) * 100)}%` }} />
                        ))}
                    </div>
                )}
            </Card>
            <Card title="Top products">
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={th}>Product</th><th style={th}>Category</th><th style={{ ...th, ...num }}>Units</th><th style={{ ...th, ...num }}>Revenue</th><th style={{ ...th, ...num }}>Est. profit</th></tr></thead>
                    <tbody>{d.topProducts.map((p: any) => (
                        <tr key={p.productId}><td style={td}>{p.name}</td><td style={td}>{p.category}</td><td style={{ ...td, ...num }}>{p.units}</td><td style={{ ...td, ...num }}>{money(p.revenue)}</td><td style={{ ...td, ...num }}>{p.profit == null ? '-' : money(p.profit)}</td></tr>
                    ))}</tbody>
                </table>
            </Card>
            <Card title="By category">
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={th}>Category</th><th style={{ ...th, ...num }}>Units</th><th style={{ ...th, ...num }}>Revenue</th></tr></thead>
                    <tbody>{d.byCategory.map((c: any) => <tr key={c.category}><td style={td}>{c.category}</td><td style={{ ...td, ...num }}>{c.units}</td><td style={{ ...td, ...num }}>{money(c.revenue)}</td></tr>)}</tbody>
                </table>
            </Card>
        </>
    )
}

async function download(path: string, name: string) {
    const { data } = await api.get(path, { responseType: 'blob' })
    const url = URL.createObjectURL(data)
    const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url)
}

function Exports({ from, to }: { from: string; to: string }) {
    const [msg, setMsg] = useState('')
    const [info, setInfo] = useState<any>(null)
    const run = async (fn: () => Promise<void>) => { setMsg(''); try { await fn() } catch (e) { setMsg(errorText(e, 'Export failed')) } }
    return (
        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--bdr2)' }}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Accounting exports for this period</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button style={btnStyle} onClick={() => run(() => download(`/inventory/tally?part=masters&from=${from}&to=${to}`, `tally-masters-${from}-to-${to}.xml`))}>Tally: ledgers (import first)</button>
                <button style={btnStyle} onClick={() => run(() => download(`/inventory/tally?from=${from}&to=${to}`, `tally-sales-${from}-to-${to}.xml`))}>Tally: sales vouchers</button>
                <button style={btnStyle} onClick={() => run(async () => { const { data } = await api.get(`/inventory/einvoice?from=${from}&to=${to}`); setInfo(data) })}>Check e-invoice file</button>
                {info && info.ready > 0 && <button style={btnStyle} onClick={() => run(() => download(`/inventory/einvoice?download=1&from=${from}&to=${to}`, `einvoice-${from}-to-${to}.json`))}>⬇ E-invoice JSON ({info.ready})</button>}
            </div>
            {msg && <div style={{ color: 'var(--red)', fontSize: 13, marginTop: 8 }}>{msg}</div>}
            {info && (
                <div style={{ fontSize: 12, marginTop: 10, lineHeight: 1.6 }}>
                    {info.ready} business invoice(s) ready for upload.
                    {info.incomplete.length > 0 && (
                        <div style={{ color: 'var(--red)' }}>
                            {info.incomplete.length} cannot be exported yet:
                            {info.incomplete.slice(0, 8).map((x: any) => <div key={x.sessionId}>{x.invoiceNumber || `Session ${x.sessionId}`}: missing {x.missing.join(', ')}</div>)}
                        </div>
                    )}
                </div>
            )}
            <div style={{ fontSize: 12, color: 'var(--mut)', marginTop: 8, lineHeight: 1.6 }}>
                The e-invoice file is for upload to the government e-invoice portal (needed only above the turnover limit); SuperCart does not file it for you.
                Tally files import through Tally's Import Data. Ledger names default to Sales, Output CGST, Output SGST, Output IGST and Cash. Ask your accountant to check the first import.
            </div>
        </div>
    )
}

function Gst({ d, from, to }: { d: any; from: string; to: string }) {
    return (
        <>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                <Stat label="INVOICES" value={String(d.invoices)} />
                <Stat label="TAXABLE VALUE" value={money(d.totals.taxable)} />
                <Stat label="CGST" value={money(d.totals.cgst)} />
                <Stat label="SGST" value={money(d.totals.sgst)} />
                <Stat label="IGST" value={money(d.totals.igst)} />
                <Stat label="TOTAL SALES" value={money(d.totals.total)} />
            </div>
            <Card title="Output tax by GST rate and HSN">
                {d.rows.length === 0 ? <div style={{ color: 'var(--mut)' }}>No sales in this period.</div> : (
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <thead><tr><th style={th}>GST rate</th><th style={th}>HSN</th><th style={{ ...th, ...num }}>Taxable value</th><th style={{ ...th, ...num }}>CGST</th><th style={{ ...th, ...num }}>SGST</th><th style={{ ...th, ...num }}>IGST</th><th style={{ ...th, ...num }}>Total</th></tr></thead>
                        <tbody>{d.rows.map((r: any, i: number) => (
                            <tr key={i}><td style={td}>{r.rate}%</td><td style={td}>{r.hsn || <span style={{ color: 'var(--red)' }}>missing</span>}</td><td style={{ ...td, ...num }}>{money(r.taxable)}</td><td style={{ ...td, ...num }}>{money(r.cgst)}</td><td style={{ ...td, ...num }}>{money(r.sgst)}</td><td style={{ ...td, ...num }}>{money(r.igst)}</td><td style={{ ...td, ...num }}>{money(r.total)}</td></tr>
                        ))}</tbody>
                    </table>
                )}
                {d.split && (
                    <div style={{ fontSize: 13, marginTop: 14 }}>
                        Business (B2B) invoices: <b>{d.split.b2b.invoices}</b> worth {money(d.split.b2b.total)} &nbsp;|&nbsp; Walk-in (B2C) invoices: <b>{d.split.b2c.invoices}</b> worth {money(d.split.b2c.total)}
                    </div>
                )}
                <Exports from={from} to={to} />
                <div style={{ fontSize: 12, color: 'var(--mut)', marginTop: 12, lineHeight: 1.6 }}>
                    Tax is calculated from the GST rate and HSN saved on each product at the time of sale (prices include GST). Use this as a working summary for your CA, not as a filed return.
                    Products with a missing HSN or a 0% rate that should be taxed need fixing in Products.
                </div>
            </Card>
        </>
    )
}

function Stock({ d }: { d: any }) {
    return (
        <>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                <Stat label="PRODUCTS" value={String(d.totals.products)} />
                <Stat label="UNITS IN STOCK" value={String(d.totals.units)} />
                <Stat label="VALUE AT COST" value={money(d.totals.costValue)} />
                <Stat label="VALUE AT SELLING PRICE" value={money(d.totals.retailValue)} />
            </div>
            <Card title="Stock value by category">
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={th}>Category</th><th style={{ ...th, ...num }}>Products</th><th style={{ ...th, ...num }}>Units</th><th style={{ ...th, ...num }}>At cost</th><th style={{ ...th, ...num }}>At selling price</th></tr></thead>
                    <tbody>{d.rows.map((r: any) => <tr key={r.category}><td style={td}>{r.category}</td><td style={{ ...td, ...num }}>{r.products}</td><td style={{ ...td, ...num }}>{r.units}</td><td style={{ ...td, ...num }}>{money(r.costValue)}</td><td style={{ ...td, ...num }}>{money(r.retailValue)}</td></tr>)}</tbody>
                </table>
                {d.totals.missingCost > 0 && <div style={{ fontSize: 12, color: 'var(--mut)', marginTop: 10 }}>{d.totals.missingCost} products have no cost price, so "At cost" is understated. Add cost prices or receive a purchase order.</div>}
            </Card>
        </>
    )
}

function Expiry({ d }: { d: any }) {
    return (
        <Card title="Expired and expiring within 60 days">
            {d.items.length === 0 ? <div style={{ color: 'var(--mut)' }}>Nothing is expiring soon. Set an expiry date on a product to track it here.</div> : (
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={th}>Product</th><th style={th}>Batch</th><th style={th}>Expiry</th><th style={{ ...th, ...num }}>Stock</th></tr></thead>
                    <tbody>{d.items.map((i: any) => (
                        <tr key={i.id}><td style={td}>{i.name}</td><td style={td}>{i.batchNumber || '-'}</td>
                            <td style={{ ...td, color: i.expired ? 'var(--red)' : 'inherit', fontWeight: i.expired ? 700 : 400 }}>{String(i.expiryDate).slice(0, 10)}{i.expired ? ' (expired)' : ''}</td>
                            <td style={{ ...td, ...num }}>{i.stock} {i.unit}</td></tr>
                    ))}</tbody>
                </table>
            )}
        </Card>
    )
}
