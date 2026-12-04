import { createHmac } from 'node:crypto';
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
  | 'kling-v1.5'
  | 'kling-v1.6'
  | 'kling-v2-master';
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

export async function resolveKlingCredentials(userId?: string | null): Promise<{
  accessKey: string;
  secretKey: string;
} | null> {
  let accessKey: string | null = null;
  if (userId) {
    const byok = await getDecryptedUserApiKey(userId, 'kling');
    if (isUsableKey(byok)) {
      if (byok.includes(':')) {
        const [ak, sk] = byok.split(':', 2);
        if (isUsableKey(ak) && isUsableKey(sk)) {
          return { accessKey: ak, secretKey: sk };
        }
      }
      accessKey = byok;
    }
  }

  const envAccess = accessKey ?? process.env.KLING_ACCESS_KEY;
  const envSecret = process.env.KLING_SECRET_KEY;

  if (isUsableKey(envAccess) && isUsableKey(envSecret)) {
    return { accessKey: envAccess, secretKey: envSecret };
  }

  return null;
}

function toKlingApiModelName(version?: KlingModelVersion, mediaType?: MediaType): string {
  if (version === 'kling-v2-master') return 'kling-v2-master';
  if (version === 'kling-v1.6') return 'kling-v1-6';
  if (version === 'kling-v1.5') return 'kling-v1-5';
  return mediaType === 'video' ? 'kling-v1-6' : 'kling-v1-5';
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
    (params.mediaType === 'video' ? 'kling-v1.6' : 'kling-v1.5');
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

  const token = createKlingJwt(creds.accessKey, creds.secretKey);
  const endpoint =
    params.mediaType === 'image'
      ? 'https://api.klingai.com/v1/images/generations'
      : params.sourceImageUrl
        ? 'https://api.klingai.com/v1/videos/image2video'
        : 'https://api.klingai.com/v1/videos/text2video';

  const payloadBody: Record<string, unknown> = {
    model_name: toKlingApiModelName(modelVersion, params.mediaType),
    prompt: styledPrompt,
    aspect_ratio: aspectRatio,
    ...(params.negativePrompt ? { negative_prompt: params.negativePrompt } : {}),
    ...(typeof params.seed === 'number' ? { seed: params.seed } : {}),
    ...(params.sourceImageUrl ? { image: params.sourceImageUrl } : {}),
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
      Authorization: `Bearer ${token}`,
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

export async function pollKlingTaskStatus(params: {
  taskId: string;
  mediaType: MediaType;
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

  const token = createKlingJwt(creds.accessKey, creds.secretKey);
  const path =
    params.mediaType === 'image'
      ? `https://api.klingai.com/v1/images/generations/${params.taskId}`
      : `https://api.klingai.com/v1/videos/text2video/${params.taskId}`;

  const res = await fetch(path, {
    headers: { Authorization: `Bearer ${token}` },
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

  const mediaUrl =
    payload.data?.task_result?.images?.[0]?.url ??
    payload.data?.task_result?.videos?.[0]?.url;

  return {
    taskId: params.taskId,
    mediaType: params.mediaType,
    prompt: '',
    aspectRatio: '16:9',
    status: payload.data?.task_status ?? 'processing',
    mediaUrl,
    source: 'live',
    createdAt: new Date().toISOString(),
    error: payload.data?.task_status_msg,
  };
}
