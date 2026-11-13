-- In-app notifications: task assigned, new comment, due soon / overdue.
-- Rows are written only by security-definer triggers / RPCs (no INSERT policy);
-- users can read, mark-read and delete their own.

create table if not exists public.notifications (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  type         text not null check (type in ('task_assigned', 'task_comment', 'task_due_soon', 'task_overdue')),
  task_id      uuid references public.tasks (id) on delete cascade,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  actor_id     uuid references auth.users (id) on delete set null,
  title        text not null,
  body         text not null default '',
  dedupe_key   text,
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
create unique index if not exists notifications_dedupe_idx
  on public.notifications (user_id, dedupe_key) where dedupe_key is not null;

alter table public.notifications enable row level security;

drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications
  for select to authenticated using (user_id = auth.uid());

drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_delete_own on public.notifications
  for delete to authenticated using (user_id = auth.uid());

-- ─── Trigger: task assigned ──────────────────────────────────────────────────
create or replace function public.notify_task_assigned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.assignee_id is not null
     and new.assignee_id is distinct from coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    insert into public.notifications (user_id, type, task_id, workspace_id, actor_id, title, body)
    values (new.assignee_id, 'task_assigned', new.id, new.workspace_id, auth.uid(), new.title, '');
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_notify_assigned on public.tasks;
create trigger tasks_notify_assigned
  after insert or update of assignee_id on public.tasks
  for each row execute function public.notify_task_assigned();

-- ─── Trigger: new comment ────────────────────────────────────────────────────
create or replace function public.notify_task_comment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
  uid uuid;
begin
  select id, title, workspace_id, assignee_id, created_by into t
  from public.tasks where id = new.task_id;
  if not found then
    return new;
  end if;

  for uid in
    select distinct u from (values (t.assignee_id), (t.created_by)) as v(u)
    where u is not null and u <> new.author_id
  loop
    insert into public.notifications (user_id, type, task_id, workspace_id, actor_id, title, body)
    values (uid, 'task_comment', t.id, t.workspace_id, new.author_id, t.title, left(new.body, 140));
  end loop;
  return new;
end;
$$;

drop trigger if exists task_comments_notify on public.task_comments;
create trigger task_comments_notify
  after insert on public.task_comments
  for each row execute function public.notify_task_comment();

-- ─── RPC: due soon / overdue (idempotent, called by the bell on load) ────────
create or replace function public.refresh_due_notifications()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;

  insert into public.notifications (user_id, type, task_id, workspace_id, title, body, dedupe_key)
  select t.assignee_id,
         case when t.due_date < current_date then 'task_overdue' else 'task_due_soon' end,
         t.id, t.workspace_id, t.title, t.due_date::text,
         case when t.due_date < current_date then 'overdue:' else 'soon:' end || t.id || ':' || t.due_date
  from public.tasks t
  where t.assignee_id = auth.uid()
    and t.status <> 'done'
    and t.due_date is not null
    and t.due_date <= current_date + 1
  on conflict do nothing;
end;
$$;

grant execute on function public.refresh_due_notifications() to authenticated;

-- ─── Realtime ────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'notifications'
     ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
