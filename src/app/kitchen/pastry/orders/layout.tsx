import type { Metadata } from "next"

// Pastry Orders home-screen app, "Cakes" (Shawna, 29 Nov 2026): her gold on
// blush artwork, used as supplied. "Add to Home Screen" from this page
// installs Cakes and opens straight on Pastry Orders; the Staff tools app
// and its icon are untouched. Static manifest under /icons, same as Prep.
export const metadata: Metadata = {
  manifest: "/icons/cakes.webmanifest",
  appleWebApp: { capable: true, title: "Cakes", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/cakes-icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/cakes-icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/icons/cakes-apple-touch-icon.png",
  },
}

export default function PastryOrdersLayout({ children }: { children: React.ReactNode }) {
  return children
}
