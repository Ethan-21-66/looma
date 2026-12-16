import { z } from 'zod';
import { DEFAULT_COMPARE_MODELS, DEFAULT_MODEL_ID } from '@/lib/ai/registry';

export const ApiErrorCodeSchema = z.enum([
  'AUTH_REQUIRED',
  'KEY_MISSING',
  'KEY_INVALID',
  'RATE_LIMITED',
  'QUOTA_EXCEEDED',
  'CONTENT_FILTERED',
  'TIMEOUT',
  'UPSTREAM_5XX',
  'CONTEXT_TOO_LONG',
  'VALIDATION',
  'NOT_FOUND',
  'FORBIDDEN',
]);

export const ApiErrorPayloadSchema = z.object({
  code: ApiErrorCodeSchema,
  message: z.string(),
  retryable: z.boolean(),
  provider: z.string().optional(),
  status: z.number().int(),
  requestId: z.string(),
});

export const RoutingPolicySchema = z.enum([
  'best_quality',
  'fastest',
  'cheapest',
  'privacy_first',
]);

export const AttachmentSchema = z.object({
  name: z.string().min(1).max(200),
  type: z.string().min(1).max(160),
  storagePath: z.string().min(1).max(500),
  size: z.number().nonnegative(),
  kind: z.enum(['image', 'document']).optional(),
  dataUrl: z
    .string()
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i)
    .optional(),
  signedUrl: z.string().url().max(2000).optional(),
  chunkCount: z.number().int().nonnegative().optional(),
  useFullDocument: z.boolean().optional(),
});

export const PinnedContextSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().min(1).max(200),
  content: z.string().min(1).max(16000),
  createdAt: z.string().max(64).optional(),
});

export const ModelParamsSchema = z.object({
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().min(128).max(65536).optional(),
  topP: z.number().min(0.05).max(1).optional(),
});

export const HandoffSummarySchema = z.object({
  goal: z.string(),
  decisions: z.array(z.string()),
  constraints: z.array(z.string()),
  currentState: z.string(),
  openQuestions: z.array(z.string()),
  lastModelId: z.string(),
  updatedAt: z.string(),
});

export const ChatMessageInputSchema = z.object({
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string().min(1).max(200_000),
});

export const ChatRequestSchema = z.object({
  threadId: z.string().min(1).max(128).optional(),
  workspaceId: z.string().max(128).optional(),
  clientMessageId: z.string().min(1).max(128).optional(),
  modelId: z.string().min(1).max(160).default(DEFAULT_MODEL_ID),
  routingPolicy: RoutingPolicySchema.optional(),
  orchestratorModelId: z.string().max(160).optional(),
  parentMessageId: z.string().max(128).nullable().optional(),
  branchIndex: z.number().int().min(0).max(100).optional(),
  messages: z.array(ChatMessageInputSchema).min(1).max(200),
  attachments: z.array(AttachmentSchema).max(20).default([]),
  tavilyEnabled: z.boolean().default(false),
  handoffSummary: HandoffSummarySchema.nullable().optional(),
  systemPrompt: z.string().max(16000).optional(),
  threadSystemPrompt: z.string().max(16000).optional(),
  pinnedContexts: z.array(PinnedContextSchema).max(25).default([]),
  modelParams: ModelParamsSchema.optional(),
  demoPreviewMode: z.boolean().optional(),
  assistantMessageId: z.string().max(128).optional(),
});

export const CompareRequestSchema = z.object({
  threadId: z.string().min(1).max(128).optional(),
  workspaceId: z.string().max(128).optional(),
  models: z
    .array(z.string().min(1).max(160))
    .min(1)
    .max(4)
    .default(DEFAULT_COMPARE_MODELS),
  compareGroupId: z.string().max(128).optional(),
  synthesize: z.boolean().default(false),
  stream: z.boolean().default(false),
  judge: z.boolean().default(false),
  judgeCriteria: z.string().max(1000).optional(),
  synthesizerModelId: z.string().max(160).optional(),
  orchestratorModelId: z.string().max(160).optional(),
  columnResponses: z
    .array(
      z.object({
        modelId: z.string().min(1).max(160),
        content: z.string().max(200_000),
      })
    )
    .max(4)
    .optional(),
  messages: z.array(ChatMessageInputSchema).max(200).default([]),
  attachments: z.array(AttachmentSchema).max(20).default([]),
  tavilyEnabled: z.boolean().default(false),
  handoffSummary: HandoffSummarySchema.nullable().optional(),
  systemPrompt: z.string().max(16000).optional(),
  threadSystemPrompt: z.string().max(16000).optional(),
  pinnedContexts: z.array(PinnedContextSchema).max(25).default([]),
  modelParams: ModelParamsSchema.optional(),
  demoPreviewMode: z.boolean().optional(),
});

export const EnhanceRequestSchema = z.object({
  prompt: z.string().min(1).max(16000),
  orchestratorModelId: z.string().max(160).optional(),
  fallbackModelId: z.string().max(160).optional(),
  demoPreviewMode: z.boolean().default(false),
});

export const HandoffRequestSchema = z.object({
  threadId: z.string().min(1).max(128),
  previousModelId: z.string().min(1).max(160),
  nextModelId: z.string().min(1).max(160),
  orchestratorModelId: z.string().max(160).optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant', 'system']),
        content: z.string().max(200_000),
      })
    )
    .max(200)
    .default([]),
  previousLedger: HandoffSummarySchema.nullable().optional(),
});

export const TitleRequestSchema = z.object({
  threadId: z.string().min(1).max(128),
  userMessage: z.string().min(1).max(4000),
  assistantMessage: z.string().max(4000).optional(),
  orchestratorModelId: z.string().max(160).optional(),
  fallbackModelId: z.string().max(160).optional(),
});

export const ApiKeyProviderSchema = z.enum([
  'gemini',
  'openrouter',
  'openai',
  'anthropic',
  'groq',
  'mistral',
  'cohere',
  'kling',
  'tavily',
]);

export const SaveKeySchema = z.object({
  provider: ApiKeyProviderSchema,
  apiKey: z.string().trim().min(8, 'API key is too short').max(500),
});

export const TestProviderSchema = z.object({
  provider: z.enum([
    'gemini',
    'anthropic',
    'openai',
    'openrouter',
    'groq',
    'mistral',
    'cohere',
    'tavily',
    'kling',
    'custom',
  ]),
  rawApiKey: z.string().max(500).optional(),
  customProviderId: z.string().max(128).optional(),
  customBaseUrl: z.string().max(500).optional(),
  customModelSlug: z.string().max(160).optional(),
});

export const PatchProfileSchema = z.object({
  defaultModel: z.string().min(1).max(160).optional(),
  orchestratorModel: z.string().min(1).max(160).optional(),
  privacyMode: z.boolean().optional(),
  routingPolicy: RoutingPolicySchema.optional(),
  budgetCapUsd: z.number().nonnegative().nullable().optional(),
  dailyBudgetCapUsd: z.number().nonnegative().nullable().optional(),
  onboardingCompleted: z.boolean().optional(),
  ambientMotion: z.boolean().optional(),
  reducedMotionOverride: z.boolean().optional(),
  themePreference: z.enum(['dark', 'light']).nullable().optional(),
});

export const UpdateThreadSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().min(1).max(160).optional(),
  isPinned: z.boolean().optional(),
  workspaceId: z.string().max(128).nullable().optional(),
  activeModel: z.string().max(160).optional(),
  mode: z.enum(['chat', 'compare', 'studio']).optional(),
  restore: z.boolean().optional(),
  systemPrompt: z.string().max(16000).nullable().optional(),
  pinnedContext: z.array(PinnedContextSchema).max(25).optional(),
});

export const DuplicateThreadSchema = z.object({
  sourceThreadId: z.string().min(1).max(128),
  newThreadId: z.string().max(128).optional(),
});

export const ArtifactFileSchema = z.object({
  path: z.string().min(1).max(260),
  language: z.string().max(64).nullable().optional(),
  content: z.string().max(400_000),
});

export const UpsertArtifactSchema = z.object({
  id: z.string().max(128).optional(),
  threadId: z.string().min(1).max(128),
  title: z.string().trim().min(1).max(200),
  artifactType: z.enum(['code', 'markdown', 'html', 'diagram', 'image', 'video']),
  language: z.string().max(64).nullable().optional(),
  content: z.string().max(400_000).nullable().optional(),
  mediaUrl: z.string().max(200_000).nullable().optional(),
  promptNote: z.string().max(500).nullable().optional(),
  versionNumber: z.number().int().min(1).max(500).optional(),
  files: z.array(ArtifactFileSchema).max(50).optional(),
  activeFilePath: z.string().max(260).nullable().optional(),
});

export const PatchArtifactSchema = z.object({
  artifactId: z.string().min(1).max(128),
  shareEnabled: z.boolean().optional(),
  googleDocUrl: z.string().max(1000).nullable().optional(),
  activeFilePath: z.string().max(260).nullable().optional(),
});

export const ShareThreadSchema = z.object({
  threadId: z.string().min(1).max(128),
  enabled: z.boolean(),
  includeAttachments: z.boolean().default(false),
});

export const PatchMessageSchema = z.object({
  messageId: z.string().min(1).max(128),
  feedbackRating: z.union([z.literal(-1), z.literal(1), z.null()]).optional(),
  feedbackReason: z.string().max(400).nullable().optional(),
  branchIndex: z.number().int().min(0).max(100).optional(),
});

export const CreateWorkspaceSchema = z.object({
  name: z.string().min(1).max(50),
  icon: z.string().max(32).default('folder'),
  color: z.string().max(24).default('#E04422'),
  systemPrompt: z.string().max(4000).nullable().optional(),
});

export const UpdateWorkspaceSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(50).optional(),
  icon: z.string().max(32).optional(),
  color: z.string().max(24).optional(),
  systemPrompt: z.string().max(4000).nullable().optional(),
});

export const CreatePresetSchema = z.object({
  id: z.string().max(128).optional(),
  title: z.string().trim().min(1).max(120),
  command: z.string().trim().min(1).max(40),
  prompt: z.string().trim().min(1).max(8000),
  mode: z.enum(['chat', 'compare']).default('chat'),
  preferredModel: z.string().max(160).nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

export const PatchPresetSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().trim().min(1).max(120).optional(),
  command: z.string().trim().min(1).max(40).optional(),
  prompt: z.string().trim().min(1).max(8000).optional(),
  mode: z.enum(['chat', 'compare']).optional(),
  preferredModel: z.string().max(160).nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

export const SearchRequestSchema = z.object({
  query: z.string().trim().min(1).max(500),
  maxResults: z.number().int().min(1).max(10).optional(),
  demoPreviewMode: z.boolean().default(false),
});

export const StudioJobCreateSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  mediaType: z.enum(['image', 'video']).default('image'),
  mode: z.enum(['t2i', 'i2v', 'i2i']).optional(),
  aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:3', '21:9']).default('16:9'),
  sourceImageUrl: z
    .string()
    .max(200_000)
    .refine(
      (val) =>
        val === '' ||
        val.startsWith('https://') ||
        val.startsWith('http://') ||
        val.startsWith('data:image/'),
      'Reference image must be an HTTP(S) URL or data:image URI'
    )
    .optional(),
  modelVersion: z
    .enum([
      'kling-v3',
      'kling-v2-1',
      'kling-v2-master',
      'kling-v1.5',
      'kling-v1.6',
    ])
    .optional(),
  count: z.number().int().min(1).max(4).optional(),
  negativePrompt: z.string().max(1000).optional(),
  seed: z.number().int().min(0).max(2147483647).optional(),
  stylePreset: z
    .enum(['none', 'cinematic', 'photoreal', 'editorial', 'anime', '3d_render'])
    .optional(),
  duration: z.enum(['5', '10']).optional(),
  resolution: z.enum(['720p', '1080p', '4k']).optional(),
  cameraMotion: z
    .enum(['static', 'pan_left', 'pan_right', 'tilt_up', 'zoom_in', 'orbit'])
    .optional(),
  idempotencyKey: z.string().min(1).max(128).optional(),
  demoPreviewMode: z.boolean().default(false),
});

export const PatchStudioJobSchema = z.object({
  action: z.enum(['retry', 'cancel', 'favorite']),
  isFavorite: z.boolean().optional(),
  demoPreviewMode: z.boolean().default(false),
});

export const SaveArenaEvalSchema = z.object({
  threadId: z.string().max(128).nullable().optional(),
  compareGroupId: z.string().min(1).max(128),
  blindMode: z.boolean().optional(),
  winnerModel: z.string().max(160).nullable().optional(),
  judgeModel: z.string().max(160).nullable().optional(),
  judgeScores: z
    .array(
      z.object({
        modelId: z.string().max(160),
        score: z.number().min(0).max(10),
        reasoning: z.string().max(1000),
      })
    )
    .max(8)
    .optional(),
  notes: z.string().max(1000).nullable().optional(),
  lineupName: z.string().max(120).nullable().optional(),
  models: z.array(z.string().max(160)).max(8).optional(),
});

export const GoogleDocsExportSchema = z.object({
  artifactId: z.string().max(128).optional(),
  title: z.string().min(1).max(200),
  content: z.string().min(1).max(250_000),
  artifactType: z
    .enum(['code', 'markdown', 'html', 'diagram', 'image', 'video'])
    .default('markdown'),
});

export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  version: z.string(),
  status: z.enum(['healthy', 'degraded']),
  database: z.enum(['connected', 'mocked', 'error']),
  mode: z.enum(['live', 'local-fallback']),
  message: z.string(),
  timestamp: z.string(),
  latencyMs: z.number(),
  checks: z.object({
    db: z.object({
      ok: z.boolean(),
      mode: z.enum(['live', 'mocked', 'error']),
      latencyMs: z.number(),
      message: z.string(),
    }),
    env: z.object({
      ok: z.boolean(),
      mockMode: z.boolean(),
      missingRequired: z.array(z.string()),
    }),
    backend: z
      .object({
        configured: z.boolean(),
        ok: z.boolean(),
        status: z.enum(['connected', 'unconfigured', 'error']),
        latencyMs: z.number(),
        version: z.string().optional(),
        capabilities: z.array(z.string()).optional(),
        message: z.string().optional(),
      })
      .optional(),
  }),
  auth: z.object({
    configured: z.boolean(),
    mode: z.enum(['clerk-live', 'clerk-dev', 'unconfigured']),
  }),
  providers: z.object({
    gemini: z.boolean(),
    anthropic: z.boolean(),
    openai: z.boolean(),
    openrouter: z.boolean(),
    groq: z.boolean(),
    mistral: z.boolean(),
    cohere: z.boolean(),
    kling: z.boolean(),
    tavily: z.boolean(),
    sentry: z.boolean(),
  }),
});

export type ChatRequestPayload = z.infer<typeof ChatRequestSchema>;
export type ChatRequestInput = z.input<typeof ChatRequestSchema>;
export type CompareRequestPayload = z.infer<typeof CompareRequestSchema>;
export type CompareRequestInput = z.input<typeof CompareRequestSchema>;
export type HealthResponsePayload = z.infer<typeof HealthResponseSchema>;
