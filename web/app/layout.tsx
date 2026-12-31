import type { Metadata, Viewport } from 'next'
import './globals.css'

const LOGO = '/images/logo.png'

/** Override with NEXT_PUBLIC_SITE_URL when the app gets a custom domain. */
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://ttcg-covenant.vercel.app'

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: 'Covenant Scripture 2027 | The Transfiguration City Of God Church',
  description:
    'Receive the covenant scripture to carry through 2027, personalise it and download a shareable image. The Transfiguration City Of God Church.',
  applicationName: 'TTCG Covenant',
  manifest: '/icon/site.webmanifest',
  icons: {
    icon: [
      { url: '/icon/favicon-96x96.png', sizes: '96x96', type: 'image/png' },
      { url: '/icon/favicon.svg', type: 'image/svg+xml' },
      { url: '/icon/favicon.ico', rel: 'shortcut icon' },
    ],
    apple: [{ url: '/icon/apple-touch-icon.png', sizes: '180x180' }],
  },
  openGraph: {
    title: 'Covenant Scripture 2027 | TTCG',
    description: 'Choose your personal covenant scripture for 2027.',
    images: [LOGO],
    type: 'website',
  },
  appleWebApp: {
    title: 'TTCG Covenant',
    capable: true,
    statusBarStyle: 'black-translucent',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#2FB37E',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <head>
        {/* Loaded at runtime rather than at build time: a Google Fonts hiccup
            can then never fail `next build`, and the app still renders on the
            fallback stack (Inter -> system sans, Playfair -> Georgia). */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Playfair+Display:ital,wght@0,400;0,600;0,700;0,800;1,400&display=swap"
        />
      </head>
      <body>{children}</body>
    </html>
  )
}
