'use client';

import { CanvasSection } from './sections/CanvasSection';
import { CompareSection } from './sections/CompareSection';
import { ControlSection } from './sections/ControlSection';
import { RouteSection } from './sections/RouteSection';
import { StudioSection } from './sections/StudioSection';

export function ShowcaseNarrative() {
  return (
    <div className="relative z-10 mx-auto w-full max-w-[1160px] px-4 sm:px-6 lg:px-8">
      <RouteSection />
      <CompareSection />
      <CanvasSection />
      <StudioSection />
      <ControlSection />
    </div>
  );
}
