import { Suspense } from 'react';
import { ThreadStage } from '@/components/chat/ThreadStage';

async function ThreadStageLoader({
  params,
}: {
  params: Promise<{ threadId: string }>;
}) {
  const { threadId } = await params;
  return <ThreadStage threadId={threadId} />;
}

export default function ThreadPage({
  params,
}: {
  params: Promise<{ threadId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex h-full min-h-0 flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
          Loading thread...
        </div>
      }
    >
      <ThreadStageLoader params={params} />
    </Suspense>
  );
}
