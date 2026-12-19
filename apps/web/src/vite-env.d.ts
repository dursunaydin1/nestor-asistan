/// <reference types="vite/client" />

// Public by design (RLS protects data); set in .env locally and in Cloudflare Pages settings
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  // Web Push (VAPID) public key; the private half lives only in the deliver-push function
  readonly VITE_VAPID_PUBLIC_KEY?: string;
}
