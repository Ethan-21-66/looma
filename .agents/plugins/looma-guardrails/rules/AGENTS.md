# Looma Engineering & UI Guardrails

- Maintain Obsidian Studio (`#0A0B0D` dark) and Warm Studio Paper (`#F6F5F0` light) visual identity with Signal Vermilion (`#FF5630` / `#E04422`) accents, 1px hairlines, and opaque `--bg-surface` popovers.
- Enforce the single `z-index` scale (`base: 0`, `sticky: 20`, `drawer: 30`, `popover: 40`, `modal: 50`, `tour: 60`, `toast: 70`).
- Zero plaintext secrets or service-role keys in client code; RLS on every Supabase table via `public.requesting_user_id()`; AES-256-GCM BYOK encryption with cache invalidation.
- Parallel `Promise.all` pre-stream setup, coalesced ~30fps streaming updates, explicit Supabase column projections, and active-only model catalog + `normalizeModelId()`.
