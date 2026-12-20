/* تقرير الجلسة — نسخة الفنكشن من lib/store2.ts buildReportMarkdown.
   لازم تطابقها حرفيًا؛ اختبار test/actions.mjs بيقارن مخرجات الاتنين. */

const MEMBER_NAMES: Record<string, string> = {
  instinct: 'Instinct',
  gemini: 'Gemini Pro',
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  deepseek: 'DeepSeek'
};

export type ReportMsg = { member_key: string; content: string };
export type ReportAttachment = {
  kind?: string | null;
  title?: string | null;
  url?: string | null;
  status?: string | null;
  final_text?: string | null;
};
export type ReportSession = { title?: string | null; task_text: string; member_keys: string[] };

export function buildReportMarkdown(session: ReportSession, msgs: ReportMsg[], attachments: ReportAttachment[]): string {
  const byMember = (k: string) => msgs.filter((m) => m.member_key === k);
  const name = (k: string) => MEMBER_NAMES[k] ?? k;
  const lines: string[] = [];
  lines.push(`# ${session.title || 'تقرير الجلسة'}`);
  lines.push('');
  lines.push(`**المهمة:** ${session.task_text}`);
  lines.push('');
  if (attachments.length) {
    lines.push('## المرفقات المعتمدة');
    attachments.filter((a) => a.status === 'approved' || a.status === 'cleaned').forEach((a) => {
      lines.push(`- **${a.title ?? a.kind}**${a.url ? ` — ${a.url}` : ''}`);
      if (a.final_text) lines.push(`  - ${a.final_text}`);
    });
    lines.push('');
  }
  lines.push('## آراء الأعضاء');
  session.member_keys.forEach((k) => {
    const own = byMember(k);
    if (!own.length) return;
    lines.push(`### ${name(k)}`);
    own.forEach((m) => lines.push(`- ${m.content}`));
    lines.push('');
  });
  lines.push('## نقاط الاتفاق');
  const allText = msgs.map((m) => m.content).join(' ');
  lines.push(allText.includes('أتفق') ? '- ظهر اتفاق صريح في بعض النقاط، راجع الاقتباسات أعلاه.' : '- لم يُسجَّل اتفاق صريح.');
  lines.push('');
  lines.push('## نقاط الاختلاف');
  lines.push('- راجع المواضع التي ردّ فيها الأعضاء على بعضهم في جولات المناظرة.');
  lines.push('');
  lines.push('## التوصية النهائية');
  lines.push(`- ${msgs.length ? 'بناءً على ' + msgs.length + ' مداخلة مسجّلة، والمصادر المرفقة.' : 'لا توجد مداخلات بعد.'}`);
  lines.push('');
  lines.push('## الخطوات العملية');
  lines.push('1. ...');
  lines.push('');
  lines.push('---');
  lines.push('_تقرير مُجمَّع من مداخلات الأعضاء كما هي، بلا تعديل._');
  return lines.join('\n');
}
