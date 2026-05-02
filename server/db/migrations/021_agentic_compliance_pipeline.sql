-- 021_agentic_compliance_pipeline.sql
-- Purpose: Evidence-first agent crew pipeline with strict tenant isolation and immutable citation hit ledger.

begin;

create extension if not exists pgcrypto;

create table if not exists public.agent_workflows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  workspace_id uuid,
  name text not null,
  status text not null default 'active' check (status in ('active', 'paused', 'archived')),
  pipeline_mode text not null check (pipeline_mode in ('audit', 'velocity', 'growth')),
  topical_clusters jsonb not null default '[]'::jsonb,
  schedule_cron text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.agent_data_sources (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references public.agent_workflows(id) on delete cascade,
  provider text not null check (provider in ('reddit', 'quora', 'hn', 'linkedin', 'web')),
  config jsonb not null default '{}'::jsonb,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (workflow_id, provider)
);

create table if not exists public.discovery_threads (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references public.agent_workflows(id) on delete cascade,
  source_provider text not null,
  source_thread_id text not null,
  title text not null,
  url text not null,
  author_handle text,
  comment_count integer not null default 0,
  thread_created_at timestamptz,
  discovered_at timestamptz not null default now(),
  intent_score numeric(5,2) not null default 0,
  status text not null default 'queued' check (status in ('queued', 'drafted', 'approved', 'rejected', 'posted')),
  raw_payload jsonb not null default '{}'::jsonb,
  unique (source_provider, source_thread_id)
);

create table if not exists public.evidence_drafts (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references public.agent_workflows(id) on delete cascade,
  discovery_thread_id uuid references public.discovery_threads(id) on delete set null,
  scan_id uuid,
  draft_markdown text not null,
  evidence_json jsonb not null default '[]'::jsonb,
  forensic_mode boolean not null default true,
  review_state text not null default 'pending' check (review_state in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.agent_posts (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references public.agent_workflows(id) on delete cascade,
  draft_id uuid not null references public.evidence_drafts(id) on delete restrict,
  provider text not null,
  external_post_id text,
  post_url text,
  posted_by_user_id uuid not null references public.users(id) on delete cascade,
  posted_at timestamptz not null default now(),
  status text not null default 'published' check (status in ('published', 'deleted', 'failed')),
  unique (provider, external_post_id)
);

create table if not exists public.citation_hit_checks (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references public.agent_workflows(id) on delete cascade,
  post_id uuid not null references public.agent_posts(id) on delete cascade,
  scan_id uuid,
  model_provider text not null,
  query text not null,
  cited boolean not null,
  citation_url text,
  confidence numeric(5,2) not null default 0,
  checked_at timestamptz not null default now(),
  evidence_hash text not null,
  check_payload jsonb not null default '{}'::jsonb
);

create table if not exists public.agent_event_log (
  id bigserial primary key,
  workflow_id uuid not null references public.agent_workflows(id) on delete cascade,
  actor_user_id uuid references public.users(id) on delete set null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_agent_workflows_user on public.agent_workflows(user_id);
create index if not exists idx_discovery_threads_workflow_status on public.discovery_threads(workflow_id, status);
create index if not exists idx_evidence_drafts_workflow_review_state on public.evidence_drafts(workflow_id, review_state);
create index if not exists idx_posts_workflow_posted_at on public.agent_posts(workflow_id, posted_at desc);
create index if not exists idx_hit_checks_post_checked_at on public.citation_hit_checks(post_id, checked_at desc);

alter table public.agent_workflows enable row level security;
alter table public.agent_data_sources enable row level security;
alter table public.discovery_threads enable row level security;
alter table public.evidence_drafts enable row level security;
alter table public.agent_posts enable row level security;
alter table public.citation_hit_checks enable row level security;
alter table public.agent_event_log enable row level security;

create policy if not exists "agent_workflows_select_own" on public.agent_workflows
  for select using (auth.uid() = user_id);
create policy if not exists "agent_workflows_mutate_own" on public.agent_workflows
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy if not exists "agent_data_sources_owner" on public.agent_data_sources
  for all using (
    exists (select 1 from public.agent_workflows w where w.id = workflow_id and w.user_id = auth.uid())
  ) with check (
    exists (select 1 from public.agent_workflows w where w.id = workflow_id and w.user_id = auth.uid())
  );

create policy if not exists "discovery_threads_owner" on public.discovery_threads
  for all using (
    exists (select 1 from public.agent_workflows w where w.id = workflow_id and w.user_id = auth.uid())
  ) with check (
    exists (select 1 from public.agent_workflows w where w.id = workflow_id and w.user_id = auth.uid())
  );

create policy if not exists "evidence_drafts_owner" on public.evidence_drafts
  for all using (
    exists (select 1 from public.agent_workflows w where w.id = workflow_id and w.user_id = auth.uid())
  ) with check (
    exists (select 1 from public.agent_workflows w where w.id = workflow_id and w.user_id = auth.uid())
  );

create policy if not exists "agent_posts_owner" on public.agent_posts
  for all using (
    exists (select 1 from public.agent_workflows w where w.id = workflow_id and w.user_id = auth.uid())
  ) with check (
    exists (select 1 from public.agent_workflows w where w.id = workflow_id and w.user_id = auth.uid())
  );

create policy if not exists "citation_hit_checks_owner" on public.citation_hit_checks
  for all using (
    exists (select 1 from public.agent_workflows w where w.id = workflow_id and w.user_id = auth.uid())
  ) with check (
    exists (select 1 from public.agent_workflows w where w.id = workflow_id and w.user_id = auth.uid())
  );

create policy if not exists "agent_event_log_owner" on public.agent_event_log
  for select using (
    exists (select 1 from public.agent_workflows w where w.id = workflow_id and w.user_id = auth.uid())
  );

-- Event log immutability for clients (append-only via service role).
create policy if not exists "agent_event_log_insert_service_only" on public.agent_event_log
  for insert with check (auth.role() = 'service_role');
create policy if not exists "agent_event_log_no_update" on public.agent_event_log
  for update using (false);
create policy if not exists "agent_event_log_no_delete" on public.agent_event_log
  for delete using (false);

commit;
