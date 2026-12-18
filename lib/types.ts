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
  started_at?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
};
export type Preset = { id: string; name: string; member_keys: string[] };

export type MemberKey = 'instinct' | 'gemini' | 'chatgpt' | 'claude' | 'deepseek';

export type Member = {
  key: MemberKey;
  name: string;
  ar: string;
  role: string;
  color: string;
};

export const MEMBERS: Member[] = [
  { key: 'instinct', name: 'Instinct', ar: 'إنستنكت', role: 'المنظّم وعضو خامس باحث', color: '#e2b567' },
  { key: 'gemini',   name: 'Gemini Pro', ar: 'جيميناي برو', role: 'البحث وصياغة التقرير', color: '#5b9cf8' },
  { key: 'chatgpt',  name: 'ChatGPT', ar: 'شات جي بي تي', role: 'المراجعة ومسودة التدقيق', color: '#3ecfbb' },
  { key: 'claude',   name: 'Claude', ar: 'كلود', role: 'الصياغة والسرد', color: '#d99b6c' },
  { key: 'deepseek', name: 'DeepSeek', ar: 'ديب سيك', role: 'المنطق والأرقام', color: '#a78bfa' }
];

export const memberByKey = (k: string) => MEMBERS.find((m) => m.key === k);
