import { MediaGallery } from '@/components/studio/MediaGallery';
import { MediaGeneratorForm } from '@/components/studio/MediaGeneratorForm';
import { StudioHeader } from '@/components/studio/StudioHeader';
import { LocalErrorBoundary } from '@/components/ui/error-boundary';

export default function StudioPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 p-4 sm:p-6">
      <StudioHeader />

      <LocalErrorBoundary title="Studio Form Fallback">
        <MediaGeneratorForm />
      </LocalErrorBoundary>
      <LocalErrorBoundary title="Media Gallery Fallback">
        <MediaGallery />
      </LocalErrorBoundary>
    </div>
  );
}
