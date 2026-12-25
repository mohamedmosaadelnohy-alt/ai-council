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
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover'
};

/* v65-7: theme-color واحد فقط (بدون media) + color-scheme متزامن قبل أول رسم،
   عشان أيقونات الساعة/البطارية ما تبقاش سودا على خلفية غامقة لما نظام الموبايل فاتح. */
const boot = `try{var t=localStorage.getItem('ai-council-theme')||'dark';if(t!=='dark'&&t!=='warm'&&t!=='white')t='dark';document.documentElement.setAttribute('data-theme',t);var z=localStorage.getItem('ai-council-zoom');if(z)document.documentElement.setAttribute('data-zoom',z);var map={dark:'#0b0f17',warm:'#F6F1E7',white:'#FFFFFF'};var dark=t==='dark';var ms=document.querySelectorAll('meta[name="theme-color"]');for(var i=1;i<ms.length;i++){ms[i].parentNode.removeChild(ms[i]);}var m=ms[0];if(m){m.removeAttribute('media');m.setAttribute('content',map[t]);}var cs=document.querySelector('meta[name="color-scheme"]');if(cs)cs.setAttribute('content',dark?'dark':'light');document.documentElement.style.colorScheme=dark?'dark':'light';}catch(e){}try{var q=location.search||'';var pth=location.pathname||'/';if(pth.indexOf('/share')!==0&&/[?&](title|text|url|share|media)=/.test(q)){var p=new URLSearchParams(q);if(p.get('title')||p.get('text')||p.get('url')||p.get('share')==='1'||p.get('media')==='1'){sessionStorage.setItem('council_share_pending',JSON.stringify({title:p.get('title'),text:p.get('text'),url:p.get('url'),share:p.get('share'),media:p.get('media'),at:Date.now()}));if(p.get('title')||p.get('text')||p.get('url')){location.replace('/share/?'+(q.charAt(0)==='?'?q.slice(1):q));}}}}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={plex.variable}>
      <head>
        <meta name="theme-color" content="#0b0f17" />
        <meta name="color-scheme" content="dark" />
        <script dangerouslySetInnerHTML={{ __html: boot }} />
      </head>
      <body style={{ fontFamily: 'var(--font-plex), var(--font)' }}>
        <LockShell>{children}</LockShell>
        <Pwa />
        <OpenSessionBridge />
      </body>
    </html>
  );
}
