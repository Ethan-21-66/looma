# Looma Slice 3A Design Document

**Date:** 2026-11-30  
**Target Directory:** `/Users/saksham/Switchyard/looma/`  
**Scope:** Slice 3A — Side-by-Side Model Arena, Multimodal Uploads & Tavily Web Search

## 1. Intent & Goals
Slice 3A adds Looma's core differentiators on top of the Slice 1 shell and Slice 2 streaming router:
1. **Side-by-Side Model Arena (`/api/compare`, `src/components/compare/*`):**
   - In `compare` mode, `TopBar` lets users pick 2–3 models concurrently.
   - `POST /api/compare` dispatches the prompt across all selected models in parallel (`Promise.allSettled`), streams each model's tokens independently over a multiplexed SSE stream keyed by `modelId` under a shared `compareGroupId`, and persists responses (`compare_group_id`).
   - `SplitArenaView` renders live side-by-side streaming columns, and `SynthesisCard` triggers a "Synthesize Best Answer" merge (`is_synthesized: true`) that reconciles agreements and contradictions across columns.
2. **Multimodal File Uploads & RAG (`/api/upload`, `src/lib/ai/rag.ts`, `UnifiedComposer.tsx`):**
   - Accepts images (`PNG`, `JPEG`, `WEBP`) and documents (`PDF`, `CSV`, `TXT`, `MD`) up to 25 MB via drag-and-drop or file picker.
   - Stores files in Supabase Storage (`workspace-uploads/{userId}/{threadId}/...`, or in-memory mock storage when `SUPABASE_MOCK_MODE=true`).
   - Passes image attachments as base64/data-URL parts directly to vision-capable models (`supportsVision: true`), and parses/chunks/embeds documents (`unpdf` for PDFs, UTF-8 decoding for CSV/TXT/MD) into `document_chunks` (`vector(768)`), querying `match_document_chunks` (or local cosine similarity fallback) on chat/compare turns.
3. **Live Web Grounding (`src/lib/ai/tavily.ts`, `src/app/api/search/route.ts`, `CitationPills.tsx`, `SlashCommandMenu.tsx`):**
   - Adds a Web Search toggle pill and `/search` command in `UnifiedComposer` + `SlashCommandMenu`.
   - Calls Tavily (`@tavily/core`) or falls back to clean structured mock citations when `TAVILY_API_KEY` is unset/placeholder, injects grounded context into the prompt, and renders clickable `CitationPills` beneath assistant replies.

## 2. Key Architectural Decisions
- **Multiplexed Parallel SSE for Compare:** Rather than opening 3 separate HTTP streams from the browser (which complicates abort/retry), `POST /api/compare` creates a single `ReadableStream` that launches 2–3 concurrent `streamWithFallback()` promises via `Promise.allSettled`, enqueuing `{ type: 'column-meta' | 'column-delta' | 'column-usage' | 'column-error' | 'column-done' | 'done', modelId, compareGroupId }` events as tokens arrive.
- **Deterministic Offline RAG & Citations:** When live Gemini embeddings or `TAVILY_API_KEY` are absent in local dev, `rag.ts` generates normalized 768-dim deterministic embeddings for local cosine similarity over `document_chunks`, and `tavily.ts` returns deterministic mock citations with `source: 'mock'` so every feature is testable end-to-end without blocking.
