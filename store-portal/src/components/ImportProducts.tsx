import { useState } from 'react'
import { readSheet } from 'read-excel-file/browser'
import api from '../api/client'
import { Modal, btnStyle, primaryBtn, parseCsv, downloadCsv, errorText } from './ui'

const COLUMNS = ['barcode', 'name', 'price', 'mrp', 'costPrice', 'stock', 'category', 'brand', 'hsnCode', 'gstRate', 'unit', 'size', 'color', 'variantGroup', 'batchNumber', 'expiryDate', 'lowStockThreshold']

// Friendly header names people commonly use in sheets -> our field names
const ALIASES: Record<string, string> = {
    barcode: 'barcode', 'bar code': 'barcode', ean: 'barcode', sku: 'barcode', code: 'barcode',
    name: 'name', 'product name': 'name', product: 'name', item: 'name', 'item name': 'name',
    price: 'price', 'selling price': 'price', sp: 'price', rate: 'price',
    mrp: 'mrp', 'cost price': 'costPrice', costprice: 'costPrice', cost: 'costPrice', 'purchase price': 'costPrice',
    stock: 'stock', quantity: 'stock', qty: 'stock', 'opening stock': 'stock',
    category: 'category', brand: 'brand', hsn: 'hsnCode', 'hsn code': 'hsnCode', hsncode: 'hsnCode',
    gst: 'gstRate', 'gst rate': 'gstRate', 'gst %': 'gstRate', gstrate: 'gstRate', tax: 'gstRate',
    unit: 'unit', size: 'size', color: 'color', colour: 'color',
    'variant group': 'variantGroup', variantgroup: 'variantGroup',
    'batch': 'batchNumber', 'batch number': 'batchNumber', batchnumber: 'batchNumber',
    expiry: 'expiryDate', 'expiry date': 'expiryDate', expirydate: 'expiryDate',
    'low stock threshold': 'lowStockThreshold', lowstockthreshold: 'lowStockThreshold', 'reorder level': 'lowStockThreshold',
}

interface Result { line: number; barcode: string | null; status: 'created' | 'updated' | 'error'; error?: string }

export default function ImportProducts({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
    const [rows, setRows] = useState<Record<string, string>[]>([])
    const [fileName, setFileName] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [summary, setSummary] = useState<{ created: number; updated: number; failed: number; results: Result[] } | null>(null)

    const template = () => downloadCsv('supercart-products-template.csv', [
        COLUMNS,
        ['8901234567890', 'Atta 5kg', 240, 260, 205, 20, 'Grocery', 'Aashirvaad', '1101', 5, 'pack', '', '', '', '', '', 5],
        ['8909876543210', 'Cotton T-shirt', 499, 599, 280, 10, 'Clothing', 'Roadster', '6109', 5, 'pcs', 'M', 'Blue', 'TSHIRT-01', '', '', 3],
    ])

    const onFile = async (file?: File) => {
        setError(''); setSummary(null); setRows([])
        if (!file) return
        setFileName(file.name)
        let table: string[][]
        if (/\.xlsx$/i.test(file.name)) {
            try {
                const sheet = await readSheet(file)
                table = sheet.map(r => r.map(c => {
                    if (c === null || c === undefined) return ''
                    if (c instanceof Date) return c.toISOString().slice(0, 10)
                    return String(c)
                }))
            } catch {
                setError('Could not read that Excel file. Make sure it is a .xlsx file (not .xls) and try again.')
                return
            }
        } else if (/\.(csv|txt)$/i.test(file.name)) {
            table = parseCsv(await file.text())
        } else {
            setError('Please upload an Excel (.xlsx) or CSV file. Older .xls files: open them in Excel and Save As .xlsx.')
            return
        }
        if (table.length < 2) { setError('The file has no data rows.'); return }
        const headers = table[0].map(h => ALIASES[h.trim().toLowerCase()] || null)
        if (!headers.includes('barcode') || !headers.includes('price')) {
            setError('The first row must have at least "barcode" and "price" columns. Download the template to see the format.')
            return
        }
        const out = table.slice(1).map(r => {
            const o: Record<string, string> = {}
            headers.forEach((h, i) => { if (h && r[i] !== undefined && r[i].trim() !== '') o[h] = r[i].trim() })
            return o
        })
        if (out.length > 2000) { setError('Please import at most 2000 rows at a time.'); return }
        setRows(out)
    }

    const run = async () => {
        setBusy(true); setError('')
        try {
            const { data } = await api.post('/products/bulk', { rows })
            setSummary(data)
            if (data.created + data.updated > 0) onDone()
        } catch (e) {
            setError(errorText(e, 'Import failed'))
        } finally { setBusy(false) }
    }

    return (
        <Modal title="Import products from Excel or CSV" onClose={onClose}>
            <div style={{ fontSize: 13, color: 'var(--ink2)', lineHeight: 1.6, marginBottom: 16 }}>
                New barcodes are added with their opening stock. Barcodes you already have get their name, price and details updated (stock is left as it is).
                Only <b>barcode</b> and <b>price</b> are required to match; <b>name</b> is required for new products.
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
                <button style={btnStyle} onClick={template}>⬇ Download template</button>
                <label style={{ ...btnStyle, display: 'inline-block' }}>
                    Choose Excel or CSV file
                    <input type="file" accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style={{ display: 'none' }} onChange={e => onFile(e.target.files?.[0])} />
                </label>
                {fileName && <span style={{ alignSelf: 'center', fontSize: 13, color: 'var(--mut)' }}>{fileName}</span>}
            </div>
            {error && <div style={{ color: 'var(--red)', fontSize: 13, marginBottom: 12 }}>{error}</div>}

            {rows.length > 0 && !summary && (
                <>
                    <div style={{ fontSize: 13, marginBottom: 8 }}><b>{rows.length}</b> rows ready. Preview of the first 5:</div>
                    <div style={{ overflowX: 'auto', border: '1px solid var(--bdr)', borderRadius: 8, marginBottom: 16 }}>
                        <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                            <thead><tr>{['barcode', 'name', 'price', 'stock', 'category', 'hsnCode', 'gstRate'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                            <tbody>{rows.slice(0, 5).map((r, i) => (
                                <tr key={i}>{['barcode', 'name', 'price', 'stock', 'category', 'hsnCode', 'gstRate'].map(h => <td key={h} style={td}>{r[h] || ''}</td>)}</tr>
                            ))}</tbody>
                        </table>
                    </div>
                    <button style={primaryBtn} disabled={busy} onClick={run}>{busy ? 'Importing...' : `Import ${rows.length} products`}</button>
                </>
            )}

            {summary && (
                <div>
                    <div style={{ fontSize: 14, marginBottom: 12 }}>
                        <b style={{ color: 'var(--grn, #16a34a)' }}>{summary.created} added</b>, <b>{summary.updated} updated</b>, <b style={{ color: summary.failed ? 'var(--red)' : 'inherit' }}>{summary.failed} skipped</b>
                    </div>
                    {summary.failed > 0 && (
                        <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--bdr)', borderRadius: 8, fontSize: 12 }}>
                            {summary.results.filter(r => r.status === 'error').map(r => (
                                <div key={r.line} style={{ padding: '8px 12px', borderBottom: '1px solid var(--bdr2)' }}>
                                    Row {r.line + 1}{r.barcode ? ` (${r.barcode})` : ''}: {r.error}
                                </div>
                            ))}
                        </div>
                    )}
                    <div style={{ marginTop: 16 }}><button style={primaryBtn} onClick={onClose}>Done</button></div>
                </div>
            )}
        </Modal>
    )
}
const th: React.CSSProperties = { textAlign: 'left', padding: '8px 10px', background: 'var(--bg)', borderBottom: '1px solid var(--bdr)', fontWeight: 700 }
const td: React.CSSProperties = { padding: '6px 10px', borderBottom: '1px solid var(--bdr2)', whiteSpace: 'nowrap', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis' }
