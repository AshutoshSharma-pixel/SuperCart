import { useEffect, useRef, useState } from 'react'
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'
import { DecodeHintType, BarcodeFormat, NotFoundException } from '@zxing/library'

interface Props {
    onDetected: (barcode: string) => void
    onClose: () => void
}

function createHints() {
    const hints = new Map<DecodeHintType, any>()
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.EAN_13,
        BarcodeFormat.EAN_8,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
        BarcodeFormat.CODE_128,
        BarcodeFormat.CODE_39,
        BarcodeFormat.CODE_93,
        BarcodeFormat.CODABAR,
        BarcodeFormat.ITF,
        BarcodeFormat.QR_CODE,
        BarcodeFormat.DATA_MATRIX,
        BarcodeFormat.AZTEC,
        BarcodeFormat.PDF_417
    ])
    hints.set(DecodeHintType.TRY_HARDER, true)
    return hints
}

export default function BarcodeScanner({ onDetected, onClose }: Props) {
    const videoRef = useRef<HTMLVideoElement>(null)
    const readerRef = useRef<BrowserMultiFormatReader | null>(null)
    const controlsRef = useRef<IScannerControls | null>(null)
    const streamRef = useRef<MediaStream | null>(null)
    const fileInputRef = useRef<HTMLInputElement>(null)
    const [photoError, setPhotoError] = useState<string | null>(null)
    const [cameraError, setCameraError] = useState<string | null>(null)
    const [manual, setManual] = useState('')
    const rafRef = useRef<number | null>(null)

    useEffect(() => {
        let active = true
        async function start() {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        facingMode: { ideal: 'environment' },
                        width: { ideal: 1920 },
                        height: { ideal: 1080 },
                    }
                })
                if (!active) { stream.getTracks().forEach(t => t.stop()); return }
                streamRef.current = stream
                if (videoRef.current) videoRef.current.srcObject = stream

                const track = stream.getVideoTracks()[0]
                if (track) {
                    try {
                        await track.applyConstraints({
                            advanced: [{ focusMode: 'continuous' }]
                        } as any)
                    } catch (e) {
                        console.warn('focusMode not supported by track', e)
                    }
                }

                // Native detector (Chrome on Android/desktop) is far more reliable than zxing on phones
                const BD = (window as any).BarcodeDetector
                if (BD) {
                    try {
                        const detector = new BD({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'codabar', 'itf', 'qr_code'] })
                        const loop = async () => {
                            if (!active || !videoRef.current) return
                            try {
                                if (videoRef.current.readyState >= 2) {
                                    const found = await detector.detect(videoRef.current)
                                    if (found.length && active) {
                                        onDetected(found[0].rawValue)
                                        cleanup()
                                        return
                                    }
                                }
                            } catch (e) { /* keep trying */ }
                            rafRef.current = requestAnimationFrame(loop)
                        }
                        rafRef.current = requestAnimationFrame(loop)
                        return
                    } catch (e) {
                        console.warn('BarcodeDetector unavailable, using zxing', e)
                    }
                }

                const hints = createHints()
                const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 100 })
                readerRef.current = reader
                const controls = await reader.decodeFromVideoElement(videoRef.current!, (result, err) => {
                    if (result && active) {
                        onDetected(result.getText())
                        cleanup()
                    } else if (err && !(err instanceof NotFoundException)) {
                        console.debug('Barcode decode error', err)
                    }
                })
                if (!active) {
                    controls.stop()
                    return
                }
                controlsRef.current = controls
            } catch (e) {
                console.error('Camera error', e)
                const name = (e as any)?.name
                setCameraError(
                    !window.isSecureContext
                        ? 'Camera needs a secure (https) page. Open the deployed portal, not an http address.'
                        : name === 'NotAllowedError'
                            ? 'Camera permission is blocked. Allow it in the browser site settings and reopen.'
                            : 'Could not start the camera. You can take a photo or type the barcode below.'
                )
            }
        }
        start()
        return () => { active = false; cleanup() }
    }, [])

    function cleanup() {
        if (rafRef.current) cancelAnimationFrame(rafRef.current)
        rafRef.current = null
        controlsRef.current?.stop()
        controlsRef.current = null
        streamRef.current?.getTracks().forEach(t => t.stop())
        if (videoRef.current) videoRef.current.srcObject = null
    }

    async function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return

        setPhotoError(null)
        const url = URL.createObjectURL(file)
        try {
            const photoReader = new BrowserMultiFormatReader(createHints())
            const result = await photoReader.decodeFromImageUrl(url)
            onDetected(result.getText())
            cleanup()
        } catch {
            setPhotoError('Could not read this photo. Try again closer and in better light.')
        } finally {
            URL.revokeObjectURL(url)
        }
    }

    return (
        <div style={overlayStyle} onClick={(e) => e.target === e.currentTarget && onClose()}>
            <div style={modalStyle}>
                <div style={headerStyle}>
                    <span style={{ fontFamily: 'Syne', fontWeight: 700, fontSize: 15 }}>Scan Barcode</span>
                    <button onClick={onClose} style={closeBtn}>✕</button>
                </div>
                <div style={{ position: 'relative', background: '#000', aspectRatio: '1' }}>
                    <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    {/* Corner guides */}
                    <div style={crosshairStyle} />
                </div>
                <div style={statusStyle}>
                    <div>Point camera at a barcode to scan</div>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handlePhotoSelected}
                        style={{ display: 'none' }}
                    />
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        style={photoBtnStyle}
                    >
                        Take a photo instead
                    </button>
                    {photoError && <div style={photoErrorStyle}>{photoError}</div>}
                    {cameraError && <div style={photoErrorStyle}>{cameraError}</div>}
                    <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                        <input
                            value={manual}
                            onChange={(e) => setManual(e.target.value.replace(/\s/g, ''))}
                            placeholder="Or type the barcode number"
                            inputMode="numeric"
                            style={{ flex: 1, padding: '8px 10px', fontSize: 13, border: '1px solid #D5D9E5', borderRadius: 8 }}
                        />
                        <button
                            type="button"
                            disabled={manual.length < 4}
                            onClick={() => { onDetected(manual); cleanup() }}
                            style={photoBtnStyle}
                        >
                            Use
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}

const overlayStyle: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, backdropFilter: 'blur(4px)' }
const modalStyle: React.CSSProperties = { background: 'white', borderRadius: 16, width: '100%', maxWidth: 400, overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.3)' }
const headerStyle: React.CSSProperties = { padding: '18px 20px', borderBottom: '1px solid #E8EAF0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }
const closeBtn: React.CSSProperties = { background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: '#8890AA', lineHeight: 1 }
const crosshairStyle: React.CSSProperties = { position: 'absolute', inset: 0, border: '2px solid rgba(200,168,75,0.6)', margin: '25%', borderRadius: 6, boxShadow: '0 0 0 2000px rgba(0,0,0,0.4)' }
const statusStyle: React.CSSProperties = { padding: '14px 20px', textAlign: 'center', fontSize: 13, color: '#8890AA', background: '#F5F6FA', borderTop: '1px solid #E8EAF0' }
const photoBtnStyle: React.CSSProperties = { marginTop: 10, padding: '8px 14px', fontSize: 13, fontWeight: 600, color: '#1A1F3A', background: 'white', border: '1px solid #D5D9E5', borderRadius: 8, cursor: 'pointer' }
const photoErrorStyle: React.CSSProperties = { marginTop: 8, fontSize: 12, color: '#D93025' }
