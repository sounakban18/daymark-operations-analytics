export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      audit_logs: {
        Row: {
          action: string;
          actor_id: string | null;
          created_at: string;
          entity_id: string | null;
          entity_type: string;
          id: string;
          metadata: NonNullable<Json>;
          organization_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          created_at?: string;
          entity_id?: string | null;
          entity_type: string;
          id?: string;
          metadata?: NonNullable<Json>;
          organization_id?: string | null;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          created_at?: string;
          entity_id?: string | null;
          entity_type?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          organization_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'audit_logs_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'audit_logs_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      department_members: {
        Row: {
          created_at: string;
          department_id: string;
          organization_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          department_id: string;
          organization_id?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          department_id?: string;
          organization_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'department_members_department_id_fkey';
            columns: ['department_id'];
            isOneToOne: false;
            referencedRelation: 'departments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'department_members_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'department_members_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      departments: {
        Row: {
          archived_at: string | null;
          created_at: string;
          description: string | null;
          id: string;
          name: string;
          organization_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          name: string;
          organization_id?: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          name?: string;
          organization_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'departments_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      group_members: {
        Row: {
          added_by: string | null;
          created_at: string;
          group_id: string;
          organization_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          added_by?: string | null;
          created_at?: string;
          group_id: string;
          organization_id?: string;
          user_id: string;
        };
        Update: {
          added_by?: string | null;
          created_at?: string;
          group_id?: string;
          organization_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'group_members_added_by_fkey';
            columns: ['added_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'group_members_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'groups';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'group_members_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'group_members_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      group_reads: {
        Row: {
          group_id: string;
          last_read_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          group_id: string;
          last_read_at?: string;
          user_id: string;
        };
        Update: {
          group_id?: string;
          last_read_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'group_reads_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'groups';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'group_reads_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      groups: {
        Row: {
          archived_at: string | null;
          created_at: string;
          created_by: string | null;
          department_id: string | null;
          description: string | null;
          id: string;
          name: string;
          organization_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          department_id?: string | null;
          description?: string | null;
          id?: string;
          name: string;
          organization_id?: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          department_id?: string | null;
          description?: string | null;
          id?: string;
          name?: string;
          organization_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'groups_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'groups_department_id_fkey';
            columns: ['department_id'];
            isOneToOne: false;
            referencedRelation: 'departments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'groups_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      invitations: {
        Row: {
          accepted_at: string | null;
          created_at: string;
          email: string;
          id: string;
          initial_department_ids: string[];
          initial_group_ids: string[];
          initial_permissions: string[];
          invited_by: string;
          job_title: string | null;
          organization_id: string;
          role: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          created_at?: string;
          email: string;
          id?: string;
          initial_department_ids?: string[];
          initial_group_ids?: string[];
          initial_permissions?: string[];
          invited_by: string;
          job_title?: string | null;
          organization_id?: string;
          role?: string;
          status?: string;
        };
        Update: {
          accepted_at?: string | null;
          created_at?: string;
          email?: string;
          id?: string;
          initial_department_ids?: string[];
          initial_group_ids?: string[];
          initial_permissions?: string[];
          invited_by?: string;
          job_title?: string | null;
          organization_id?: string;
          role?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'invitations_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      messages: {
        Row: {
          edited_at: string | null;
          attachment_name: string | null;
          attachment_path: string | null;
          attachment_size: number | null;
          attachment_type: string | null;
          author_id: string;
          body: string;
          client_id: string | null;
          created_at: string;
          group_id: string;
          id: string;
          mentions: string[];
          organization_id: string;
          reply_to_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          edited_at?: string | null;
          attachment_name?: string | null;
          attachment_path?: string | null;
          attachment_size?: number | null;
          attachment_type?: string | null;
          author_id?: string;
          body: string;
          client_id?: string | null;
          created_at?: string;
          group_id: string;
          id?: string;
          mentions?: string[];
          organization_id?: string;
          reply_to_id?: string | null;
        };
        Update: {
          edited_at?: string | null;
          attachment_name?: string | null;
          attachment_path?: string | null;
          attachment_size?: number | null;
          attachment_type?: string | null;
          author_id?: string;
          body?: string;
          client_id?: string | null;
          created_at?: string;
          group_id?: string;
          id?: string;
          mentions?: string[];
          organization_id?: string;
          reply_to_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'messages_author_id_fkey';
            columns: ['author_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'messages_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'groups';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'messages_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'messages_reply_to_id_fkey';
            columns: ['reply_to_id'];
            isOneToOne: false;
            referencedRelation: 'messages';
            referencedColumns: ['id'];
          },
        ];
      };
      notifications: {
        Row: {
          held: boolean;
          actor_id: string | null;
          created_at: string;
          dedupe_key: string;
          group_id: string | null;
          id: string;
          message_id: string | null;
          organization_id: string;
          read_at: string | null;
          recipient_id: string;
          task_id: string | null;
          type: string;
        };
        ComputedFields: never;
        Insert: {
          held?: boolean;
          actor_id?: string | null;
          created_at?: string;
          dedupe_key?: string;
          group_id?: string | null;
          id?: string;
          message_id?: string | null;
          organization_id: string;
          read_at?: string | null;
          recipient_id: string;
          task_id?: string | null;
          type: string;
        };
        Update: {
          held?: boolean;
          actor_id?: string | null;
          created_at?: string;
          dedupe_key?: string;
          group_id?: string | null;
          id?: string;
          message_id?: string | null;
          organization_id?: string;
          read_at?: string | null;
          recipient_id?: string;
          task_id?: string | null;
          type?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'notifications_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'groups';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_message_id_fkey';
            columns: ['message_id'];
            isOneToOne: false;
            referencedRelation: 'messages';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_recipient_id_fkey';
            columns: ['recipient_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_task_id_fkey';
            columns: ['task_id'];
            isOneToOne: false;
            referencedRelation: 'tasks';
            referencedColumns: ['id'];
          },
        ];
      };
      organization_members: {
        Row: {
          activated_at: string | null;
          created_at: string;
          invited_by: string | null;
          job_title: string | null;
          organization_id: string;
          role: string;
          status: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          activated_at?: string | null;
          created_at?: string;
          invited_by?: string | null;
          job_title?: string | null;
          organization_id: string;
          role?: string;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          activated_at?: string | null;
          created_at?: string;
          invited_by?: string | null;
          job_title?: string | null;
          organization_id?: string;
          role?: string;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'organization_members_invited_by_fkey';
            columns: ['invited_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'organization_members_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'organization_members_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      organizations: {
        Row: {
          created_at: string;
          id: string;
          name: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
        };
        Relationships: [];
      };
      password_change_required: {
        Row: {
          password_fingerprint: string;
          set_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          password_fingerprint: string;
          set_at?: string;
          user_id: string;
        };
        Update: {
          password_fingerprint?: string;
          set_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'password_change_required_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      permission_grants: {
        Row: {
          created_at: string;
          granted_by: string | null;
          group_id: string | null;
          id: string;
          organization_id: string;
          permission: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          granted_by?: string | null;
          group_id?: string | null;
          id?: string;
          organization_id?: string;
          permission: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          granted_by?: string | null;
          group_id?: string | null;
          id?: string;
          organization_id?: string;
          permission?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'permission_grants_granted_by_fkey';
            columns: ['granted_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'permission_grants_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'groups';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'permission_grants_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'permission_grants_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      platform_owners: {
        Row: {
          created_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          avatar_path: string | null;
          avatar_url: string | null;
          color_theme: string;
          created_at: string;
          display_name: string;
          id: string;
          notification_prefs: NonNullable<Json>;
          theme_preference: string;
          time_zone: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          avatar_path?: string | null;
          avatar_url?: string | null;
          color_theme?: string;
          created_at?: string;
          display_name?: string;
          id: string;
          notification_prefs?: NonNullable<Json>;
          theme_preference?: string;
          time_zone?: string | null;
          updated_at?: string;
        };
        Update: {
          avatar_path?: string | null;
          avatar_url?: string | null;
          color_theme?: string;
          created_at?: string;
          display_name?: string;
          id?: string;
          notification_prefs?: NonNullable<Json>;
          theme_preference?: string;
          time_zone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      task_checklist_items: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          is_done: boolean;
          organization_id: string;
          position: number;
          task_id: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string;
          id?: string;
          is_done?: boolean;
          organization_id?: string;
          position?: number;
          task_id: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          is_done?: boolean;
          organization_id?: string;
          position?: number;
          task_id?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'task_checklist_items_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'task_checklist_items_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'task_checklist_items_task_id_fkey';
            columns: ['task_id'];
            isOneToOne: false;
            referencedRelation: 'tasks';
            referencedColumns: ['id'];
          },
        ];
      };
      task_comments: {
        Row: {
          author_id: string;
          body: string;
          created_at: string;
          id: string;
          organization_id: string;
          task_id: string;
        };
        ComputedFields: never;
        Insert: {
          author_id?: string;
          body: string;
          created_at?: string;
          id?: string;
          organization_id?: string;
          task_id: string;
        };
        Update: {
          author_id?: string;
          body?: string;
          created_at?: string;
          id?: string;
          organization_id?: string;
          task_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'task_comments_author_id_fkey';
            columns: ['author_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'task_comments_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'task_comments_task_id_fkey';
            columns: ['task_id'];
            isOneToOne: false;
            referencedRelation: 'tasks';
            referencedColumns: ['id'];
          },
        ];
      };
      task_reviews: {
        Row: {
          action: string;
          actor_id: string;
          comment: string | null;
          created_at: string;
          id: string;
          organization_id: string;
          task_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id: string;
          comment?: string | null;
          created_at?: string;
          id?: string;
          organization_id: string;
          task_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string;
          comment?: string | null;
          created_at?: string;
          id?: string;
          organization_id?: string;
          task_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'task_reviews_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'task_reviews_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'task_reviews_task_id_fkey';
            columns: ['task_id'];
            isOneToOne: false;
            referencedRelation: 'tasks';
            referencedColumns: ['id'];
          },
        ];
      };
      task_series: {
        Row: {
          assignee_id: string | null;
          checklist: string[];
          co_assignees: string[];
          created_at: string;
          created_by: string;
          description: string;
          due_after: string | null;
          end_count: number | null;
          end_date: string | null;
          end_type: string;
          frequency: string;
          group_id: string | null;
          id: string;
          last_error: string | null;
          month_day: number | null;
          next_run_at: string | null;
          occurrences: number;
          organization_id: string;
          priority: string;
          start_at: string;
          stopped_at: string | null;
          stopped_by: string | null;
          time_zone: string;
          title: string;
          updated_at: string;
          weekdays: number[];
        };
        ComputedFields: never;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: 'task_series_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'groups';
            referencedColumns: ['id'];
          },
        ];
      };
      tasks: {
        Row: {
          co_assignees: string[];
          occurrence_at: string | null;
          series_id: string | null;
          assignee_id: string | null;
          completed_at: string | null;
          created_at: string;
          created_by: string;
          description: string;
          due_at: string | null;
          group_id: string | null;
          id: string;
          organization_id: string;
          priority: string;
          priority_rank: number | null;
          reviewer_id: string | null;
          source_message_id: string | null;
          status: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          co_assignees?: string[];
          occurrence_at?: string | null;
          series_id?: string | null;
          assignee_id?: string | null;
          completed_at?: string | null;
          created_at?: string;
          created_by?: string;
          description?: string;
          due_at?: string | null;
          group_id?: string | null;
          id?: string;
          organization_id?: string;
          priority?: string;
          priority_rank?: never;
          reviewer_id?: string | null;
          source_message_id?: string | null;
          status?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          co_assignees?: string[];
          occurrence_at?: string | null;
          series_id?: string | null;
          assignee_id?: string | null;
          completed_at?: string | null;
          created_at?: string;
          created_by?: string;
          description?: string;
          due_at?: string | null;
          group_id?: string | null;
          id?: string;
          organization_id?: string;
          priority?: string;
          priority_rank?: never;
          reviewer_id?: string | null;
          source_message_id?: string | null;
          status?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'tasks_series_id_fkey';
            columns: ['series_id'];
            isOneToOne: false;
            referencedRelation: 'task_series';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tasks_assignee_id_fkey';
            columns: ['assignee_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tasks_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tasks_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'groups';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tasks_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tasks_reviewer_id_fkey';
            columns: ['reviewer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tasks_source_message_id_fkey';
            columns: ['source_message_id'];
            isOneToOne: false;
            referencedRelation: 'messages';
            referencedColumns: ['id'];
          },
        ];
      };
      app_lock_credentials: {
        Row: {
          created_at: string;
          id: string;
          label: string;
          last_used_at: string | null;
          rp_id: string;
        };
        ComputedFields: never;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      user_presence: {
        Row: {
          client: string | null;
          last_seen_at: string;
          organization_id: string;
          state: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          client?: string | null;
          last_seen_at?: string;
          organization_id: string;
          state?: string;
          user_id: string;
        };
        Update: {
          client?: string | null;
          last_seen_at?: string;
          organization_id?: string;
          state?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'user_presence_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'user_presence_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      chat_backup_begin: { Args: Record<PropertyKey, never>; Returns: Json };
      chat_backup_chat: { Args: { p_backup: string; p_chat: string }; Returns: Json };
      chat_backup_finish: { Args: { p_backup: string; p_attachments: Json }; Returns: Json };
      chat_restore_apply: { Args: { p_restore: string; p_confirm: string }; Returns: Json };
      chat_restore_begin: { Args: { p_manifest: string; p_signature: string }; Returns: string };
      chat_restore_cancel: { Args: { p_restore: string }; Returns: undefined };
      chat_restore_last: { Args: Record<PropertyKey, never>; Returns: Json };
      chat_restore_preview: { Args: { p_restore: string }; Returns: Json };
      chat_restore_stage: { Args: { p_restore: string; p_chat: string; p_json: string }; Returns: undefined };
      chat_restore_undo: { Args: { p_restore: string }; Returns: Json };
      my_availability: { Args: Record<PropertyKey, never>; Returns: Json };
      set_offline_mode: { Args: { p_offline: boolean }; Returns: Json };
      create_task_series: {
        Args: {
          p_title: string;
          p_description: string;
          p_priority: string;
          p_group_id: string | null;
          p_people: string[];
          p_checklist: string[];
          p_frequency: string;
          p_weekdays: number[];
          p_month_day: number | null;
          p_start_at: string;
          p_due_after_minutes: number | null;
          p_time_zone: string;
          p_end_type: string;
          p_end_date: string | null;
          p_end_count: number | null;
        };
        Returns: Json;
      };
      stop_task_series: { Args: { p_series: string }; Returns: undefined };
      update_task_series: {
        Args: {
          p_series: string;
          p_title: string;
          p_description: string;
          p_priority: string;
          p_people: string[];
          p_checklist?: string[];
          p_frequency?: string;
          p_weekdays?: number[];
          p_month_day?: number | null;
          p_start_at?: string;
          p_due_after_minutes?: number | null;
          p_time_zone?: string;
          p_end_type?: string;
          p_end_date?: string | null;
          p_end_count?: number | null;
        };
        Returns: undefined;
      };
      admin_delete_message: { Args: { p_message_id: string }; Returns: string | null };
      edit_message: { Args: { p_message_id: string; p_body: string; p_mentions?: string[] }; Returns: undefined };
      app_lock_status: { Args: Record<PropertyKey, never>; Returns: Json };
      request_app_lock_reset: { Args: Record<PropertyKey, never>; Returns: undefined };
      set_app_lock_pin: { Args: { p_pin: string; p_current?: string }; Returns: Json };
      verify_app_lock_pin: { Args: { p_pin: string }; Returns: Json };
      accept_invitation: { Args: Record<PropertyKey, never>; Returns: undefined };
      admin_active_users: {
        Args: Record<PropertyKey, never>;
        Returns: {
          avatar_path: string;
          client: string;
          display_name: string;
          email: string;
          is_platform_owner: boolean;
          job_title: string;
          last_seen_at: string;
          role: string;
          status: string;
          user_id: string;
        }[];
      };
      admin_list_members: {
        Args: Record<PropertyKey, never>;
        Returns: {
          avatar_path: string;
          created_at: string;
          departments: string[];
          display_name: string;
          email: string;
          is_platform_owner: boolean;
          job_title: string;
          last_sign_in_at: string;
          role: string;
          status: string;
          user_id: string;
        }[];
      };
      bootstrap_platform_owner: { Args: { p_email: string; p_org_name: string }; Returns: string };
      can_edit_task: { Args: { tid: string }; Returns: boolean };
      can_read_task: { Args: { tid: string }; Returns: boolean };
      can_view_task: { Args: { tid: string }; Returns: boolean };
      chat_file_group: { Args: { object_name: string }; Returns: string };
      complete_password_change: { Args: Record<PropertyKey, never>; Returns: boolean };
      current_member_role: { Args: Record<PropertyKey, never>; Returns: string };
      current_org_id: { Args: Record<PropertyKey, never>; Returns: string };
      decide_task_review: { Args: { p_comment?: string; p_decision: string; p_task_id: string }; Returns: undefined };
      department_org: { Args: { did: string }; Returns: string };
      export_chat_history: {
        Args: { p_group_id: string };
        Returns: {
          attachment_name: string;
          author: string;
          body: string;
          created_at: string;
          id: string;
          reply_to_id: string;
        }[];
      };
      filter_group_mentions: { Args: { author: string; gid: string; uids: string[] }; Returns: string[] };
      group_org: { Args: { gid: string }; Returns: string };
      has_perm: { Args: { perm: string; scope_group?: string }; Returns: boolean };
      heartbeat: { Args: { p_client?: string; p_state?: string }; Returns: undefined };
      is_client: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_group_member: { Args: { gid: string }; Returns: boolean };
      is_org_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_org_member: { Args: { org: string; uid: string }; Returns: boolean };
      is_platform_owner: { Args: { uid: string }; Returns: boolean };
      list_my_groups: {
        Args: Record<PropertyKey, never>;
        Returns: {
          department_name: string;
          description: string;
          has_mention: boolean;
          id: string;
          last_message_at: string;
          last_message_author: string;
          last_message_body: string;
          name: string;
          unread_count: number;
        }[];
      };
      message_group: { Args: { mid: string }; Returns: string };
      notify: {
        Args: { p_dedupe?: string; p_group: string; p_message: string; p_recipient: string; p_task: string; p_type: string };
        Returns: undefined;
      };
      password_fingerprint: { Args: { uid: string }; Returns: string };
      presence_leave: { Args: Record<PropertyKey, never>; Returns: undefined };
      register_push_subscription: { Args: { p_auth: string; p_endpoint: string; p_p256dh: string }; Returns: undefined };
      unregister_push_subscription: { Args: { p_endpoint?: string }; Returns: undefined };
      provision_org_super_admin: {
        Args: {
          p_allow_existing?: boolean;
          p_org_name?: string;
          p_organization_id?: string;
          p_require_password_change?: boolean;
          p_user_id: string;
        };
        Returns: Json;
      };
      refresh_deadline_notifications: { Args: Record<PropertyKey, never>; Returns: undefined };
      role_permissions: { Args: { r: string }; Returns: string[] };
      submit_task_for_review: { Args: { p_note?: string; p_reviewer_id: string; p_task_id: string }; Returns: undefined };
      task_org: { Args: { tid: string }; Returns: string };
      task_visible: {
        Args: { t_assignee: string; t_created_by: string; t_group: string; t_org: string; t_reviewer: string };
        Returns: boolean;
      };
      task_visible_to: {
        Args: { t_assignee: string; t_created_by: string; t_group: string; t_org: string; t_reviewer: string; uid: string };
        Returns: boolean;
      };
      user_has_perm: { Args: { perm: string; scope_group?: string; uid: string }; Returns: boolean };
      user_in_group: { Args: { gid: string; uid: string }; Returns: boolean };
      validate_task_people: {
        Args: { t_assignee: string; t_created_by: string; t_group: string; t_org: string; t_reviewer: string };
        Returns: undefined;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    keyof (DefaultSchema['Tables'] & DefaultSchema['Views']) | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
