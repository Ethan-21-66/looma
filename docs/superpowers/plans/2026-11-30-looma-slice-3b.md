# Looma Slice 3B Implementation Plan

**Goal:** Build Living Artifact Canvas (`CanvasPreview`, `CanvasEditor`, `VersionSlider`, `ExportMenu`, `/api/export/google-docs`), Kling AI Media Studio (`kling.ts`, `/api/media`, `MediaGeneratorForm`, `MediaGallery`, `/studio`), and Encrypted BYOK Settings + Onboarding (`/api/keys`, `/settings`, `OnboardingModal`).

**Tech Stack:** Next.js 16, React 19, TypeScript (`strict: true`), `mermaid`, Node `crypto` AES-256-GCM & HS256 JWT, Zustand v5, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-30-looma-slice-3b-design.md`

---

### Task 1: Sanitizer, Artifact Extraction, Store Versioning & Google Docs Export
- Install `mermaid`.
- Create `src/lib/security/sanitize.ts` (HTML/Markdown sanitization & sandboxed iframe wrapper) + tests.
- Create `src/lib/ai/artifacts.ts` (extract code/html/mermaid/markdown artifacts from streamed assistant text) + tests.
- Extend `src/stores/useWorkspaceStore.ts` with `artifactsById`, `artifactVersionsById`, `activeArtifactId`, `hasCompletedOnboarding`, `studioItems`, `openOrCreateArtifact`, `appendArtifactVersion`, `restoreArtifactVersion`, and `markOnboardingCompleted`.
- Create `src/app/api/export/google-docs/route.ts`.

### Task 2: Living Canvas Components (`CanvasPreview`, `CanvasEditor`, `VersionSlider`, `ExportMenu`, `LivingCanvas`)
- Implement `CanvasPreview.tsx` (sandboxed iframe, Mermaid SVG render, Markdown & code view, image/video media view).
- Implement `CanvasEditor.tsx` (inline text selection / prompt refinement creating new version snapshot).
- Implement `VersionSlider.tsx` (snapshot slider + diff summary + restore).
- Implement `ExportMenu.tsx` (Copy, Download, Google Docs export).
- Wire `LivingCanvas.tsx` + auto-open in `useWorkspaceStore.ts` when assistant messages stream code/HTML/Mermaid/Markdown blocks.
- Write Vitest tests for `CanvasPreview` / `VersionSlider` / `sanitize.ts`.

### Task 3: Kling AI Media Studio (`kling.ts`, `/api/media`, `MediaGeneratorForm`, `MediaGallery`, `/studio`)
- Implement `src/lib/ai/kling.ts` (HS256 JWT signer, text-to-image + image-to-video + status polling, clean local mock generator & simulated async progression when `KLING_ACCESS_KEY` is unset) + Vitest tests.
- Implement `src/app/api/media/route.ts` (`POST` create task, `GET` poll status).
- Implement `MediaGeneratorForm.tsx`, `MediaGallery.tsx` (with "Send to Canvas"), and `src/app/(workspace)/studio/page.tsx`.
- Wire `/image` slash command in `UnifiedComposer.tsx` to navigate to `/studio` (or prefill).

### Task 4: Encrypted BYOK Settings (`/api/keys`, `/settings`) & First-Visit `OnboardingModal`
- Extend `src/lib/db/queries.ts` with `listUserApiKeySummaries`, `upsertUserApiKey`, `deleteUserApiKey`, `saveArtifactToDb`, `saveMediaToDb`.
- Implement `src/app/api/keys/route.ts` (`GET`, `POST`, `DELETE`) with AES-256-GCM encryption + Vitest tests.
- Update `src/app/(workspace)/settings/page.tsx` with interactive add/validate/delete BYOK key controls.
- Update `src/components/shell/OnboardingModal.tsx` and auto-trigger on first visit in `(workspace)/page.tsx`.

### Task 5: Final Full-App Verification Gate
- Run `npx tsc --noEmit`, `npx vitest run`, `npm run lint`, and `npm run build`.
- Test `/api/keys`, `/api/media`, and `/api/export/google-docs` live and invoke the browser subagent for end-to-end verification.
