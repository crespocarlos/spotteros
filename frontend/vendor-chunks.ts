// The name of the Supabase vendor chunk: `vendorChunk` in vite.config.ts makes it, and scripts/check-budget.ts
// measures it to refuse a build made without the Supabase client. One owner, so a rename moves both.
export const SUPABASE_CHUNK = 'supabase'
