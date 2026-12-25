'use client';
/* v65-11: تثبيت شاشة الرئيسية على «الشاشة المرئية» فعليًا.
   لما الكيبورد يفتح على أندرويد، 100dvh ما بتتغيّرش، فالهيدر والشعارات بيطلعوا برّه الشاشة
   ويسيبوا فراغ أسود. الحل: نقيس visualViewport.height ونحطّه في --vvh، والهيدر يفضل flex-shrink:0. */
import { useEffect } from 'react';

export function ViewportFit() {
  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;

    const apply = () => {
      const h = Math.round(vv ? vv.height : window.innerHeight);
      const top = Math.round(vv ? vv.offsetTop : 0);
      root.style.setProperty('--vvh', h + 'px');
      root.style.setProperty('--vvt', top + 'px');
    };

    apply();
    vv?.addEventListener('resize', apply);
    vv?.addEventListener('scroll', apply);
    window.addEventListener('resize', apply);
    window.addEventListener('orientationchange', apply);
    return () => {
      vv?.removeEventListener('resize', apply);
      vv?.removeEventListener('scroll', apply);
      window.removeEventListener('resize', apply);
      window.removeEventListener('orientationchange', apply);
      root.style.removeProperty('--vvh');
      root.style.removeProperty('--vvt');
    };
  }, []);

  return null;
}
