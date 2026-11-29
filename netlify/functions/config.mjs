// GET /api/config — hands the browser the public Supabase settings (URL + anon/publishable key only).
import { env } from '../lib/common.mjs';
export default async () =>
  new Response(JSON.stringify({
    supabaseUrl: env("SUPABASE_URL") || '',
    supabaseAnonKey: env("SUPABASE_ANON_KEY") || '',
  }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export const config = { path: '/api/config' };
