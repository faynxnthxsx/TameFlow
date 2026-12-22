// Hand-written to match supabase/migrations. Once the Supabase CLI is
// linked, regenerate after each migration with:
//   supabase gen types typescript --linked > app/types/database.types.ts
export type Database = {
  public: {
    Tables: {
      user_profiles: {
        Row: {
          id: string
          display_name: string | null
          avatar_url: string | null
          line_user_id: string | null
          preferred_language: string
          preferred_theme: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          display_name?: string | null
          avatar_url?: string | null
          line_user_id?: string | null
          preferred_language?: string
          preferred_theme?: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          display_name?: string | null
          avatar_url?: string | null
          line_user_id?: string | null
          preferred_language?: string
          preferred_theme?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      workspaces: {
        Row: {
          id: string
          name: string
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          name: string
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      workspace_members: {
        Row: {
          workspace_id: string
          user_id: string
          role: string
          created_at: string
        }
        Insert: {
          workspace_id: string
          user_id: string
          role?: string
          created_at?: string
        }
        Update: {
          workspace_id?: string
          user_id?: string
          role?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'workspace_members_workspace_id_fkey'
            columns: ['workspace_id']
            isOneToOne: false
            referencedRelation: 'workspaces'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'workspace_members_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'user_profiles'
            referencedColumns: ['id']
          }
        ]
      }
      projects: {
        Row: {
          id: string
          workspace_id: string
          name: string
          description: string
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          workspace_id: string
          name: string
          description?: string
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          workspace_id?: string
          name?: string
          description?: string
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'projects_workspace_id_fkey'
            columns: ['workspace_id']
            isOneToOne: false
            referencedRelation: 'workspaces'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'projects_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'user_profiles'
            referencedColumns: ['id']
          }
        ]
      }
      tasks: {
        Row: {
          id: string
          project_id: string
          workspace_id: string
          title: string
          description: string
          status: string
          priority: string
          type: string
          assignee_id: string | null
          due_date: string | null
          source_chat_message_id: string | null
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          project_id: string
          // Set by the tasks_sync_workspace trigger — never send it.
          workspace_id?: string
          title: string
          description?: string
          status?: string
          priority?: string
          type?: string
          assignee_id?: string | null
          due_date?: string | null
          source_chat_message_id?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          project_id?: string
          workspace_id?: string
          title?: string
          description?: string
          status?: string
          priority?: string
          type?: string
          assignee_id?: string | null
          due_date?: string | null
          source_chat_message_id?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'tasks_project_id_fkey'
            columns: ['project_id']
            isOneToOne: false
            referencedRelation: 'projects'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'tasks_workspace_id_fkey'
            columns: ['workspace_id']
            isOneToOne: false
            referencedRelation: 'workspaces'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'tasks_assignee_id_fkey'
            columns: ['assignee_id']
            isOneToOne: false
            referencedRelation: 'user_profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'tasks_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'user_profiles'
            referencedColumns: ['id']
          }
        ]
      }
      workspace_invitations: {
        Row: {
          id: string
          workspace_id: string
          email: string
          role: string
          invited_by: string | null
          status: string
          created_at: string
        }
        Insert: {
          id?: string
          workspace_id: string
          email: string
          role?: string
          invited_by?: string | null
          status?: string
          created_at?: string
        }
        Update: {
          id?: string
          workspace_id?: string
          email?: string
          role?: string
          invited_by?: string | null
          status?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'workspace_invitations_workspace_id_fkey'
            columns: ['workspace_id']
            isOneToOne: false
            referencedRelation: 'workspaces'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'workspace_invitations_invited_by_fkey'
            columns: ['invited_by']
            isOneToOne: false
            referencedRelation: 'user_profiles'
            referencedColumns: ['id']
          }
        ]
      }
      invite_links: {
        Row: {
          id: string
          workspace_id: string
          token: string
          role: string
          created_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          workspace_id: string
          token?: string
          role?: string
          created_by?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          workspace_id?: string
          token?: string
          role?: string
          created_by?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'invite_links_workspace_id_fkey'
            columns: ['workspace_id']
            isOneToOne: false
            referencedRelation: 'workspaces'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'invite_links_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'user_profiles'
            referencedColumns: ['id']
          }
        ]
      }
      task_checklist_items: {
        Row: {
          id: string
          task_id: string
          workspace_id: string
          content: string
          is_done: boolean
          created_at: string
        }
        Insert: {
          id?: string
          task_id: string
          // Set by the task_checklist_items_sync_workspace trigger — never send it.
          workspace_id?: string
          content: string
          is_done?: boolean
          created_at?: string
        }
        Update: {
          id?: string
          task_id?: string
          workspace_id?: string
          content?: string
          is_done?: boolean
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'task_checklist_items_task_id_fkey'
            columns: ['task_id']
            isOneToOne: false
            referencedRelation: 'tasks'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'task_checklist_items_workspace_id_fkey'
            columns: ['workspace_id']
            isOneToOne: false
            referencedRelation: 'workspaces'
            referencedColumns: ['id']
          }
        ]
      }
      notifications: {
        Row: {
          id: string
          user_id: string
          type: 'task_assigned' | 'task_comment' | 'task_due_soon' | 'task_overdue' | 'chat_mention' | 'chat_reply'
          task_id: string | null
          workspace_id: string | null
          chat_message_id: string | null
          actor_id: string | null
          title: string
          body: string
          dedupe_key: string | null
          read_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          user_id: string
          type: 'task_assigned' | 'task_comment' | 'task_due_soon' | 'task_overdue' | 'chat_mention' | 'chat_reply'
          task_id?: string | null
          workspace_id?: string | null
          chat_message_id?: string | null
          actor_id?: string | null
          title: string
          body?: string
          dedupe_key?: string | null
          read_at?: string | null
          created_at?: string
        }
        Update: {
          read_at?: string | null
        }
        Relationships: []
      }
      chat_messages: {
        Row: {
          id: string
          workspace_id: string
          user_id: string
          body: string
          reply_to_id: string | null
          thread_root_id: string | null
          is_pinned: boolean
          pinned_at: string | null
          pinned_by: string | null
          attachment_url: string | null
          attachment_name: string | null
          attachment_type: string | null
          attachment_size: number | null
          mentions: string[]
          linked_task_id: string | null
          created_at: string
          updated_at: string | null
        }
        Insert: {
          id?: string
          workspace_id: string
          user_id: string
          body?: string
          reply_to_id?: string | null
          thread_root_id?: string | null
          is_pinned?: boolean
          pinned_at?: string | null
          pinned_by?: string | null
          attachment_url?: string | null
          attachment_name?: string | null
          attachment_type?: string | null
          attachment_size?: number | null
          mentions?: string[]
          linked_task_id?: string | null
          created_at?: string
          updated_at?: string | null
        }
        Update: {
          body?: string
          is_pinned?: boolean
          pinned_at?: string | null
          pinned_by?: string | null
          linked_task_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'chat_messages_workspace_id_fkey'
            columns: ['workspace_id']
            isOneToOne: false
            referencedRelation: 'workspaces'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'chat_messages_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'user_profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'chat_messages_linked_task_id_fkey'
            columns: ['linked_task_id']
            isOneToOne: false
            referencedRelation: 'tasks'
            referencedColumns: ['id']
          }
        ]
      }
      workspace_chat_settings: {
        Row: {
          workspace_id: string
          color: string
          updated_at: string
        }
        Insert: {
          workspace_id: string
          color?: string
          updated_at?: string
        }
        Update: {
          color?: string
          updated_at?: string
        }
        Relationships: []
      }
      activity_logs: {
        Row: {
          id: string
          workspace_id: string
          actor_id: string | null
          action:
            | 'project_created'
            | 'task_created'
            | 'task_status_changed'
            | 'task_assigned'
            | 'task_completed'
            | 'task_commented'
            | 'chat_to_task'
            | 'member_joined'
            | 'member_role_changed'
          entity_type: 'project' | 'task' | 'chat' | 'member'
          entity_id: string | null
          title: string
          metadata: Record<string, unknown>
          created_at: string
        }
        Insert: {
          id?: string
          workspace_id: string
          actor_id?: string | null
          action:
            | 'project_created'
            | 'task_created'
            | 'task_status_changed'
            | 'task_assigned'
            | 'task_completed'
            | 'task_commented'
            | 'chat_to_task'
            | 'member_joined'
            | 'member_role_changed'
          entity_type: 'project' | 'task' | 'chat' | 'member'
          entity_id?: string | null
          title?: string
          metadata?: Record<string, unknown>
          created_at?: string
        }
        Update: never
        Relationships: [
          {
            foreignKeyName: 'activity_logs_workspace_id_fkey'
            columns: ['workspace_id']
            isOneToOne: false
            referencedRelation: 'workspaces'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'activity_logs_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'user_profiles'
            referencedColumns: ['id']
          }
        ]
      }
      task_comments: {
        Row: {
          id: string
          task_id: string
          workspace_id: string
          author_id: string
          body: string
          created_at: string
        }
        Insert: {
          id?: string
          task_id: string
          // Set by the task_comments_sync_workspace trigger — never send it.
          workspace_id?: string
          author_id: string
          body: string
          created_at?: string
        }
        Update: {
          id?: string
          task_id?: string
          workspace_id?: string
          author_id?: string
          body?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'task_comments_task_id_fkey'
            columns: ['task_id']
            isOneToOne: false
            referencedRelation: 'tasks'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'task_comments_workspace_id_fkey'
            columns: ['workspace_id']
            isOneToOne: false
            referencedRelation: 'workspaces'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'task_comments_author_id_fkey'
            columns: ['author_id']
            isOneToOne: false
            referencedRelation: 'user_profiles'
            referencedColumns: ['id']
          }
        ]
      }
    }
    Views: Record<string, never>
    Functions: {
      refresh_due_notifications: {
        Args: Record<string, never>
        Returns: undefined
      }
      create_workspace: {
        Args: { workspace_name: string }
        Returns: string
      }
      workspace_role: {
        Args: { ws_id: string }
        Returns: string | null
      }
      my_invitations: {
        Args: Record<string, never>
        Returns: {
          id: string
          workspace_id: string
          workspace_name: string
          role: string
          created_at: string
        }[]
      }
      accept_invitation: {
        Args: { invitation_id: string }
        Returns: string
      }
      decline_invitation: {
        Args: { invitation_id: string }
        Returns: undefined
      }
      can_edit_task: {
        Args: { t_id: string }
        Returns: boolean
      }
      invite_link_info: {
        Args: { link_token: string }
        Returns: {
          workspace_id: string
          workspace_name: string
          role: string
          already_member: boolean
        }[]
      }
      redeem_invite_link: {
        Args: { link_token: string }
        Returns: string
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
