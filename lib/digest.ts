'use client';
/* «حسم»: طبقة قراءة التحليل المنظم (JSON) + محوّلات للواجهات الموجودة.
   لو الـdigest موجود الواجهات بتقرأ منه؛ ولو مش موجود (أو الكوتا خلصت) بترجع للتحليل المحلي زي الأول. */
import { analyze } from '@/lib/views';
import type { Analysis, Arena, Answer, Clash, Point, Warn } from '@/lib/views';

export type DigestPoint = { text: string; members: string[] };
export type DigestItem = { member: string; text: string };
export type Digest = {
  verdict: string;
  consensus_percent: number;
  consensus_points: DigestPoint[];
  disagreements: { topic: string; sides: { member: string; stance: string }[] }[];
  warnings: DigestItem[];
  ready_action: string;
  arena: {
    side_a: string; side_b: string; pivot: string;
    points_a: string[]; points_b: string[];
    winner: string; weight_a: number; weight_b: number; rationale: string;
  };
  workspaces: { ideas: DigestItem[]; steps: DigestItem[]; review: DigestItem[] };
  audio_script: string;
};

export type DigestState = { digest: Digest | null; at: string | null; model: string | null };

/** هل الشكل ده digest صالح للعرض؟ (بنحمي نفسنا من صفوف ناقصة) */
export function isDigest(d: unknown): d is Digest {
  const x = d as Digest;
  return !!x && typeof x === 'object' && typeof x.verdict === 'string' && Array.isArray(x.consensus_points) && !!x.arena && !!x.workspaces;
}

/** تحويل الـdigest لشكل التحليل اللي الواجهات بتستهلكه */
export function digestToAnalysis(d: Digest, answered: number): Analysis {
  const agreements: Point[] = d.consensus_points.map((p) => ({ text: p.text, members: p.members ?? [] }));
  const clashes: Clash[] = d.disagreements.map((x) => ({
    topic: x.topic,
    sides: (x.sides ?? []).map((s) => ({ member: s.member, text: s.stance }))
  }));
  const warnings: Warn[] = d.warnings.map((w) => ({ member: w.member, text: w.text }));
  return {
    agreements,
    clashes,
    warnings,
    nextStep: d.ready_action || d.verdict || '',
    answered: answered || agreements.length
  };
}

/** نسبة التوافق الحقيقية من الـdigest (مش تشابه كلمات) */
export function digestPercent(d: Digest | null): number | null {
  if (!d) return null;
  const n = Math.round(Number(d.consensus_percent));
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
}

/** أرينا من الـdigest بنفس شكل Arena اللي ArenaView بيفهمه */
export function digestToArena(d: Digest, answers: Answer[]): Arena | null {
  const ar = d.arena;
  if (!ar || !ar.side_a || !ar.side_b) return null;
  const textOf = (m: string) => answers.find((a) => a.member === m)?.text ?? '';
  const side = (member: string, points: string[], weight: number) => ({
    member,
    stance: points[0] ?? '',
    points: points.slice(1),
    parts: [{ label: 'الترجيح', value: Math.max(0, Math.min(100, Math.round(weight))), weight: 100 }],
    score: Math.max(0, Math.min(100, Math.round(weight))),
    text: textOf(member)
  });
  const a = side(ar.side_a, ar.points_a ?? [], ar.weight_a);
  const b = side(ar.side_b, ar.points_b ?? [], ar.weight_b);
  const margin = Math.abs(a.score - b.score);
  return {
    a, b,
    pivot: ar.pivot || '',
    pivotA: '', pivotB: '', pivotTerms: [],
    winner: ar.winner && (ar.winner === a.member || ar.winner === b.member) ? ar.winner : (margin >= 4 ? (a.score > b.score ? a.member : b.member) : null),
    margin,
    converged: margin < 4
  };
}

/** مساحات العمل من الـdigest */
export function digestWorkspaces(d: Digest) {
  return [
    { key: 'ideas' as const, title: 'أفكار', items: (d.workspaces.ideas ?? []).slice(0, 8) },
    { key: 'steps' as const, title: 'كود وخطوات', items: (d.workspaces.steps ?? []).slice(0, 8) },
    { key: 'review' as const, title: 'مراجعة ونقد', items: (d.workspaces.review ?? []).slice(0, 8) }
  ];
}

/** نص النشرة الصوتية من الـdigest (مقسم لفقرات قصيرة) */
export function digestAudio(d: Digest): string[] {
  const raw = (d.audio_script || '').trim();
  if (!raw) return [];
  return raw.split(/\n{2,}/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** نفس التحليل المحلي، بيتحسب لما مفيش digest (fallback) */
export const localAnalysis = analyze;
