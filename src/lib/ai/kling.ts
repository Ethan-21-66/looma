import { createHmac, timingSafeEqual } from 'node:crypto';
import { getDecryptedUserApiKey } from '@/lib/db/queries';
import { isUsableKey } from './router';

export class MissingKlingKeyError extends Error {
  readonly code = 'MISSING_API_KEY';
  constructor(message = 'No Kling AI key configured. Add a BYOK key in Settings or enable Demo Preview Mode.') {
    super(message);
    this.name = 'MissingKlingKeyError';
  }
}

export type MediaType = 'image' | 'video';
export type StudioJobMode = 't2i' | 'i2v' | 'i2i';
export type MediaTaskStatus =
  | 'submitted'
  | 'processing'
  | 'succeed'
  | 'failed'
  | 'cancelled';
export type KlingModelVersion =
  | 'kling-v3'
  | 'kling-v2-1'
  | 'kling-v2-master'
  | 'kling-v1.5'
  | 'kling-v1.6';
export type KlingStylePreset =
  | 'none'
  | 'cinematic'
  | 'photoreal'
  | 'editorial'
  | 'anime'
  | '3d_render';
export type KlingCameraMotion =
  | 'static'
  | 'pan_left'
  | 'pan_right'
  | 'tilt_up'
  | 'zoom_in'
  | 'orbit';
export type MediaResolution = '720p' | '1080p' | '4k';

export interface MediaGenerationTask {
  taskId: string;
  mediaType: MediaType;
  prompt: string;
  sourceImageUrl?: string;
  aspectRatio: string;
  modelVersion?: KlingModelVersion;
  count?: number;
  negativePrompt?: string;
  seed?: number;
  stylePreset?: KlingStylePreset;
  duration?: '5' | '10';
  resolution?: MediaResolution;
  cameraMotion?: KlingCameraMotion;
  progress?: number;
  etaSeconds?: number;
  status: MediaTaskStatus;
  mediaUrl?: string;
  mediaUrls?: string[];
  source: 'live' | 'mock';
  createdAt: string;
  error?: string;
}

const mockMediaTasks = new Map<
  string,
  MediaGenerationTask & { pollCount: number }
>();

export function resetMockMediaTasksForTests(): void {
  mockMediaTasks.clear();
}

export function cancelMockMediaTask(taskId: string): MediaGenerationTask | null {
  const existing = mockMediaTasks.get(taskId);
  if (!existing) return null;
  existing.status = 'cancelled';
  existing.progress = 0;
  existing.etaSeconds = 0;
  return {
    ...existing,
  };
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export function createKlingJwt(accessKey: string, secretKey: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: accessKey,
      exp: now + 1800,
      nbf: now - 5,
    })
  );
  const signingInput = `${header}.${payload}`;
  const signature = createHmac('sha256', secretKey)
    .update(signingInput)
    .digest();
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

function buildMockSvgDataUrl(
  prompt: string,
  mediaType: MediaType,
  meta?: {
    variant?: number;
    stylePreset?: string;
    aspectRatio?: string;
    resolution?: string;
  }
): string {
  const safeTitle = prompt
    .replace(/[<>&"']/g, '')
    .slice(0, 44)
    .trim();
  const variantNum = (meta?.variant ?? 0) + 1;
  const palettes = [
    ['#18181b', '#3f3f46', '#c8702a'],
    ['#0f172a', '#1e293b', '#0284c7'],
    ['#14241e', '#1e3a2f', '#10b981'],
    ['#231815', '#3d2820', '#d97706'],
  ];
  const [c1, c2, c3] = palettes[(variantNum - 1) % palettes.length];
  const label =
    mediaType === 'video'
      ? `KLING VIDEO RENDER #${variantNum}`
      : `KLING IMAGE RENDER #${variantNum}`;
  const subtitle = [
    meta?.aspectRatio ?? '16:9',
    meta?.resolution ?? '1080p',
    meta?.stylePreset && meta.stylePreset !== 'none' ? meta.stylePreset : 'studio',
  ].join(' · ');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="55%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="${c3}"/>
      </linearGradient>
    </defs>
    <rect width="800" height="480" rx="20" fill="url(#g)"/>
    <circle cx="620" cy="120" r="90" fill="rgba(255,255,255,0.10)"/>
    <circle cx="180" cy="340" r="120" fill="rgba(255,255,255,0.06)"/>
    <text x="48" y="84" fill="#f4f4f5" font-family="ui-monospace, monospace" font-size="14" letter-spacing="2">${label}</text>
    <text x="48" y="245" fill="#ffffff" font-family="ui-sans-serif, system-ui, sans-serif" font-size="28" font-weight="700">${safeTitle || 'Generated Studio Asset'}</text>
    <text x="48" y="286" fill="#d4d4d8" font-family="ui-monospace, monospace" font-size="13">${subtitle}</text>
    <text x="48" y="420" fill="#a1a1aa" font-family="ui-sans-serif, system-ui, sans-serif" font-size="13">Local mock output — add KLING_ACCESS_KEY &amp; KLING_SECRET_KEY in Settings for live renders</text>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

export type KlingAuthCredentials =
  | { mode: 'bearer'; token: string }
  | { mode: 'jwt'; accessKey: string; secretKey: string };

export function isKlingBearerToken(value: string | undefined | null): boolean {
  return Boolean(value && isUsableKey(value) && value.trim().startsWith('api-key-kling-'));
}

export function buildKlingAuthHeader(creds: KlingAuthCredentials): string {
  return creds.mode === 'bearer'
    ? `Bearer ${creds.token}`
    : `Bearer ${createKlingJwt(creds.accessKey, creds.secretKey)}`;
}

export function hasKlingServerCredentials(byokKling?: string | null): boolean {
  const trimmedByok = byokKling?.trim();
  if (isKlingBearerToken(trimmedByok)) return true;
  if (trimmedByok && trimmedByok.includes(':')) {
    const [ak, sk] = trimmedByok.split(':', 2);
    if (isUsableKey(ak) && isUsableKey(sk)) return true;
  }
  const envAccess = process.env.KLING_ACCESS_KEY?.trim();
  const envSecret = process.env.KLING_SECRET_KEY?.trim();
  if (isKlingBearerToken(envSecret) || isKlingBearerToken(envAccess)) return true;
  if (isUsableKey(trimmedByok ?? envAccess) && isUsableKey(envSecret)) return true;
  return false;
}

export async function resolveKlingCredentials(
  userId?: string | null
): Promise<KlingAuthCredentials | null> {
  let accessKey: string | null = null;
  if (userId) {
    const byok = await getDecryptedUserApiKey(userId, 'kling');
    if (isUsableKey(byok)) {
      const trimmed = byok.trim();
      if (isKlingBearerToken(trimmed)) {
        return { mode: 'bearer', token: trimmed };
      }
      if (trimmed.includes(':')) {
        const [ak, sk] = trimmed.split(':', 2);
        if (isUsableKey(ak) && isUsableKey(sk)) {
          return { mode: 'jwt', accessKey: ak.trim(), secretKey: sk.trim() };
        }
      }
      accessKey = trimmed;
    }
  }

  const envAccess = accessKey ?? process.env.KLING_ACCESS_KEY?.trim();
  const envSecret = process.env.KLING_SECRET_KEY?.trim();

  if (envAccess && isKlingBearerToken(envAccess)) {
    return { mode: 'bearer', token: envAccess };
  }
  if (envSecret && isKlingBearerToken(envSecret) && !isUsableKey(envAccess)) {
    return { mode: 'bearer', token: envSecret };
  }
  if (isUsableKey(envAccess) && isUsableKey(envSecret)) {
    return { mode: 'jwt', accessKey: envAccess, secretKey: envSecret };
  }

  return null;
}

export async function validateKlingCredentials(params: {
  userId?: string | null;
  rawApiKey?: string;
  abortSignal?: AbortSignal;
}): Promise<{
  ok: boolean;
  status: 'valid' | 'invalid' | 'rate_limited';
  latencyMs: number;
  message: string;
}> {
  const startedAt = Date.now();
  let creds: KlingAuthCredentials | null = null;

  const raw = params.rawApiKey?.trim();
  if (raw) {
    if (isKlingBearerToken(raw)) {
      creds = { mode: 'bearer', token: raw };
    } else if (raw.includes(':')) {
      const [ak, sk] = raw.split(':', 2);
      if (isUsableKey(ak) && isUsableKey(sk)) {
        creds = { mode: 'jwt', accessKey: ak.trim(), secretKey: sk.trim() };
      }
    } else if (isUsableKey(raw) && isUsableKey(process.env.KLING_SECRET_KEY)) {
      creds = {
        mode: 'jwt',
        accessKey: raw,
        secretKey: process.env.KLING_SECRET_KEY!.trim(),
      };
    }
  } else {
    creds = await resolveKlingCredentials(params.userId);
  }

  if (!creds) {
    return {
      ok: false,
      status: 'invalid',
      latencyMs: Date.now() - startedAt,
      message:
        'Kling requires an api-key-kling-... Bearer token or accessKey:secretKey pair (KLING_ACCESS_KEY + KLING_SECRET_KEY).',
    };
  }

  try {
    const authHeader = buildKlingAuthHeader(creds);
    const timeoutSignal = AbortSignal.timeout(8000);
    const signal = params.abortSignal
      ? AbortSignal.any([params.abortSignal, timeoutSignal])
      : timeoutSignal;

    const res = await fetch(
      'https://api.klingai.com/v1/images/generations?pageNum=1&pageSize=1',
      {
        method: 'GET',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        signal,
      }
    );

    if (res.status === 429) {
      return {
        ok: false,
        status: 'rate_limited',
        latencyMs: Date.now() - startedAt,
        message: 'Kling API rate limit exceeded (HTTP 429).',
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status: 'invalid',
        latencyMs: Date.now() - startedAt,
        message: `Kling rejected JWT credentials (HTTP ${res.status}).`,
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        status: 'invalid',
        latencyMs: Date.now() - startedAt,
        message: `Kling endpoint check failed (HTTP ${res.status}).`,
      };
    }

    return {
      ok: true,
      status: 'valid',
      latencyMs: Date.now() - startedAt,
      message: 'Kling AI JWT credentials verified against live API.',
    };
  } catch (err) {
    return {
      ok: false,
      status: 'invalid',
      latencyMs: Date.now() - startedAt,
      message:
        err instanceof Error
          ? err.message
          : 'Failed to reach Kling API endpoint.',
    };
  }
}

export function toKlingApiModelName(
  version?: KlingModelVersion,
  mediaType?: MediaType,
  hasSourceImage?: boolean
): string {
  // Kling's /v1/images/generations discontinued kling-v1-5 (404 code 1203);
  // currently supported enum values are kling-v2-1 and kling-v3 (default kling-v3).
  if (mediaType === 'image') {
    if (version === 'kling-v2-1') return 'kling-v2-1';
    return 'kling-v3';
  }
  // Video endpoints: kling-v2-master supports both text2video and image2video;
  // kling-v2-1 is supported for image2video.
  if (version === 'kling-v2-master') return 'kling-v2-master';
  if (version === 'kling-v2-1') {
    return hasSourceImage ? 'kling-v2-1' : 'kling-v2-master';
  }
  return hasSourceImage ? 'kling-v2-1' : 'kling-v2-master';
}

function normalizeKlingImageInput(sourceImageUrl?: string): string | undefined {
  if (!sourceImageUrl) return undefined;
  const trimmed = sourceImageUrl.trim();
  if (!trimmed) return undefined;
  // Kling REST API requires raw base64 (without data:image/...;base64, prefix) or an HTTP(S) URL
  const dataUrlMatch = /^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/i.exec(trimmed);
  if (dataUrlMatch) {
    return dataUrlMatch[1];
  }
  return trimmed;
}

export async function startKlingGeneration(params: {
  prompt: string;
  mediaType: MediaType;
  aspectRatio?: string;
  sourceImageUrl?: string;
  modelVersion?: KlingModelVersion;
  count?: number;
  negativePrompt?: string;
  seed?: number;
  stylePreset?: KlingStylePreset;
  duration?: '5' | '10';
  resolution?: MediaResolution;
  cameraMotion?: KlingCameraMotion;
  userId?: string | null;
  demoPreviewMode?: boolean;
}): Promise<MediaGenerationTask> {
  const aspectRatio = params.aspectRatio ?? '16:9';
  const count = Math.min(4, Math.max(1, params.count ?? 1));
  const modelVersion =
    params.modelVersion ??
    (params.mediaType === 'video' ? 'kling-v2-master' : 'kling-v3');
  const stylePreset = params.stylePreset ?? 'none';
  const styledPrompt =
    stylePreset !== 'none'
      ? `${params.prompt.trim()}, ${stylePreset.replace('_', ' ')} style`
      : params.prompt.trim();

  const creds = await resolveKlingCredentials(params.userId);

  if (!creds) {
    if (params.demoPreviewMode === false) {
      throw new MissingKlingKeyError();
    }
    const taskId = `mock-kling-${crypto.randomUUID().slice(0, 8)}`;
    const task: MediaGenerationTask = {
      taskId,
      mediaType: params.mediaType,
      prompt: params.prompt,
      sourceImageUrl: params.sourceImageUrl,
      aspectRatio,
      modelVersion,
      count,
      negativePrompt: params.negativePrompt,
      seed: params.seed,
      stylePreset,
      duration: params.mediaType === 'video' ? (params.duration ?? '5') : undefined,
      resolution: params.resolution ?? '1080p',
      cameraMotion: params.cameraMotion ?? 'static',
      progress: 12,
      etaSeconds: params.mediaType === 'video' ? 6 : 3,
      status: 'submitted',
      source: 'mock',
      createdAt: new Date().toISOString(),
    };
    mockMediaTasks.set(taskId, { ...task, pollCount: 0 });
    return task;
  }

  const authHeader = buildKlingAuthHeader(creds);
  const endpoint =
    params.mediaType === 'image'
      ? 'https://api.klingai.com/v1/images/generations'
      : params.sourceImageUrl
        ? 'https://api.klingai.com/v1/videos/image2video'
        : 'https://api.klingai.com/v1/videos/text2video';

  const normalizedImage = normalizeKlingImageInput(params.sourceImageUrl);
  const payloadBody: Record<string, unknown> = {
    model_name: toKlingApiModelName(
      modelVersion,
      params.mediaType,
      Boolean(normalizedImage)
    ),
    prompt: styledPrompt,
    aspect_ratio: aspectRatio,
    ...(params.negativePrompt && !(params.mediaType === 'image' && normalizedImage)
      ? { negative_prompt: params.negativePrompt }
      : {}),
    ...(typeof params.seed === 'number' ? { seed: params.seed } : {}),
    ...(normalizedImage ? { image: normalizedImage } : {}),
    ...(params.mediaType === 'image' ? { n: count } : { duration: params.duration ?? '5' }),
    ...(params.mediaType === 'video' &&
    params.cameraMotion &&
    params.cameraMotion !== 'static'
      ? { camera_control: { type: params.cameraMotion } }
      : {}),
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payloadBody),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Kling API error (${res.status}): ${errText}`);
  }

  const payload = (await res.json()) as {
    data?: { task_id?: string; task_status?: MediaTaskStatus };
  };

  return {
    taskId: payload.data?.task_id ?? crypto.randomUUID(),
    mediaType: params.mediaType,
    prompt: params.prompt,
    sourceImageUrl: params.sourceImageUrl,
    aspectRatio,
    modelVersion,
    count,
    negativePrompt: params.negativePrompt,
    seed: params.seed,
    stylePreset,
    duration: params.mediaType === 'video' ? (params.duration ?? '5') : undefined,
    resolution: params.resolution ?? '1080p',
    cameraMotion: params.cameraMotion ?? 'static',
    progress: 10,
    etaSeconds: params.mediaType === 'video' ? 45 : 15,
    status: payload.data?.task_status ?? 'submitted',
    source: 'live',
    createdAt: new Date().toISOString(),
  };
}

export function resolveKlingStatusEndpoint(params: {
  taskId: string;
  mediaType: MediaType;
  mode?: StudioJobMode;
  hasSourceImage?: boolean;
}): string {
  if (params.mediaType === 'image') {
    return `https://api.klingai.com/v1/images/generations/${params.taskId}`;
  }
  const isImageToVideo =
    Boolean(params.hasSourceImage) ||
    (params.mode === 'i2v' && params.hasSourceImage !== false);
  return isImageToVideo
    ? `https://api.klingai.com/v1/videos/image2video/${params.taskId}`
    : `https://api.klingai.com/v1/videos/text2video/${params.taskId}`;
}

export async function pollKlingTaskStatus(params: {
  taskId: string;
  mediaType: MediaType;
  mode?: StudioJobMode;
  hasSourceImage?: boolean;
  userId?: string | null;
  demoPreviewMode?: boolean;
  prompt?: string;
  aspectRatio?: string;
  stylePreset?: KlingStylePreset;
  resolution?: MediaResolution;
}): Promise<MediaGenerationTask> {
  const mock = mockMediaTasks.get(params.taskId);
  if (mock) {
    if (mock.status === 'cancelled') {
      return { ...mock };
    }
    mock.pollCount += 1;
    if (mock.pollCount === 1) {
      mock.status = 'processing';
      mock.progress = 58;
      mock.etaSeconds = mock.mediaType === 'video' ? 3 : 1;
    } else {
      mock.status = 'succeed';
      mock.progress = 100;
      mock.etaSeconds = 0;
      const count = Math.min(4, Math.max(1, mock.count ?? 1));
      const urls = Array.from({ length: count }, (_, idx) =>
        buildMockSvgDataUrl(mock.prompt, mock.mediaType, {
          variant: idx,
          stylePreset: mock.stylePreset,
          aspectRatio: mock.aspectRatio,
          resolution: mock.resolution,
        })
      );
      mock.mediaUrl = urls[0];
      mock.mediaUrls = urls;
    }
    return {
      taskId: mock.taskId,
      mediaType: mock.mediaType,
      prompt: mock.prompt,
      sourceImageUrl: mock.sourceImageUrl,
      aspectRatio: mock.aspectRatio,
      modelVersion: mock.modelVersion,
      count: mock.count,
      negativePrompt: mock.negativePrompt,
      seed: mock.seed,
      stylePreset: mock.stylePreset,
      duration: mock.duration,
      resolution: mock.resolution,
      cameraMotion: mock.cameraMotion,
      progress: mock.progress,
      etaSeconds: mock.etaSeconds,
      status: mock.status,
      mediaUrl: mock.mediaUrl,
      mediaUrls: mock.mediaUrls,
      source: 'mock',
      createdAt: mock.createdAt,
    };
  }

  const creds = await resolveKlingCredentials(params.userId);
  if (!creds) {
    if (params.demoPreviewMode === false) {
      throw new MissingKlingKeyError();
    }
    return {
      taskId: params.taskId,
      mediaType: params.mediaType,
      prompt: params.prompt ?? 'Demo Preview Asset',
      aspectRatio: params.aspectRatio ?? '16:9',
      status: 'succeed',
      progress: 100,
      etaSeconds: 0,
      mediaUrl: buildMockSvgDataUrl(
        params.prompt ?? 'Demo Preview Asset',
        params.mediaType,
        {
          stylePreset: params.stylePreset,
          aspectRatio: params.aspectRatio,
          resolution: params.resolution,
        }
      ),
      source: 'mock',
      createdAt: new Date().toISOString(),
    };
  }

  const authHeader = buildKlingAuthHeader(creds);
  const path = resolveKlingStatusEndpoint({
    taskId: params.taskId,
    mediaType: params.mediaType,
    mode: params.mode,
    hasSourceImage: params.hasSourceImage,
  });

  const res = await fetch(path, {
    headers: { Authorization: authHeader },
  });

  if (!res.ok) {
    throw new Error(`Kling status check failed (${res.status})`);
  }

  const payload = (await res.json()) as {
    data?: {
      task_status?: MediaTaskStatus;
      task_status_msg?: string;
      task_result?: {
        images?: Array<{ url?: string }>;
        videos?: Array<{ url?: string }>;
      };
    };
  };

  const imageUrls =
    payload.data?.task_result?.images
      ?.map((img) => img.url)
      .filter((u): u is string => Boolean(u)) ?? [];
  const videoUrls =
    payload.data?.task_result?.videos
      ?.map((vid) => vid.url)
      .filter((u): u is string => Boolean(u)) ?? [];
  const mediaUrls = imageUrls.length > 0 ? imageUrls : videoUrls;
  const mediaUrl = mediaUrls[0];

  return {
    taskId: params.taskId,
    mediaType: params.mediaType,
    prompt: '',
    aspectRatio: '16:9',
    status: payload.data?.task_status ?? 'processing',
    mediaUrl,
    ...(mediaUrls.length > 0 ? { mediaUrls } : {}),
    source: 'live',
    createdAt: new Date().toISOString(),
    error: payload.data?.task_status_msg,
  };
}

export async function cancelKlingTask(params: {
  taskId: string;
  mediaType: MediaType;
  mode?: StudioJobMode;
  hasSourceImage?: boolean;
  userId?: string | null;
}): Promise<{ cancelled: boolean; remoteCancelled: boolean }> {
  cancelMockMediaTask(params.taskId);
  const creds = await resolveKlingCredentials(params.userId);
  if (!creds) {
    return { cancelled: true, remoteCancelled: false };
  }

  try {
    const authHeader = buildKlingAuthHeader(creds);
    const statusPath = resolveKlingStatusEndpoint({
      taskId: params.taskId,
      mediaType: params.mediaType,
      mode: params.mode,
      hasSourceImage: params.hasSourceImage,
    });
    const res = await fetch(`${statusPath}/cancel`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(4000),
    });
    return { cancelled: true, remoteCancelled: res.ok };
  } catch {
    return { cancelled: true, remoteCancelled: false };
  }
}

export function verifyKlingWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | null;
  secretKey?: string | null;
}): boolean {
  const secret =
    params.secretKey?.trim() ||
    process.env.KLING_WEBHOOK_SECRET?.trim() ||
    process.env.KLING_SECRET_KEY?.trim();
  if (!secret || !params.signatureHeader) {
    return false;
  }
  const normalizedSig = params.signatureHeader
    .trim()
    .replace(/^sha256=/i, '')
    .toLowerCase();
  if (!normalizedSig) return false;
  const expected = createHmac('sha256', secret)
    .update(params.rawBody, 'utf8')
    .digest('hex');
  try {
    const a = Buffer.from(normalizedSig, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
