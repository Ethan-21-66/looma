export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ApiKeyProvider =
  | 'gemini'
  | 'openrouter'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'mistral'
  | 'cohere'
  | 'kling'
  | 'tavily';

export type ThreadMode = 'chat' | 'compare' | 'studio';
export type MessageRole = 'user' | 'assistant' | 'system';
export type MessageStatus = 'streaming' | 'complete' | 'stopped';
export type ArtifactType =
  | 'code'
  | 'markdown'
  | 'html'
  | 'diagram'
  | 'image'
  | 'video';

export type ProfileRow = {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  onboarding_completed: boolean;
  default_model: string;
  orchestrator_model: string;
  privacy_mode?: boolean;
  routing_policy?: 'best_quality' | 'fastest' | 'cheapest' | 'privacy_first';
  budget_cap_usd?: number | null;
  daily_budget_cap_usd?: number | null;
  ambient_motion?: boolean;
  reduced_motion_override?: boolean;
  theme_preference?: 'dark' | 'light' | null;
  created_at: string;
  updated_at: string;
};

export type UserApiKeyRow = {
  id: string;
  user_id: string;
  provider: ApiKeyProvider;
  encrypted_key: string;
  iv: string;
  auth_tag: string;
  key_hint: string;
  key_version?: number;
  is_valid: boolean;
  created_at: string;
  updated_at: string;
};

export type WorkspaceRow = {
  id: string;
  user_id: string;
  name: string;
  icon: string;
  color: string;
  system_prompt: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type ThreadRow = {
  id: string;
  workspace_id: string | null;
  user_id: string;
  title: string;
  mode: ThreadMode;
  active_model: string;
  compare_models: string[];
  handoff_summary: Json | null;
  is_pinned: boolean;
  system_prompt?: string | null;
  pinned_context?: Json;
  deleted_at?: string | null;
  share_token?: string | null;
  share_include_attachments?: boolean;
  created_at: string;
  updated_at: string;
};

export type MessageRow = {
  id: string;
  thread_id: string;
  user_id: string;
  role: MessageRole;
  content: string;
  model_id: string | null;
  compare_group_id: string | null;
  is_synthesized: boolean;
  attachments: Json;
  citations: Json;
  token_usage: Json | null;
  error_info: Json | null;
  parent_message_id?: string | null;
  branch_index?: number;
  feedback_rating?: number | null;
  feedback_reason?: string | null;
  reasoning_text?: string | null;
  reasoning_ms?: number | null;
  routed_from?: string | null;
  routing_reason?: string | null;
  tool_calls?: Json;
  latency_ms?: number | null;
  cost_usd?: number | null;
  status?: MessageStatus;
  client_message_id?: string | null;
  created_at: string;
};

export type ArtifactRow = {
  id: string;
  thread_id: string;
  user_id: string;
  title: string;
  artifact_type: ArtifactType;
  language: string | null;
  current_version: number;
  google_doc_url: string | null;
  files?: Json;
  active_file_path?: string | null;
  share_token?: string | null;
  created_at: string;
  updated_at: string;
};

export type ArtifactVersionRow = {
  id: string;
  artifact_id: string;
  user_id: string;
  version_number: number;
  content: string | null;
  media_url: string | null;
  prompt_note: string | null;
  created_at: string;
};

export type DocumentChunkRow = {
  id: string;
  thread_id: string;
  user_id: string;
  file_name: string;
  file_path: string;
  chunk_index: number;
  content: string;
  embedding: number[] | null;
  created_at: string;
};

export type PromptPresetRow = {
  id: string;
  user_id: string;
  slash_command: string;
  title: string;
  prompt_template: string;
  preferred_model: string | null;
  mode?: ThreadMode;
  variables?: Json;
  sort_order?: number;
  created_at: string;
};

export type ArenaEvalRow = {
  id: string;
  user_id: string;
  thread_id: string | null;
  compare_group_id: string | null;
  blind_mode: boolean;
  winner_model: string | null;
  judge_model: string | null;
  judge_scores: Json;
  notes: string | null;
  lineup_name: string | null;
  models?: string[];
  created_at: string;
};

export type RoutingLogRow = {
  id: string;
  user_id: string;
  thread_id: string | null;
  policy: string | null;
  selected_model: string;
  reason: string | null;
  orchestrator_source?: 'llm' | 'heuristic' | null;
  ttft_ms?: number | null;
  latency_ms: number | null;
  input_tokens: number;
  output_tokens: number;
  cached_tokens?: number;
  reasoning_tokens?: number;
  estimated_cost_usd: number;
  baseline_cost_usd: number;
  fallback_used?: boolean;
  request_id?: string | null;
  created_at: string;
};

export type UsageLedgerRow = {
  id: string;
  user_id: string;
  thread_id: string | null;
  message_id: string | null;
  provider: string;
  model_id: string;
  request_id: string | null;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  reasoning_tokens: number;
  cost_usd: number;
  created_at: string;
};

export type StudioJobRow = {
  id: string;
  user_id: string;
  provider: string;
  mode: 't2i' | 'i2v' | 'i2i';
  prompt: string;
  settings: Json;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  result_url: string | null;
  storage_path?: string | null;
  idempotency_key?: string | null;
  external_task_id?: string | null;
  is_favorite?: boolean;
  error_message: string | null;
  cost_usd: number | null;
  created_at: string;
  updated_at: string;
};

export type CustomProviderRow = {
  id: string;
  user_id: string;
  name: string;
  base_url: string;
  encrypted_key: string | null;
  iv: string | null;
  auth_tag: string | null;
  key_hint: string | null;
  key_version?: number;
  created_at: string;
  updated_at: string;
};

export type CustomModelRow = {
  id: string;
  provider_id: string;
  user_id: string;
  model_slug: string;
  display_name: string;
  context_window: number;
  supports_vision: boolean;
  is_enabled: boolean;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: {
          id: string;
          email: string;
          full_name?: string | null;
          avatar_url?: string | null;
          onboarding_completed?: boolean;
          default_model?: string;
          orchestrator_model?: string;
          privacy_mode?: boolean;
          routing_policy?: 'best_quality' | 'fastest' | 'cheapest' | 'privacy_first';
          budget_cap_usd?: number | null;
          daily_budget_cap_usd?: number | null;
          ambient_motion?: boolean;
          reduced_motion_override?: boolean;
          theme_preference?: 'dark' | 'light' | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          full_name?: string | null;
          avatar_url?: string | null;
          onboarding_completed?: boolean;
          default_model?: string;
          orchestrator_model?: string;
          privacy_mode?: boolean;
          routing_policy?: 'best_quality' | 'fastest' | 'cheapest' | 'privacy_first';
          budget_cap_usd?: number | null;
          daily_budget_cap_usd?: number | null;
          ambient_motion?: boolean;
          reduced_motion_override?: boolean;
          theme_preference?: 'dark' | 'light' | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_api_keys: {
        Row: UserApiKeyRow;
        Insert: {
          id?: string;
          user_id: string;
          provider: ApiKeyProvider;
          encrypted_key: string;
          iv: string;
          auth_tag: string;
          key_hint: string;
          key_version?: number;
          is_valid?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          provider?: ApiKeyProvider;
          encrypted_key?: string;
          iv?: string;
          auth_tag?: string;
          key_hint?: string;
          key_version?: number;
          is_valid?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      workspaces: {
        Row: WorkspaceRow;
        Insert: {
          id?: string;
          user_id: string;
          name?: string;
          icon?: string;
          color?: string;
          system_prompt?: string | null;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          icon?: string;
          color?: string;
          system_prompt?: string | null;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      threads: {
        Row: ThreadRow;
        Insert: {
          id?: string;
          workspace_id?: string | null;
          user_id: string;
          title?: string;
          mode?: ThreadMode;
          active_model?: string;
          compare_models?: string[];
          handoff_summary?: Json | null;
          is_pinned?: boolean;
          system_prompt?: string | null;
          pinned_context?: Json;
          deleted_at?: string | null;
          share_token?: string | null;
          share_include_attachments?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string | null;
          user_id?: string;
          title?: string;
          mode?: ThreadMode;
          active_model?: string;
          compare_models?: string[];
          handoff_summary?: Json | null;
          is_pinned?: boolean;
          system_prompt?: string | null;
          pinned_context?: Json;
          deleted_at?: string | null;
          share_token?: string | null;
          share_include_attachments?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      messages: {
        Row: MessageRow;
        Insert: {
          id?: string;
          thread_id: string;
          user_id: string;
          role: MessageRole;
          content: string;
          model_id?: string | null;
          compare_group_id?: string | null;
          is_synthesized?: boolean;
          attachments?: Json;
          citations?: Json;
          token_usage?: Json | null;
          error_info?: Json | null;
          parent_message_id?: string | null;
          branch_index?: number;
          feedback_rating?: number | null;
          feedback_reason?: string | null;
          reasoning_text?: string | null;
          reasoning_ms?: number | null;
          routed_from?: string | null;
          routing_reason?: string | null;
          tool_calls?: Json;
          latency_ms?: number | null;
          cost_usd?: number | null;
          status?: MessageStatus;
          client_message_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          thread_id?: string;
          user_id?: string;
          role?: MessageRole;
          content?: string;
          model_id?: string | null;
          compare_group_id?: string | null;
          is_synthesized?: boolean;
          attachments?: Json;
          citations?: Json;
          token_usage?: Json | null;
          error_info?: Json | null;
          parent_message_id?: string | null;
          branch_index?: number;
          feedback_rating?: number | null;
          feedback_reason?: string | null;
          reasoning_text?: string | null;
          reasoning_ms?: number | null;
          routed_from?: string | null;
          routing_reason?: string | null;
          tool_calls?: Json;
          latency_ms?: number | null;
          cost_usd?: number | null;
          status?: MessageStatus;
          client_message_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      artifacts: {
        Row: ArtifactRow;
        Insert: {
          id?: string;
          thread_id: string;
          user_id: string;
          title: string;
          artifact_type: ArtifactType;
          language?: string | null;
          current_version?: number;
          google_doc_url?: string | null;
          files?: Json;
          active_file_path?: string | null;
          share_token?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          thread_id?: string;
          user_id?: string;
          title?: string;
          artifact_type?: ArtifactType;
          language?: string | null;
          current_version?: number;
          google_doc_url?: string | null;
          files?: Json;
          active_file_path?: string | null;
          share_token?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      artifact_versions: {
        Row: ArtifactVersionRow;
        Insert: {
          id?: string;
          artifact_id: string;
          user_id: string;
          version_number: number;
          content?: string | null;
          media_url?: string | null;
          prompt_note?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          artifact_id?: string;
          user_id?: string;
          version_number?: number;
          content?: string | null;
          media_url?: string | null;
          prompt_note?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      document_chunks: {
        Row: DocumentChunkRow;
        Insert: {
          id?: string;
          thread_id: string;
          user_id: string;
          file_name: string;
          file_path: string;
          chunk_index: number;
          content: string;
          embedding?: number[] | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          thread_id?: string;
          user_id?: string;
          file_name?: string;
          file_path?: string;
          chunk_index?: number;
          content?: string;
          embedding?: number[] | null;
          created_at?: string;
        };
        Relationships: [];
      };
      prompt_presets: {
        Row: PromptPresetRow;
        Insert: {
          id?: string;
          user_id: string;
          slash_command: string;
          title: string;
          prompt_template: string;
          preferred_model?: string | null;
          mode?: ThreadMode;
          variables?: Json;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          slash_command?: string;
          title?: string;
          prompt_template?: string;
          preferred_model?: string | null;
          mode?: ThreadMode;
          variables?: Json;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      arena_evals: {
        Row: ArenaEvalRow;
        Insert: {
          id?: string;
          user_id: string;
          thread_id?: string | null;
          compare_group_id?: string | null;
          blind_mode?: boolean;
          winner_model?: string | null;
          judge_model?: string | null;
          judge_scores?: Json;
          notes?: string | null;
          lineup_name?: string | null;
          models?: string[];
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          thread_id?: string | null;
          compare_group_id?: string | null;
          blind_mode?: boolean;
          winner_model?: string | null;
          judge_model?: string | null;
          judge_scores?: Json;
          notes?: string | null;
          lineup_name?: string | null;
          models?: string[];
          created_at?: string;
        };
        Relationships: [];
      };
      routing_logs: {
        Row: RoutingLogRow;
        Insert: {
          id?: string;
          user_id: string;
          thread_id?: string | null;
          policy?: string | null;
          selected_model: string;
          reason?: string | null;
          orchestrator_source?: 'llm' | 'heuristic' | null;
          ttft_ms?: number | null;
          latency_ms?: number | null;
          input_tokens?: number;
          output_tokens?: number;
          cached_tokens?: number;
          reasoning_tokens?: number;
          estimated_cost_usd?: number;
          baseline_cost_usd?: number;
          fallback_used?: boolean;
          request_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          thread_id?: string | null;
          policy?: string | null;
          selected_model?: string;
          reason?: string | null;
          orchestrator_source?: 'llm' | 'heuristic' | null;
          ttft_ms?: number | null;
          latency_ms?: number | null;
          input_tokens?: number;
          output_tokens?: number;
          cached_tokens?: number;
          reasoning_tokens?: number;
          estimated_cost_usd?: number;
          baseline_cost_usd?: number;
          fallback_used?: boolean;
          request_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      usage_ledger: {
        Row: UsageLedgerRow;
        Insert: {
          id?: string;
          user_id: string;
          thread_id?: string | null;
          message_id?: string | null;
          provider: string;
          model_id: string;
          request_id?: string | null;
          input_tokens?: number;
          output_tokens?: number;
          cached_tokens?: number;
          reasoning_tokens?: number;
          cost_usd?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          thread_id?: string | null;
          message_id?: string | null;
          provider?: string;
          model_id?: string;
          request_id?: string | null;
          input_tokens?: number;
          output_tokens?: number;
          cached_tokens?: number;
          reasoning_tokens?: number;
          cost_usd?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      studio_jobs: {
        Row: StudioJobRow;
        Insert: {
          id?: string;
          user_id: string;
          provider?: string;
          mode: 't2i' | 'i2v' | 'i2i';
          prompt: string;
          settings?: Json;
          status?: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
          progress?: number;
          result_url?: string | null;
          storage_path?: string | null;
          idempotency_key?: string | null;
          external_task_id?: string | null;
          is_favorite?: boolean;
          error_message?: string | null;
          cost_usd?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          provider?: string;
          mode?: 't2i' | 'i2v' | 'i2i';
          prompt?: string;
          settings?: Json;
          status?: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
          progress?: number;
          result_url?: string | null;
          storage_path?: string | null;
          idempotency_key?: string | null;
          external_task_id?: string | null;
          is_favorite?: boolean;
          error_message?: string | null;
          cost_usd?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      custom_providers: {
        Row: CustomProviderRow;
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          base_url: string;
          encrypted_key?: string | null;
          iv?: string | null;
          auth_tag?: string | null;
          key_hint?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          base_url?: string;
          encrypted_key?: string | null;
          iv?: string | null;
          auth_tag?: string | null;
          key_hint?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      custom_models: {
        Row: CustomModelRow;
        Insert: {
          id?: string;
          provider_id: string;
          user_id: string;
          model_slug: string;
          display_name: string;
          context_window?: number;
          supports_vision?: boolean;
          is_enabled?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          provider_id?: string;
          user_id?: string;
          model_slug?: string;
          display_name?: string;
          context_window?: number;
          supports_vision?: boolean;
          is_enabled?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      requesting_user_id: {
        Args: Record<string, never>;
        Returns: string;
      };
      match_document_chunks: {
        Args: {
          p_thread_id: string;
          p_query_embedding: number[];
          p_match_count?: number;
          p_user_id?: string;
        };
        Returns: Array<{
          id: string;
          file_name: string;
          content: string;
          similarity: number;
        }>;
      };
      record_usage_ledger_atomic: {
        Args: {
          p_user_id: string;
          p_thread_id?: string | null;
          p_message_id?: string | null;
          p_provider?: string;
          p_model_id?: string;
          p_request_id?: string | null;
          p_input_tokens?: number;
          p_output_tokens?: number;
          p_cached_tokens?: number;
          p_reasoning_tokens?: number;
          p_cost_usd?: number;
        };
        Returns: string | null;
      };
      get_workspace_bootstrap: {
        Args: {
          p_user_id: string;
          p_email?: string | null;
          p_thread_limit?: number;
        };
        Returns: Json;
      };
      get_user_monthly_and_daily_spend: {
        Args: {
          p_user_id: string;
          p_month_start: string;
          p_day_start: string;
        };
        Returns: Array<{
          daily_spend_usd: number;
          monthly_spend_usd: number;
        }>;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
