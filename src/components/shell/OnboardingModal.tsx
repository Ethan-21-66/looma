'use client';

import { useState } from 'react';
import { Columns2, KeyRound, Layers, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const STEPS = [
  {
    title: 'Multi-Model Orchestration',
    description:
      'Switch seamlessly between Gemini 4 Hydrogen, Gemini 4 Neon, Gemini 3.8 Flash, Claude Sonnet 5.5, GPT-6.2 Sol, and DeepSeek R1 mid-thread with automatic fallback and context handoff.',
    icon: Sparkles,
  },
  {
    title: 'Split Compare & Synthesis',
    description:
      'Run 2–3 models side by side on the same prompt, attach multimodal files, ground with Tavily, and synthesize the strongest answer.',
    icon: Columns2,
  },
  {
    title: 'Living Canvas, Studio & BYOK',
    description:
      'Render versioned code, diagrams, and HTML widgets in Living Canvas, generate media in Kling Studio, and encrypt BYOK keys in Settings.',
    icon: Layers,
  },
];

export function OnboardingModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [step, setStep] = useState(0);
  const markOnboardingCompleted = useWorkspaceStore(
    (s) => s.markOnboardingCompleted
  );
  const current = STEPS[step];
  const Icon = current.icon;

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      markOnboardingCompleted();
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mb-2 flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-5" />
          </div>
          <DialogTitle>{current.title}</DialogTitle>
          <DialogDescription>{current.description}</DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-1.5 pt-2">
          {STEPS.map((item, idx) => (
            <span
              key={item.title}
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                idx <= step ? 'bg-primary' : 'bg-muted'
              }`}
            />
          ))}
        </div>

        <DialogFooter className="mt-2 flex items-center justify-between sm:justify-between">
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <KeyRound className="size-3.5" />
            <span>Step {step + 1} of 3</span>
          </div>
          <div className="flex items-center gap-2">
            {step > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setStep((s) => s - 1)}
              >
                Back
              </Button>
            )}
            {step < STEPS.length - 1 ? (
              <Button size="sm" onClick={() => setStep((s) => s + 1)}>
                Next
              </Button>
            ) : (
              <Button size="sm" onClick={() => handleClose(false)}>
                Start Building
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
