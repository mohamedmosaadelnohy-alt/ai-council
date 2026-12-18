'use client';
import { useMemo, useRef, useState } from 'react';
import { Sheet } from './Sheet';
import { MEMBERS } from '@/lib/types';
import type { Folder, Preset } from '@/lib/types';
import type { NewSessionInput } from '@/lib/store';
import { useSpeech } from '@/lib/useSpeech';
import { TEMPLATES } from '@/lib/templates';

export function NewSessionSheet({ folders, presets, defaultFolderId, onClose, onCreate, onSavePreset }: {
  folders: Folder[];
  presets: Preset[];
  defaultFolderId: string | null;
  onClose: () => void;
  onCreate: (input: NewSessionInput) => Promise<void>;
  onSavePreset: (name: string, keys: string[]) => Promise<void>;
}) {
  const [task, setTask] = useState('');
  const [title, setTitle] = useState('');
  const [folderId, setFolderId] = useState<string | null>(defaultFolderId);
  const [keys, setKeys] = useState<string[]>(MEMBERS.map((m) => m.key));
  const [rounds, setRounds] = useState(2);
  const [useContext, setUseContext] = useState(false);
  const [contextCard, setContextCard] = useState('');
  const [presetName, setPresetName] = useState('');
  const [showPresetSave, setShowPresetSave] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const baseRef = useRef('');

  const speech = useSpeech((text, final) => {
    const base = baseRef.current ? baseRef.current.trim() + ' ' : '';
    setTask((base + text).slice(0, 4000));
    if (final) baseRef.current = (base + text).slice(0, 4000);
  });

  const allSelected = keys.length === MEMBERS.length;
  const valid = task.trim().length > 2 && keys.length >= 2;
  const counter = useMemo(() => `${keys.length} من ${MEMBERS.length}`, [keys.length]);

  function toggle(k: string) {
    setKeys((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  }
  function applyPreset(p: Preset) { setKeys(p.member_keys.filter((k) => MEMBERS.some((m) => m.key === k))); }

  async function submit() {
    setError(null);
    if (!valid) { setError(keys.length < 2 ? 'اختر عضوين على الأقل.' : 'اكتب المهمة أولًا.'); return; }
    setBusy(true);
    try {
      await onCreate({
        folder_id: folderId,
        title: title.trim(),
        task_text: task.trim(),
        rounds,
        member_keys: keys,
        context_card: useContext && contextCard.trim() ? contextCard.trim() : null
      });
    } catch (e: any) {
      setError(e?.message || 'تعذّر إنشاء الجلسة.');
      setBusy(false);
    }
  }

  return (
    <Sheet title="جلسة جديدة" onClose={onClose}>
      <div className="field">
        <span className="lbl">قالب جاهز</span>
        <div className="presets">
          {TEMPLATES.map((t) => (
            <button key={t.key} type="button" className="btn small ghost" title={t.desc}
                    onClick={() => { setTask(t.task); baseRef.current = t.task; setRounds(t.rounds); setKeys(t.members); }}>
              {t.name}
            </button>
          ))}
        </div>
        <span className="hint">القالب يملأ المهمة والجولات والأعضاء، وتعدّلها بعدها كما تريد.</span>
      </div>
      <label className="field">
        <span className="lbl">المهمة <span className="req">*</span></span>
        <div className="mic-row">
          <textarea className="area" value={task} placeholder="اكتب السؤال أو القرار المطلوب…"
                    onChange={(e) => { setTask(e.target.value); baseRef.current = e.target.value; }} />
          <button type="button" className={`mic ${speech.recording ? 'rec' : ''}`} aria-label="إدخال صوتي"
                  onClick={() => { if (speech.recording) speech.stop(); else { baseRef.current = task; speech.start(); } }}>
            {speech.recording ? '■' : '🎙'}
          </button>
        </div>
        <span className="hint">
          {speech.recording ? 'يستمع… تكلّم بالعربية ثم اضغط ■' : speech.supported ? 'أو استخدم الميكروفون للإدخال الصوتي بالعربية.' : 'الإدخال الصوتي غير مدعوم في هذا المتصفح، اكتب النص.'}
        </span>
        {speech.error && <span className="hint" style={{ color: '#ffb4ad' }}>{speech.error}</span>}
      </label>

      <label className="field">
        <span className="lbl">عنوان مختصر (اختياري)</span>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="يُشتق من المهمة إن تركته فارغًا" />
      </label>

      <label className="field">
        <span className="lbl">المجلد</span>
        <select className="input" value={folderId ?? ''} onChange={(e) => setFolderId(e.target.value || null)}>
          <option value="">بدون مجلد</option>
          {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>

      <div className="field">
        <span className="lbl">الأعضاء <span className="chip">{counter}</span></span>
        <div className="members">
          {MEMBERS.map((m) => (
            <button key={m.key} type="button" className="member" style={{ ['--mc' as any]: m.color }}
                    aria-pressed={keys.includes(m.key)} onClick={() => toggle(m.key)}>
              <span className="dot" />{m.name}{keys.includes(m.key) ? <span className="tick">✓</span> : null}
            </button>
          ))}
        </div>
        <div className="presets">
          <button type="button" className="btn small ghost" onClick={() => setKeys(allSelected ? [] : MEMBERS.map((m) => m.key))}>
            {allSelected ? 'إلغاء تحديد الكل' : 'تحديد الكل'}
          </button>
          {presets.map((p) => (
            <button key={p.id} type="button" className="btn small ghost" onClick={() => applyPreset(p)} title={p.member_keys.join('، ')}>
              {p.name}
            </button>
          ))}
          <button type="button" className="btn small ghost" onClick={() => setShowPresetSave((v) => !v)}>حفظ تشكيلة…</button>
        </div>
        {showPresetSave && (
          <div className="presets">
            <input className="input" style={{ maxWidth: 220 }} value={presetName} onChange={(e) => setPresetName(e.target.value)} placeholder="اسم التشكيلة" />
            <button type="button" className="btn small" onClick={async () => {
              if (!presetName.trim() || keys.length < 2) { setError('اسم التشكيلة وعضوان على الأقل مطلوبان.'); return; }
              await onSavePreset(presetName, keys); setPresetName(''); setShowPresetSave(false);
            }}>حفظ</button>
          </div>
        )}
        <span className="hint">الحد الأدنى عضوان. لا يمكن تعديل الأعضاء بعد بدء الجلسة.</span>
      </div>

      <div className="field">
        <span className="lbl">عدد جولات المناظرة</span>
        <div className="seg">
          {[1, 2, 3, 4].map((n) => (
            <button key={n} type="button" aria-pressed={rounds === n} onClick={() => setRounds(n)}>{n}</button>
          ))}
        </div>
      </div>

      <label className="switch">
        <input type="checkbox" checked={useContext} onChange={(e) => setUseContext(e.target.checked)} />
        إرفاق بطاقة سياق شخصي (اختياري، بلا أسرار)
      </label>
      {useContext && (
        <textarea className="area" value={contextCard} onChange={(e) => setContextCard(e.target.value)}
                  placeholder="خلفية، قيود، أرقام، جمهور…" style={{ minHeight: 78 }} />
      )}

      {error && <div className="err" style={{ marginTop: 12 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button className="btn primary" onClick={submit} disabled={busy || !valid}>{busy ? 'جارٍ الإنشاء…' : 'أنشئ الجلسة'}</button>
        <button className="btn ghost" onClick={onClose}>إلغاء</button>
      </div>
    </Sheet>
  );
}
