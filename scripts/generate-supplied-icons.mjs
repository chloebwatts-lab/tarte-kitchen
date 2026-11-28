// Home-screen icons cut from artwork Shawna supplied (29 Nov 2026), used
// exactly as sent: square, full bleed, the phone rounds the corners.
// Maskable sizes sit the same artwork at 80% on its own background colour
// so Android's circle mask never clips the lettering.
//
//   Cakes  gold on pale blush  -> public/icons/cakes-*  (Pastry Orders)
//
// Run from the repo root:  node scripts/generate-supplied-icons.mjs
import sharp from "sharp"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const SETS = [{ src: "docs/app-icons/cakes-source.png", prefix: "cakes", bg: "#e9d0cb" }]

for (const { src, prefix, bg } of SETS) {
  const input = path.join(root, src)
  const out = (n) => path.join(root, "public/icons", `${prefix}-${n}`)
  await sharp(input).resize(180, 180).png().toFile(out("apple-touch-icon.png"))
  for (const size of [32, 192, 512]) {
    await sharp(input).resize(size, size).png().toFile(out(`icon-${size}.png`))
  }
  for (const size of [192, 512]) {
    const inner = Math.round(size * 0.8)
    const art = await sharp(input).resize(inner, inner).png().toBuffer()
    await sharp({ create: { width: size, height: size, channels: 3, background: bg } })
      .composite([{ input: art, gravity: "centre" }])
      .png()
      .toFile(out(`maskable-${size}.png`))
  }
  console.log(`wrote public/icons/${prefix}-*`)
}
