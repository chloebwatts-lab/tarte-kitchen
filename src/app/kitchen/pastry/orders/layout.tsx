import type { Metadata } from "next"

// Pastry Orders home-screen app. Shawna, 2 Dec 2026: the Tarte icon and the
// name "Pastry Orders" (it was "Cakes" with her gold on blush artwork from
// 29 Nov; those files stay in /icons). "Add to Home Screen" from this page
// installs it; it opens full screen straight on Pastry Orders, and sign-in
// brings staff back here. Static manifest under /icons, same as Prep. The
// manifest id is unchanged, so an Android install updates in place.
export const metadata: Metadata = {
  manifest: "/icons/pastry-orders.webmanifest",
  appleWebApp: { capable: true, title: "Pastry Orders", statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: "/icons/apple-touch-icon.png",
  },
}

export default function PastryOrdersLayout({ children }: { children: React.ReactNode }) {
  return children
}
