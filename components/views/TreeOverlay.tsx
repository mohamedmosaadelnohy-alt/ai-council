'use client';
/* الغلاف التفاعلي فوق صورة الشجرة. مفيش رسم أغصان هنا: صورة + نقاط.
   بيرجع null لو TREE_ASSET_ENABLED=false، فالخريطة الحالية تفضل شغالة زي ما هي. */
import { BRANCH_ANCHORS, TREE_ASSET_ENABLED, TREE_ASSETS, birdPath, TRUNK_ANCHOR } from '@/lib/treeAssets';

export type OverlayLeaf = { branch: number; text: string; short: string; kind: 'agree' | 'clash' | 'plain' };
export type OverlayBird = { title: string; body: string; branch: number };

const FILL: Record<OverlayLeaf['kind'], string> = { agree: '#3fae72', clash: '#e2604f', plain: '#e2b567' };

export function TreeOverlay({ leaves, birds, onOpen }: {
  leaves: OverlayLeaf[]; birds: OverlayBird[]; onOpen: (t: { title: string; body: string }) => void;
}) {
  if (!TREE_ASSET_ENABLED || !TREE_ASSETS.tree) return null;
  return (
    <div className="tree-img-stage" style={{ position: 'relative', width: '100%', aspectRatio: `1 / ${TREE_ASSETS.aspect}` }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={TREE_ASSETS.tree} alt="شجرة المجلس" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
      {leaves.map((lf, i) => {
        const a = BRANCH_ANCHORS[Math.min(lf.branch, BRANCH_ANCHORS.length - 1)];
        return (
          <button key={i} className="tree-hotspot" onClick={() => onOpen({ title: lf.short, body: lf.text })}
                  style={{ left: `${a.x}%`, top: `${a.y}%`, borderColor: FILL[lf.kind] }}>{lf.short}</button>
        );
      })}
      {birds.map((b, i) => {
        const a = BRANCH_ANCHORS[Math.min(b.branch, BRANCH_ANCHORS.length - 1)];
        const d = birdPath(a);
        return (
          <svg key={i} className="tree-bird-path" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden
               style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
            <path d={d} fill="none" stroke="rgba(226,181,103,.28)" strokeWidth=".4" />
            <circle r="1.4" fill="#e2b567">
              <animateMotion dur={`${6 + i}s`} repeatCount="indefinite" path={d} />
            </circle>
          </svg>
        );
      })}
      <span style={{ display: 'none' }}>{TRUNK_ANCHOR.x}</span>
    </div>
  );
}
