import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'مجلس الذكاء الاصطناعي',
  description: 'غرفة مجلس خاصة: آراء مستقلة، مناظرة، وتقرير نهائي.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg', apple: '/icon-192.png' }
};

export const viewport: Viewport = {
  themeColor: '#070c16',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
