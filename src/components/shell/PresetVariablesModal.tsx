'use client';

import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { PromptPresetItem } from '@/types/ai';

export function extractTemplateVariables(template: string): string[] {
  const seen = new Set<string>();
  const matches = template.matchAll(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g);
  for (const m of matches) {
    if (m[1]) seen.add(m[1]);
  }
  return Array.from(seen);
}

export function applyTemplateVariables(
  template: string,
  values: Record<string, string>
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g, (_, key: string) => {
    const val = values[key]?.trim();
    return val || `{{${key}}}`;
  });
}

function PresetVariablesFormInner({
  preset,
  vars,
  onApply,
  onClose,
}: {
  preset: PromptPresetItem;
  vars: string[];
  onApply: (resolvedPrompt: string) => void;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});

  return (
    <>
      <div className="space-y-2.5 py-2">
        {vars.map((v) => (
          <div key={v} className="space-y-1">
            <label
              htmlFor={`var-${v}`}
              className="block font-mono text-[11px] font-medium text-[var(--text-secondary)]"
            >
              {`{{${v}}}`}
            </label>
            <Input
              id={`var-${v}`}
              value={values[v] ?? ''}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, [v]: e.target.value }))
              }
              placeholder={`Enter value for ${v}...`}
              className="h-8 text-xs"
            />
          </div>
        ))}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={() => onApply(applyTemplateVariables(preset.prompt, values))}
          className="gap-1.5"
        >
          <Sparkles className="size-3.5" />
          Insert into Composer
        </Button>
      </DialogFooter>
    </>
  );
}

export function PresetVariablesModal({
  preset,
  onApply,
  onClose,
}: {
  preset: PromptPresetItem | null;
  onApply: (resolvedPrompt: string, preset: PromptPresetItem) => void;
  onClose: () => void;
}) {
  const vars = preset ? extractTemplateVariables(preset.prompt) : [];

  return (
    <Dialog
      open={Boolean(preset && vars.length > 0)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">
            Fill Template Variables · {preset?.title}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Customize placeholders before inserting into your prompt composer.
          </DialogDescription>
        </DialogHeader>
        {preset && (
          <PresetVariablesFormInner
            key={preset.id}
            preset={preset}
            vars={vars}
            onApply={(resolved) => {
              onApply(resolved, preset);
              onClose();
            }}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
