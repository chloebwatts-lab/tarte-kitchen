"use client"

/**
 * Functions: a manager adds a setup photo from their phone. The photo is made
 * smaller in the browser first (longest side 1600px, JPEG), so it stays well
 * under the 2 MB the server takes.
 */

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { addSetupPhoto } from "@/lib/actions/fn"

const MAX_SIDE = 1600
const MAX_CHARS = 2_700_000

async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new window.Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error("That file could not be opened as a photo. Try a JPEG or PNG."))
      i.src = url
    })
    const w0 = img.naturalWidth || img.width
    const h0 = img.naturalHeight || img.height
    const scale = Math.min(1, MAX_SIDE / Math.max(w0, h0))
    const w = Math.max(1, Math.round(w0 * scale))
    const h = Math.max(1, Math.round(h0 * scale))
    const canvas = document.createElement("canvas")
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("This browser cannot resize photos. Try another browser.")
    ctx.fillStyle = "#fff"
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    let q = 0.8
    let out = canvas.toDataURL("image/jpeg", q)
    while (out.length > MAX_CHARS && q > 0.4) {
      q -= 0.15
      out = canvas.toDataURL("image/jpeg", q)
    }
    if (out.length > MAX_CHARS) throw new Error("That photo is still too big after resizing. Try a smaller one.")
    return out
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function SetupUploader({ styles }: { styles: string[] }) {
  const router = useRouter()
  const [busy, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [style, setStyle] = useState(styles[0] ?? "High Tea")
  const [caption, setCaption] = useState("")
  const [photo, setPhoto] = useState("")
  const [working, setWorking] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState("")
  const fileRef = useRef<HTMLInputElement>(null)

  async function pick(file: File | undefined) {
    setError("")
    setDone("")
    setPhoto("")
    if (!file) return
    if (!file.type.startsWith("image/") && file.type !== "") return setError("Choose a photo.")
    setWorking(true)
    try {
      setPhoto(await shrink(file))
    } catch (e) {
      setError(e instanceof Error ? e.message : "That photo could not be read.")
    } finally {
      setWorking(false)
    }
  }

  function save() {
    if (!photo) return setError("Choose a photo first.")
    if (!style.trim()) return setError("Say which style it is for.")
    setError("")
    start(async () => {
      const r = await addSetupPhoto(style.trim(), caption, photo)
      if (!r.ok) {
        setError(r.error)
        return
      }
      setPhoto("")
      setCaption("")
      if (fileRef.current) fileRef.current.value = ""
      setDone(`Added to ${style.trim()}.`)
      router.refresh()
    })
  }

  if (!open)
    return (
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" className="fx-btn dark" onClick={() => setOpen(true)}>
          + Add a setup photo
        </button>
        {done && <span style={{ color: "#fff", fontSize: 13 }}>{done}</span>}
      </div>
    )

  return (
    <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <span className="fx-caps gold">Add a setup photo</span>
      <label className="fx-label">Photo</label>
      <input ref={fileRef} className="fx-input" type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} />
      {working && <span className="fx-small fx-mute">Getting the photo ready...</span>}
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="The photo you chose" style={{ width: "100%", maxHeight: 260, objectFit: "cover", borderRadius: 12, marginTop: 8 }} />
      )}
      <label className="fx-label">Style</label>
      <input className="fx-input" list="fxs-styles" value={style} onChange={(e) => setStyle(e.target.value)} />
      <datalist id="fxs-styles">
        {styles.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <label className="fx-label">Caption</label>
      <input className="fx-input" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="White linen, brass candle holders, greenery runner." />
      {error && <div className="fx-allergy" style={{ marginTop: 8, fontSize: 13 }}>{error}</div>}
      {done && <div className="fx-small" style={{ color: "#3D5A2A", marginTop: 6 }}>{done}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button type="button" className="fx-btn dark" disabled={busy || working || !photo} onClick={save}>
          {busy ? "Adding..." : "Add photo"}
        </button>
        <button type="button" className="fx-btn" onClick={() => (setOpen(false), setPhoto(""), setError(""))}>
          Close
        </button>
      </div>
    </div>
  )
}
