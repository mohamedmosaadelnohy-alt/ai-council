export type Round = { id: string; session_id: string; idx: number; kind: string; started_at: string | null; closed_at: string | null;
  /** v65-21: نص رسالة محمد اللي بدأت الجولة — عشان الشات يرجّعه لو صف chat_messages ضاع */
  user_text?: string | null };
export type Msg = {
  id: string; session_id: string; round_id: string | null; member_key: string;
  role: string; content: string; sources: any; confidence: string | null;
  source_mode: string; captured_at: string;
  /** v65-24: مسار MP3 على Storage لو اتولّد صوت للرد ده */
  audio_url?: string | null;
  audio_voice?: string | null;
  /** v65-28: كارت معاينة اللينك المحفوظ على الرسالة */
  link_preview?: any;
};
export type Attachment = {
  id: string; session_id: string; kind: string; source: string; title: string | null;
  url: string | null; storage_path: string | null; mime_type: string | null; size_bytes: number | null;
  status: string; instinct_transcript: string | null; gemini_review: string | null; final_text: string | null;
  auto_approve_at: string | null; timer_paused: boolean; approved_at: string | null;
  approved_by: string | null; cleaned_at: string | null; created_at: string;
};
export type Job = {
  id: string; session_id: string; round_id: string | null; member_key: string | null;
  kind: string; status: string; prompt: string; created_at: string;
};
