import Image from 'next/image';
import { Sparkles } from 'lucide-react';
import { MediaGallery } from '@/components/studio/MediaGallery';
import { MediaGeneratorForm } from '@/components/studio/MediaGeneratorForm';
import { Badge } from '@/components/ui/badge';
import { LocalErrorBoundary } from '@/components/ui/error-boundary';

export default function StudioPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 p-4 sm:p-6">
      <div className="flex items-center justify-between rounded-2xl border border-border bg-card p-5">
        <div className="flex items-center gap-3">
          <Image
            src="/icons/kling.svg"
            alt="Kling AI"
            width={34}
            height={34}
            className="rounded-lg"
          />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold">Kling AI Media Studio</h1>
              <Badge variant="secondary" className="gap-1 text-xs">
                <Sparkles className="size-3 text-primary" />
                Text-to-Image & Video
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground sm:text-sm">
              Generate visual media asynchronously, inspect gallery history,
              and send assets directly to Living Canvas.
            </p>
          </div>
        </div>
      </div>

      <LocalErrorBoundary title="Studio Form Fallback">
        <MediaGeneratorForm />
      </LocalErrorBoundary>
      <LocalErrorBoundary title="Media Gallery Fallback">
        <MediaGallery />
      </LocalErrorBoundary>
    </div>
  );
}
