-- Phase 9: Chat Threads (separate sub-conversations from main channel)
-- Additive-only migration: existing messages remain root messages (thread_root_id = null).

alter table public.chat_messages
  add column if not exists thread_root_id uuid references public.chat_messages (id) on delete cascade;

create index if not exists chat_messages_thread_root_idx
  on public.chat_messages (thread_root_id, created_at)
  where thread_root_id is not null;

-- Update chat notification trigger to also notify the thread root author on new thread replies.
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
  root_uid uuid;
  snippet text;
begin
  select name into ws_name from public.workspaces where id = new.workspace_id;
  snippet := coalesce(
    nullif(left(btrim(new.body), 140), ''),
    nullif(new.attachment_name, ''),
    'Attachment'
  );

  -- 1. Notify mentioned workspace members (excluding sender)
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

  -- 2. Notify parent message author on quote-reply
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

  -- 3. Notify thread root author on thread reply (avoid duplicate if already mentioned or parent_uid)
  if new.thread_root_id is not null then
    select user_id into root_uid from public.chat_messages where id = new.thread_root_id;
    if root_uid is not null
       and root_uid <> new.user_id
       and root_uid is distinct from parent_uid
       and not (coalesce(new.mentions, '{}') @> array[root_uid]) then
      insert into public.notifications (
        user_id, type, workspace_id, chat_message_id, actor_id, title, body
      )
      values (
        root_uid, 'chat_reply', new.workspace_id, new.id, new.user_id,
        coalesce(ws_name, 'Team Chat'), snippet
      );
    end if;
  end if;

  return new;
end;
$$;
