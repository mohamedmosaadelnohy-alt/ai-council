-- «حسم»: تحليل منظم مرة واحدة في نهاية الجولة (JSON) بدل المُقطّع المحلي
alter table public.rounds add column if not exists digest jsonb;
alter table public.rounds add column if not exists digest_at timestamptz;
alter table public.rounds add column if not exists digest_model text;

comment on column public.rounds.digest is 'تحليل «حسم» المنظم: verdict / consensus_percent / consensus_points / disagreements / warnings / ready_action / arena / workspaces / audio_script';
comment on column public.rounds.digest_model is 'الموديل اللي ولّد التحليل (أو local-fallback)';

-- البحث السريع عن جولات فيها تحليل
create index if not exists rounds_digest_idx on public.rounds (session_id) where digest is not null;
