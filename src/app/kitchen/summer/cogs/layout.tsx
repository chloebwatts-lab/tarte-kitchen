import type { Metadata } from "next"

// Currumbin COGS home-screen app: gold COGS on charcoal (Chloe, 21 Dec 2026:
// "a tile for their phone, like home page"). "Add to Home Screen" from this
// page installs it and opens straight on the spend caps (still behind the
// staff sign-in). Same pattern as the Sales app in
// src/app/kitchen/managers/sales/layout.tsx.
export const metadata: Metadata = {
  manifest: "/icons/cogs.webmanifest",
  appleWebApp: { capable: true, title: "COGS", statusBarStyle: "default" },
  icons: { apple: "/icons/cogs-apple-touch-icon.png" },
}

export default function CurrumbinCogsLayout({ children }: { children: React.ReactNode }) {
  return children
}
