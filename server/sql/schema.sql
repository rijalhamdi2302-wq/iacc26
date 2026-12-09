-- Live Voting IACC 26' schema. Run once in Supabase SQL Editor.
-- Safe to re-run: uses IF NOT EXISTS.

create extension if not exists pgcrypto;

create table if not exists rounds (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null check (category in ('azan', 'nasheed')),
  status text not null default 'draft'
    check (status in ('draft', 'lobby', 'open', 'closed', 'revealed')),
  join_code text not null,
  duration_seconds int not null default 1800 check (duration_seconds between 10 and 14400),
  opened_at timestamptz,
  closes_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists candidates (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds(id) on delete cascade,
  name text not null,
  subtitle text,
  photo_url text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists voters (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds(id) on delete cascade,
  full_name text not null,
  student_id text not null,
  extra jsonb not null default '{}'::jsonb,
  ip_hash text,
  user_agent text,
  created_at timestamptz not null default now(),
  unique (round_id, student_id)
);

create table if not exists votes (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds(id) on delete cascade,
  voter_id uuid not null references voters(id) on delete cascade,
  candidate_id uuid not null references candidates(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (round_id, voter_id) -- the hard guarantee: one vote per voter per round
);

create index if not exists candidates_round_idx on candidates (round_id, sort_order);
create index if not exists voters_round_idx on voters (round_id);
create index if not exists votes_round_candidate_idx on votes (round_id, candidate_id);

-- Only the server (service role key) touches these tables. RLS on, no policies.
alter table rounds enable row level security;
alter table candidates enable row level security;
alter table voters enable row level security;
alter table votes enable row level security;
