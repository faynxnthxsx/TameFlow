-- Phase 8A: Enhanced team chat (reply, @mentions, pin, file attachments, chat-to-task)
-- Additive-only migration: preserves all existing chat_messages, tasks, and avatars data.

-- 1. Extend public.chat_messages ----------------------------------------------
alter table public.chat_messages
  add column if not exists reply_to_id uuid references public.chat_messages (id) on delete set null,
  add column if not exists is_pinned boolean not null default false,
  add column if not exists pinned_at timestamptz,
  add column if not exists pinned_by uuid references public.user_profiles (id) on delete set null,
  add column if not exists attachment_url text,
  add column if not exists attachment_name text,
  add column if not exists attachment_type text,
  add column if not exists attachment_size bigint,
  add column if not exists mentions uuid[] not null default '{}',
  add column if not exists linked_task_id uuid references public.tasks (id) on delete set null;

create index if not exists chat_messages_reply_to_idx
  on public.chat_messages (reply_to_id) where reply_to_id is not null;

create index if not exists chat_messages_pinned_idx
  on public.chat_messages (workspace_id, pinned_at desc) where is_pinned = true;

create index if not exists chat_messages_linked_task_idx
  on public.chat_messages (linked_task_id) where linked_task_id is not null;

-- Relax body check so attachment-only messages are valid while keeping existing rows valid.
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.chat_messages'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%body%'
  loop
    execute format('alter table public.chat_messages drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.chat_messages
  add constraint chat_messages_body_or_attachment_check
  check (
    char_length(body) <= 2000
    and (char_length(btrim(body)) >= 1 or attachment_url is not null)
  );

-- Guard updates so only the original author can edit body text,
-- while contributors (owner/admin/member) can pin/unpin or link a converted task.
create or replace function public.chat_messages_guard_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.body is distinct from old.body and old.user_id is distinct from auth.uid() then
    raise exception 'Only the message author can edit message text';
  end if;

  if new.is_pinned is distinct from old.is_pinned then
    if new.is_pinned then
      new.pinned_at := coalesce(new.pinned_at, now());
      new.pinned_by := coalesce(new.pinned_by, auth.uid());
    else
      new.pinned_at := null;
      new.pinned_by := null;
    end if;
  end if;

  -- Only touch updated_at when the message text itself is edited.
  if new.body is distinct from old.body then
    new.updated_at := now();
  else
    new.updated_at := old.updated_at;
  end if;

  return new;
end;
$$;

drop trigger if exists chat_messages_touch_updated_at on public.chat_messages;
drop trigger if exists chat_messages_guard_update on public.chat_messages;
create trigger chat_messages_guard_update
  before update on public.chat_messages
  for each row
  execute function public.chat_messages_guard_update();

drop policy if exists "authors can update chat" on public.chat_messages;
drop policy if exists "contributors can update chat" on public.chat_messages;
create policy "contributors can update chat"
  on public.chat_messages for update
  to authenticated
  using (public.workspace_role(workspace_id) in ('owner', 'admin', 'member'))
  with check (public.workspace_role(workspace_id) in ('owner', 'admin', 'member'));

-- 2. Link tasks back to originating chat message ------------------------------
alter table public.tasks
  add column if not exists source_chat_message_id uuid references public.chat_messages (id) on delete set null;

create index if not exists tasks_source_chat_message_idx
  on public.tasks (source_chat_message_id) where source_chat_message_id is not null;

-- 3. Dedicated Storage bucket for chat file attachments (max 10 MB) -----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-attachments',
  'chat-attachments',
  true,
  10485760,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/zip',
    'application/x-zip-compressed',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict (id) do update
set
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Path convention: {workspace_id}/{user_id}/{filename}
drop policy if exists "chat attachments are readable" on storage.objects;
create policy "chat attachments are readable"
  on storage.objects for select
  using (bucket_id = 'chat-attachments');

drop policy if exists "workspace contributors can upload chat attachments" on storage.objects;
create policy "workspace contributors can upload chat attachments"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'chat-attachments'
    and (storage.foldername(name))[2] = auth.uid()::text
    and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    and public.workspace_role(((storage.foldername(name))[1])::uuid) in ('owner', 'admin', 'member')
  );

drop policy if exists "uploaders and managers can delete chat attachments" on storage.objects;
create policy "uploaders and managers can delete chat attachments"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'chat-attachments'
    and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    and (
      (storage.foldername(name))[2] = auth.uid()::text
      or public.workspace_role(((storage.foldername(name))[1])::uuid) in ('owner', 'admin')
    )
  );
