import { createHmac } from 'node:crypto';
import { getDecryptedUserApiKey } from '@/lib/db/queries';
import { isUsableKey } from './router';

export type MediaType = 'image' | 'video';
export type MediaTaskStatus = 'submitted' | 'processing' | 'succeed' | 'failed';

export interface MediaGenerationTask {
  taskId: string;
  mediaType: MediaType;
  prompt: string;
  sourceImageUrl?: string;
  aspectRatio: string;
  status: MediaTaskStatus;
  mediaUrl?: string;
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

function buildMockSvgDataUrl(prompt: string, mediaType: MediaType): string {
  const safeTitle = prompt
    .replace(/[<>&"']/g, '')
    .slice(0, 44)
    .trim();
  const label = mediaType === 'video' ? 'KLING VIDEO FRAME PREVIEW' : 'KLING IMAGE PREVIEW';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1e1b4b"/>
        <stop offset="50%" stop-color="#4338ca"/>
        <stop offset="100%" stop-color="#ec4899"/>
      </linearGradient>
    </defs>
    <rect width="800" height="480" rx="20" fill="url(#g)"/>
    <circle cx="620" cy="120" r="90" fill="rgba(255,255,255,0.12)"/>
    <circle cx="180" cy="340" r="120" fill="rgba(255,255,255,0.08)"/>
    <text x="48" y="84" fill="#c7d2fe" font-family="ui-monospace, monospace" font-size="14" letter-spacing="2">${label}</text>
    <text x="48" y="250" fill="#ffffff" font-family="ui-sans-serif, system-ui, sans-serif" font-size="28" font-weight="700">${safeTitle || 'Generated Studio Asset'}</text>
    <text x="48" y="290" fill="#e0e7ff" font-family="ui-sans-serif, system-ui, sans-serif" font-size="15">Local mock output — configure KLING_ACCESS_KEY &amp; KLING_SECRET_KEY for live renders</text>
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

export async function startKlingGeneration(params: {
  prompt: string;
  mediaType: MediaType;
  aspectRatio?: string;
  sourceImageUrl?: string;
  userId?: string | null;
}): Promise<MediaGenerationTask> {
  const aspectRatio = params.aspectRatio ?? '16:9';
  const creds = await resolveKlingCredentials(params.userId);

  if (!creds) {
    const taskId = `mock-kling-${crypto.randomUUID().slice(0, 8)}`;
    const task: MediaGenerationTask = {
      taskId,
      mediaType: params.mediaType,
      prompt: params.prompt,
      sourceImageUrl: params.sourceImageUrl,
      aspectRatio,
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

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model_name: params.mediaType === 'image' ? 'kling-v1-5' : 'kling-v1-6',
      prompt: params.prompt,
      aspect_ratio: aspectRatio,
      ...(params.sourceImageUrl ? { image: params.sourceImageUrl } : {}),
    }),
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
    status: payload.data?.task_status ?? 'submitted',
    source: 'live',
    createdAt: new Date().toISOString(),
  };
}

export async function pollKlingTaskStatus(params: {
  taskId: string;
  mediaType: MediaType;
  userId?: string | null;
}): Promise<MediaGenerationTask> {
  const mock = mockMediaTasks.get(params.taskId);
  if (mock) {
    mock.pollCount += 1;
    if (mock.pollCount === 1) {
      mock.status = 'processing';
    } else {
      mock.status = 'succeed';
      mock.mediaUrl = buildMockSvgDataUrl(mock.prompt, mock.mediaType);
    }
    return {
      taskId: mock.taskId,
      mediaType: mock.mediaType,
      prompt: mock.prompt,
      sourceImageUrl: mock.sourceImageUrl,
      aspectRatio: mock.aspectRatio,
      status: mock.status,
      mediaUrl: mock.mediaUrl,
      source: 'mock',
      createdAt: mock.createdAt,
    };
  }

  const creds = await resolveKlingCredentials(params.userId);
  if (!creds) {
    return {
      taskId: params.taskId,
      mediaType: params.mediaType,
      prompt: 'Generated Studio Asset',
      aspectRatio: '16:9',
      status: 'succeed',
      mediaUrl: buildMockSvgDataUrl('Generated Studio Asset', params.mediaType),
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
