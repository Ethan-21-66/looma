# Looma Slice 3A Implementation Plan

**Goal:** Implement Side-by-Side Model Arena (`/api/compare`, `SplitArenaView`, `SynthesisCard`), Multimodal File Uploads & RAG (`/api/upload`, `unpdf` + 768-dim embeddings + `match_document_chunks`), and Live Tavily Web Grounding (`src/lib/ai/tavily.ts`, `/api/search`, `CitationPills`, `SlashCommandMenu`).

**Tech Stack:** Next.js 16, React 19, TypeScript (`strict: true`), Vercel AI SDK v7, `@tavily/core`, `unpdf`, Supabase Storage + `pgvector`, Zustand v5, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-30-looma-slice-3a-design.md`

---

### Task 1: Install Packages, Extend Types, DB Queries & Router for Multimodal/Compare
- Install `@tavily/core` and `unpdf`.
- Update `src/types/ai.ts` (`CompareSSEEvent`, `UploadedAttachment` with optional `previewDataUrl`/`storagePath`, `AttachmentRef`).
- Update `src/lib/ai/router.ts` to accept multimodal `attachments` (injecting `{ type: 'image', image }` parts for `supportsVision: true` models) and RAG/search context.
- Extend `src/lib/db/queries.ts` with `uploadFileToWorkspaceStorage`, `saveDocumentChunks`, `queryMatchingDocumentChunks`, `saveCompareMessage`, and `saveSynthesizedMessage`.

### Task 2: Tavily Web Search (`src/lib/ai/tavily.ts`, `/api/search`) & RAG Chunking (`src/lib/ai/rag.ts`, `/api/upload`)
- Write Vitest tests for `tavily.ts` (mock fallback + citation formatting) and `rag.ts` / `/api/upload` (25 MB size validation, MIME type validation, chunking, vector similarity matching).
- Implement `src/lib/ai/tavily.ts`, `src/app/api/search/route.ts`, `src/lib/ai/rag.ts`, and `src/app/api/upload/route.ts`.

### Task 3: Parallel Split Compare Endpoint (`/api/compare`) & `/api/chat` Grounding Integration
- Write Vitest tests for `/api/compare` (`Promise.allSettled` parallel dispatch, partial column failure isolation, shared `compareGroupId`, synthesis mode).
- Implement `src/app/api/compare/route.ts` and enhance `src/app/api/chat/route.ts` with Tavily web grounding, RAG `match_document_chunks`, and multimodal image attachments.

### Task 4: Frontend Components (`SplitArenaView`, `SynthesisCard`, `CitationPills`, `SlashCommandMenu`) & Store Wiring
- Write Vitest tests for `CitationPills` and `SplitArenaView` / `SynthesisCard`.
- Implement `src/components/chat/SlashCommandMenu.tsx`, `src/components/chat/CitationPills.tsx`, `src/components/compare/SplitArenaView.tsx`, `src/components/compare/SynthesisCard.tsx`.
- Update `useWorkspaceStore.ts`, `TopBar.tsx` (multi-model 2–3 checkbox picker in `compare` mode), `UnifiedComposer.tsx` (live `/api/upload`, `/search` command), `MessageCard.tsx` (`CitationPills`), `MessageStream.tsx` / `ThreadStage.tsx` / `(workspace)/page.tsx`.

### Task 5: Slice 3A Verification Gate
- Run `npx tsc --noEmit`, `npx vitest run`, `npm run lint`, and `npm run build`.
- Test `/api/compare`, `/api/upload`, `/api/search`, and `/api/chat` live and invoke the browser subagent to verify Split Compare, file attachment chips, and Web Search toggle.
