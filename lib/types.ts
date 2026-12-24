export type Folder = { id: string; name: string; created_at: string };
export type SessionRow = {
  id: string;
  folder_id: string | null;
  title: string;
  task_text: string;
  rounds: number;
  member_keys: string[];
  status: 'draft' | 'running' | 'done' | string;
  template_key?: string | null;
  current_round?: number;
  title_manual?: boolean;
  auto_approve?: boolean;
  started_at?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
  /** v65: جلسة خاصة — خارج ذاكرة المجلس وكل القوائم */
  is_private?: boolean;
};
export type Preset = { id: string; name: string; member_keys: string[] };

export type MemberKey = 'instinct' | 'gemini' | 'chatgpt' | 'claude' | 'deepseek';

export type Member = {
  key: MemberKey;
  name: string;
  ar: string;
  role: string;
  /** شارة مختصرة تحت الأفاتار */
  tag: string;
  color: string;
};

export const MEMBERS: Member[] = [
  { key: 'instinct', name: 'Instinct', ar: 'إنستنكت', role: 'المنظّم وعضو خامس باحث', tag: 'المنسق', color: '#D4AF37' },
  { key: 'gemini',   name: 'Gemini Pro', ar: 'جيميناي برو', role: 'البحث وصياغة التقرير', tag: 'محلل', color: '#3B82F6' },
  { key: 'chatgpt',  name: 'ChatGPT', ar: 'شات جي بي تي', role: 'المراجعة ومسودة التدقيق', tag: 'أفكار', color: '#10B981' },
  { key: 'claude',   name: 'Claude', ar: 'كلود', role: 'الصياغة والسرد', tag: 'ناقد', color: '#FF6B35' },
  { key: 'deepseek', name: 'DeepSeek', ar: 'ديب سيك', role: 'المنطق والأرقام', tag: 'منطق', color: '#06B6D4' }
];

export const memberByKey = (k: string) => MEMBERS.find((m) => m.key === k);
