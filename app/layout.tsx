import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Sans_Arabic } from 'next/font/google';
import './globals.css';
import { LockShell } from '@/components/LockShell';
import { Pwa } from '@/components/Pwa';
import { OpenSessionBridge } from '@/components/OpenSessionBridge';

const plex = IBM_Plex_Sans_Arabic({
  subsets: ['arabic', 'latin'],
  weight: ['300', '400', '500', '600', '700'],
  display: 'swap',
  variable: '--font-plex'
});

export const metadata: Metadata = {
  title: 'مجلس الذكاء الاصطناعي',
  description: 'غرفة مجلس خاصة: آراء مستقلة، مناظرة، وتقرير نهائي.',
  manifest: '/manifest.webmanifest',
  applicationName: 'مجلس الذكاء الاصطناعي',
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'المجلس' },
  icons: { icon: '/icon-192.png?v=3', apple: '/icon-192.png?v=3' }
};

export const viewport: Viewport = {
  themeColor: '#070c16',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover'
};

const boot = `try{var t=localStorage.getItem('ai-council-theme');if(t)document.documentElement.setAttribute('data-theme',t);var z=localStorage.getItem('ai-council-zoom');if(z)document.documentElement.setAttribute('data-zoom',z);}catch(e){}\n/* حقول الكتابة: من غير تدقيق إملائي ولا تصحيح تلقائي — أسماء الأعضاء والمنشن مش أخطاء */\ndocument.addEventListener('focusin',function(e){var el=e.target;if(!el)return;var tg=el.tagName;if(tg==='TEXTAREA'||tg==='INPUT'){try{el.spellcheck=false;el.setAttribute('spellcheck','false');el.setAttribute('autocorrect','off');el.setAttribute('autocapitalize','off');}catch(err){}}},true);`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={plex.variable}>
      <head><script dangerouslySetInnerHTML={{ __html: boot }} /></head>
      <body style={{ fontFamily: 'var(--font-plex), var(--font)' }}>
        <LockShell>{children}</LockShell>
        <Pwa />
        <OpenSessionBridge />
      </body>
    </html>
  );
}
