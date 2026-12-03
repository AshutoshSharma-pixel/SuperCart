import { useEffect, useRef, useState } from 'react'
import JsBarcode from 'jsbarcode'
import type { Product } from '../types'
import { Modal, btnStyle, primaryBtn, Field, inputStyle } from './ui'

function Label({ product, copies: _c }: { product: Product; copies: number }) {
    const ref = useRef<SVGSVGElement>(null)
    useEffect(() => {
        if (!ref.current) return
        const code = product.barcode
        const format = /^\d{13}$/.test(code) ? 'EAN13' : /^\d{8}$/.test(code) ? 'EAN8' : /^\d{12}$/.test(code) ? 'UPC' : 'CODE128'
        try {
            JsBarcode(ref.current, code, { format, width: 1.6, height: 38, fontSize: 11, margin: 0, displayValue: true })
        } catch {
            try { JsBarcode(ref.current, code, { format: 'CODE128', width: 1.6, height: 38, fontSize: 11, margin: 0 }) } catch { /* unprintable */ }
        }
    }, [product.barcode])
    return <svg ref={ref} />
}

export default function BarcodeLabels({ products, onClose }: { products: Product[]; onClose: () => void }) {
    const [copies, setCopies] = useState('1')
    const [showPrice, setShowPrice] = useState(true)
    const n = Math.min(Math.max(parseInt(copies) || 1, 1), 100)
    const list = products.flatMap(p => Array.from({ length: n }, () => p))

    return (
        <Modal title={`Print barcode labels (${list.length})`} onClose={onClose} width={860}>
            <style>{`@media print { body * { visibility: hidden !important } #label-sheet, #label-sheet * { visibility: visible !important } #label-sheet { position: absolute; left: 0; top: 0; width: 100%; } }`}</style>
            <div className="no-print" style={{ display: 'flex', gap: 16, alignItems: 'flex-end', marginBottom: 16, flexWrap: 'wrap' }}>
                <Field label="Copies of each label" flex={0}>
                    <input style={{ ...inputStyle, width: 120 }} type="number" min={1} max={100} value={copies} onChange={e => setCopies(e.target.value)} />
                </Field>
                <label style={{ fontSize: 13, display: 'flex', gap: 8, alignItems: 'center', paddingBottom: 10 }}>
                    <input type="checkbox" checked={showPrice} onChange={e => setShowPrice(e.target.checked)} /> Show price
                </label>
                <button style={primaryBtn} onClick={() => window.print()}>🖨 Print</button>
                <button style={btnStyle} onClick={onClose}>Close</button>
            </div>
            <div style={{ fontSize: 12, color: 'var(--mut)', marginBottom: 12 }}>
                Tip: in the print dialog choose your label printer or A4 sticker sheet, and set margins to None.
            </div>
            <div id="label-sheet" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, 200px)', gap: 8 }}>
                {list.map((p, i) => (
                    <div key={i} style={{ width: 200, border: '1px dashed #bbb', padding: 8, textAlign: 'center', background: 'white', color: 'black', pageBreakInside: 'avoid', boxSizing: 'border-box' }}>
                        <div style={{ fontSize: 11, fontWeight: 700, lineHeight: 1.2, height: 26, overflow: 'hidden' }}>{p.name}{p.size ? ` · ${p.size}` : ''}</div>
                        <Label product={p} copies={n} />
                        {showPrice && <div style={{ fontSize: 13, fontWeight: 800 }}>{p.mrp && Number(p.mrp) > Number(p.price) ? <span style={{ fontWeight: 400, textDecoration: 'line-through', marginRight: 6 }}>₹{p.mrp}</span> : null}₹{p.price}</div>}
                    </div>
                ))}
            </div>
        </Modal>
    )
}
