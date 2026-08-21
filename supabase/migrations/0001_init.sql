-- 0001_init.sql
-- 부서 공용 할일 관리 앱 — 초기 스키마 + RLS 정책
-- 출처: prd.md 5.1(테이블) / 5.2(보안 정책). 문구 그대로 실행 가능.

-- ── 테이블 ──────────────────────────────────────────────────

create table members (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(trim(name)) between 1 and 10),
  position   text not null check (position in ('부장','차장','과장','대리','주임','사원')),
  color      text not null,
  created_at timestamptz not null default now(),
  unique (name, position)
);

create table tasks (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(title) <= 100),
  description  text check (char_length(description) <= 500),
  assignee     text not null,
  created_by   text not null,
  category     text,
  priority     text not null default 'medium' check (priority in ('high','medium','low')),
  due_date     date,
  status       text not null default 'todo' check (status in ('todo','in-progress','done')),
  completed_at timestamptz,
  is_deleted   boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  updated_by   text
);

create table comments (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references tasks(id) on delete cascade,
  author     text not null,
  content    text not null check (char_length(content) <= 500),
  created_at timestamptz not null default now()
);

create index on tasks (status);
create index on tasks (assignee);
create index on tasks (due_date);
create index on tasks (is_deleted);

-- ── 보안 정책 (RLS) ─────────────────────────────────────────
-- 로그인이 없는 부서 내부 신뢰 환경 전용 앱이다. 모든 접속자가 동일한
-- anon 사용자로 취급되므로, 사람 단위 접근 통제 대신 아래 두 가지만 강제한다:
--   1) tasks에 delete 정책을 두지 않아 물리 삭제(영구 유실)를 원천 차단 (휴지통은 update로 처리)
--   2) members에 update 정책을 두지 않아 이름·직급 변경(과거 기록과의 불일치)을 차단

alter table members  enable row level security;
alter table tasks    enable row level security;
alter table comments enable row level security;

create policy "m_read"   on members for select using (true);
create policy "m_insert" on members for insert with check (true);
create policy "m_delete" on members for delete using (
  not exists (
    select 1 from tasks
    where (tasks.assignee = members.name || ' ' || members.position
        or tasks.created_by = members.name || ' ' || members.position)
  )
  and not exists (
    select 1 from comments
    where comments.author = members.name || ' ' || members.position
  )
);

create policy "read"   on tasks for select using (true);
create policy "insert" on tasks for insert with check (true);
create policy "update" on tasks for update using (true);
-- delete 정책 없음 (의도됨) — 물리 삭제 차단

create policy "c_read"   on comments for select using (true);
create policy "c_insert" on comments for insert with check (true);
create policy "c_delete" on comments for delete using (true);
