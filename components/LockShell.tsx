'use client';
import { LockProvider } from '@/lib/lock';
import { LockScreen } from '@/components/LockScreen';

/** يلفّ التطبيق كله بحالة القفل، ويعرض غطاء الشاشة فوق أي صفحة */
export function LockShell({ children }: { children: React.ReactNode }) {
  return (
    <LockProvider>
      {children}
      <LockScreen />
    </LockProvider>
  );
}
