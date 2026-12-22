-- Phase 8B: Assignee edit rights, chat notifications (@mention & reply), and activity_logs
-- Additive-only migration with backfill of existing project/task creation records.

-- 1. Allow members to update tasks they created OR are assigned to ------------
create or replace function public.can_edit_task(t_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select public.workspace_role(t.workspace_id) in ('owner', 'admin')
        or (
          public.workspace_role(t.workspace_id) = 'member'
          and (t.created_by = auth.uid() or t.assignee_id = auth.uid())
        )
      from public.tasks t
      where t.id = t_id
    ),
    false
  )
$$;

drop policy if exists "managers edit any task, members their own" on public.tasks;
create policy "managers edit any task, members their own"
  on public.tasks for update
  to authenticated
  using (
    public.workspace_role(workspace_id) in ('owner', 'admin')
    or (
      public.workspace_role(workspace_id) = 'member'
      and (created_by = auth.uid() or assignee_id = auth.uid())
    )
  );

-- 2. Extend public.notifications for chat mentions & replies ------------------
alter table public.notifications
  add column if not exists chat_message_id uuid references public.chat_messages (id) on delete cascade;

do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%type%'
  loop
    execute format('alter table public.notifications drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.notifications
  add constraint notifications_type_check
  check (
    type in (
      'task_assigned',
      'task_comment',
      'task_due_soon',
      'task_overdue',
      'chat_mention',
      'chat_reply'
    )
  );

create or replace function public.notify_chat_message_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ws_name text;
  mentioned_uid uuid;
  parent_uid uuid;
  snippet text;
begin
  select name into ws_name from public.workspaces where id = new.workspace_id;
  snippet := coalesce(
    nullif(left(btrim(new.body), 140), ''),
    nullif(new.attachment_name, ''),
    'Attachment'
  );

  -- Notify mentioned workspace members (excluding sender)
  if new.mentions is not null and array_length(new.mentions, 1) > 0 then
    foreach mentioned_uid in array new.mentions loop
      if mentioned_uid is not null
         and mentioned_uid <> new.user_id
         and exists (
           select 1 from public.workspace_members wm
           where wm.workspace_id = new.workspace_id and wm.user_id = mentioned_uid
         ) then
        insert into public.notifications (
          user_id, type, workspace_id, chat_message_id, actor_id, title, body
        )
        values (
          mentioned_uid, 'chat_mention', new.workspace_id, new.id, new.user_id,
          coalesce(ws_name, 'Team Chat'), snippet
        );
      end if;
    end loop;
  end if;

  -- Notify parent message author on reply (avoid duplicate if already mentioned)
  if new.reply_to_id is not null then
    select user_id into parent_uid from public.chat_messages where id = new.reply_to_id;
    if parent_uid is not null
       and parent_uid <> new.user_id
       and not (coalesce(new.mentions, '{}') @> array[parent_uid]) then
      insert into public.notifications (
        user_id, type, workspace_id, chat_message_id, actor_id, title, body
      )
      values (
        parent_uid, 'chat_reply', new.workspace_id, new.id, new.user_id,
        coalesce(ws_name, 'Team Chat'), snippet
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists chat_messages_notify_events on public.chat_messages;
create trigger chat_messages_notify_events
  after insert on public.chat_messages
  for each row execute function public.notify_chat_message_events();

-- 3. Activity Logs table + triggers + backfill --------------------------------
create table if not exists public.activity_logs (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  actor_id     uuid references public.user_profiles (id) on delete set null,
  action       text not null check (
    action in (
      'project_created',
      'task_created',
      'task_status_changed',
      'task_assigned',
      'task_completed',
      'task_commented',
      'chat_to_task',
      'member_joined',
      'member_role_changed'
    )
  ),
  entity_type  text not null check (entity_type in ('project', 'task', 'chat', 'member')),
  entity_id    uuid,
  title        text not null default '',
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

create index if not exists activity_logs_workspace_created_idx
  on public.activity_logs (workspace_id, created_at desc);

create index if not exists activity_logs_created_idx
  on public.activity_logs (created_at desc);

alter table public.activity_logs enable row level security;

drop policy if exists "members can view activity logs" on public.activity_logs;
create policy "members can view activity logs"
  on public.activity_logs for select
  to authenticated
  using (public.workspace_role(workspace_id) is not null);

-- Trigger: project created
create or replace function public.log_project_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, title, metadata)
  values (
    new.workspace_id,
    coalesce(auth.uid(), new.created_by),
    'project_created',
    'project',
    new.id,
    new.name,
    jsonb_build_object('project_id', new.id)
  );
  return new;
end;
$$;

drop trigger if exists projects_log_created on public.projects;
create trigger projects_log_created
  after insert on public.projects
  for each row execute function public.log_project_created();

-- Trigger: task created / updated
create or replace function public.log_task_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  proj_name text;
  assignee_name text;
  actor uuid;
begin
  actor := coalesce(auth.uid(), new.created_by);
  select name into proj_name from public.projects where id = new.project_id;

  if tg_op = 'INSERT' then
    insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, title, metadata)
    values (
      new.workspace_id,
      actor,
      case when new.source_chat_message_id is not null then 'chat_to_task' else 'task_created' end,
      'task',
      new.id,
      new.title,
      jsonb_build_object(
        'project_id', new.project_id,
        'project_name', proj_name,
        'status', new.status,
        'assignee_id', new.assignee_id,
        'source_chat_message_id', new.source_chat_message_id
      )
    );
    return new;
  end if;

  -- Status changed / completed
  if new.status is distinct from old.status then
    insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, title, metadata)
    values (
      new.workspace_id,
      actor,
      case when new.status = 'done' then 'task_completed' else 'task_status_changed' end,
      'task',
      new.id,
      new.title,
      jsonb_build_object(
        'project_id', new.project_id,
        'project_name', proj_name,
        'from_status', old.status,
        'to_status', new.status,
        'status', new.status,
        'assignee_id', new.assignee_id
      )
    );
  end if;

  -- Assignee changed
  if new.assignee_id is distinct from old.assignee_id and new.assignee_id is not null then
    select display_name into assignee_name from public.user_profiles where id = new.assignee_id;
    insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, title, metadata)
    values (
      new.workspace_id,
      actor,
      'task_assigned',
      'task',
      new.id,
      new.title,
      jsonb_build_object(
        'project_id', new.project_id,
        'project_name', proj_name,
        'status', new.status,
        'assignee_id', new.assignee_id,
        'assignee_name', assignee_name
      )
    );
  end if;

  return new;
end;
$$;

drop trigger if exists tasks_log_activity on public.tasks;
create trigger tasks_log_activity
  after insert or update of status, assignee_id on public.tasks
  for each row execute function public.log_task_activity();

-- Trigger: task comment added
create or replace function public.log_task_comment_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
  proj_name text;
begin
  select id, title, workspace_id, project_id, status, assignee_id into t
  from public.tasks where id = new.task_id;
  if not found then
    return new;
  end if;

  select name into proj_name from public.projects where id = t.project_id;

  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, title, metadata)
  values (
    t.workspace_id,
    new.author_id,
    'task_commented',
    'task',
    t.id,
    t.title,
    jsonb_build_object(
      'project_id', t.project_id,
      'project_name', proj_name,
      'status', t.status,
      'assignee_id', t.assignee_id,
      'snippet', left(new.body, 120)
    )
  );
  return new;
end;
$$;

drop trigger if exists task_comments_log_activity on public.task_comments;
create trigger task_comments_log_activity
  after insert on public.task_comments
  for each row execute function public.log_task_comment_activity();

-- Trigger: workspace member joined / role changed
create or replace function public.log_member_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  member_name text;
begin
  select display_name into member_name from public.user_profiles where id = new.user_id;

  if tg_op = 'INSERT' then
    insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, title, metadata)
    values (
      new.workspace_id,
      coalesce(auth.uid(), new.user_id),
      'member_joined',
      'member',
      new.user_id,
      coalesce(member_name, 'Member'),
      jsonb_build_object('role', new.role, 'member_id', new.user_id)
    );
  elsif tg_op = 'UPDATE' and new.role is distinct from old.role then
    insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, title, metadata)
    values (
      new.workspace_id,
      coalesce(auth.uid(), new.user_id),
      'member_role_changed',
      'member',
      new.user_id,
      coalesce(member_name, 'Member'),
      jsonb_build_object('from_role', old.role, 'to_role', new.role, 'member_id', new.user_id)
    );
  end if;

  return new;
end;
$$;

drop trigger if exists workspace_members_log_activity on public.workspace_members;
create trigger workspace_members_log_activity
  after insert or update of role on public.workspace_members
  for each row execute function public.log_member_activity();

-- Backfill existing projects and tasks so no prior history is lost (idempotent)
insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, title, metadata, created_at)
select
  p.workspace_id,
  p.created_by,
  'project_created',
  'project',
  p.id,
  p.name,
  jsonb_build_object('project_id', p.id),
  p.created_at
from public.projects p
where not exists (
  select 1 from public.activity_logs a
  where a.entity_type = 'project' and a.entity_id = p.id and a.action = 'project_created'
);

insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, title, metadata, created_at)
select
  t.workspace_id,
  t.created_by,
  'task_created',
  'task',
  t.id,
  t.title,
  jsonb_build_object(
    'project_id', t.project_id,
    'project_name', p.name,
    'status', t.status,
    'assignee_id', t.assignee_id
  ),
  t.created_at
from public.tasks t
left join public.projects p on p.id = t.project_id
where not exists (
  select 1 from public.activity_logs a
  where a.entity_type = 'task' and a.entity_id = t.id and a.action in ('task_created', 'chat_to_task')
);
