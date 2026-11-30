# Looma Slice 3B Design Document

**Date:** 2026-11-30  
**Target Directory:** `/Users/saksham/Switchyard/looma/`  
**Scope:** Slice 3B — Living Artifact Canvas, Kling Media Studio, BYOK Settings & Onboarding

## 1. Intent & Goals
Slice 3B completes the full Looma v1 product suite:
1. **Living Artifact Canvas (`src/components/canvas/*`, `src/lib/security/sanitize.ts`, `src/app/api/export/google-docs/route.ts`):**
   - Automatically extracts code blocks, HTML/React widgets, Markdown documents, and Mermaid diagrams from assistant replies (or `/canvas` triggers), opening `LivingCanvas` automatically with versioned snapshots.
   - `CanvasPreview`: sandboxed iframe (`sandbox="allow-scripts"`, CSP-safe srcDoc) for HTML/JS/React widgets, Mermaid diagram renderer (`mermaid`), safe Markdown renderer, syntax-highlighted code viewer, and image/video preview for Studio media.
   - `CanvasEditor`: highlight/select text or supply an inline instruction to refine the active artifact via `/api/chat`, creating a new immutable snapshot (`v2`, `v3`, ...) in `artifact_versions`.
   - `VersionSlider`: browse, diff, and restore any prior artifact snapshot.
   - `ExportMenu`: Copy, Download (`.md`, `.html`, `.ts`/`.py`/etc., `.mmd`), and 1-click Google Docs export via `POST /api/export/google-docs`.
2. **Kling AI Media Studio (`src/lib/ai/kling.ts`, `src/app/api/media/route.ts`, `src/app/(workspace)/studio/page.tsx`, `src/components/studio/*`):**
   - Accessible via TopBar Mode Toggle (`Studio`), LeftRail `Media Studio`, or `/image` slash command.
   - `MediaGeneratorForm` + `MediaGallery`: text-to-image and image-to-video generation with Kling HS256 JWT auth (`KLING_ACCESS_KEY` + `KLING_SECRET_KEY`) and deterministic local mock generation + async status polling fallback when keys are unset.
   - Supports "Send to Canvas" to push generated images/videos into `LivingCanvas` as media artifacts.
3. **Encrypted BYOK Settings & First-Visit Onboarding (`src/app/api/keys/route.ts`, `src/app/(workspace)/settings/page.tsx`, `src/components/shell/OnboardingModal.tsx`):**
   - `GET/POST/DELETE /api/keys`: encrypts keys with AES-256-GCM (`BYOK_ENCRYPTION_SECRET`, falling back to a local dev secret only when `SUPABASE_MOCK_MODE=true` and `BYOK_ENCRYPTION_SECRET` is unset), stores masked `key_hint`, validates format, and supports deletion.
   - `OnboardingModal`: automatically displays on first visit (persisted `hasCompletedOnboarding` in `useWorkspaceStore`), and remains re-openable via the 3-Step Tour button.
