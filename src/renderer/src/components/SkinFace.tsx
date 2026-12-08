import { useEffect, useRef, useState, type ReactElement } from 'react'

/** Draws the 8x8 face (plus hat layer) of a Minecraft skin from a PNG data URL. */
export function SkinFace({ accountId, size = 40, label }: { accountId: string; size?: number; label: string }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    let live = true
    window.velox.accounts
      .skin(accountId)
      .then((dataUrl) => {
        if (!live) return
        if (!dataUrl) return setMissing(true)
        const img = new Image()
        img.onload = () => {
          const ctx = canvas.current?.getContext('2d')
          if (!live || !ctx) return
          ctx.imageSmoothingEnabled = false
          ctx.clearRect(0, 0, size, size)
          ctx.drawImage(img, 8, 8, 8, 8, 0, 0, size, size) // face
          ctx.drawImage(img, 40, 8, 8, 8, 0, 0, size, size) // hat overlay
        }
        img.onerror = () => live && setMissing(true)
        img.src = dataUrl
      })
      .catch(() => live && setMissing(true))
    return () => { live = false }
  }, [accountId, size])

  return missing
    ? <div className="skin-fallback" style={{ width: size, height: size }} aria-hidden="true">{label.slice(0, 1).toUpperCase()}</div>
    : <canvas ref={canvas} width={size} height={size} className="skin-face" role="img" aria-label={`${label} skin`} />
}
