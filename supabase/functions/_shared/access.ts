// Who may call the AI functions: pages on the allowed origins, for a signed-in person.
const localOrigins = ['http://127.0.0.1:3000', 'http://localhost:3000', 'http://127.0.0.1:4321', 'http://localhost:4321'];

// The published page is always allowed. ALLOWED_ORIGINS can add other addresses, separated by commas, without a path:
// https://example.github.io
const allowedOrigins = new Set([
  ...localOrigins,
  'https://amayouriol.github.io',
  ...(Deno.env.get('ALLOWED_ORIGINS') || '').split(',').map(origin => origin.trim().replace(/\/+$/, '')).filter(Boolean),
]);

export function corsHeaders(origin: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin && allowedOrigins.has(origin) ? origin : localOrigins[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
    'Vary': 'Origin',
  };
}

// The publishable key is public, and the platform check accepts it without a user.
// Asking Auth who the token belongs to keeps strangers from spending the Gemini quota.
export async function isSignedIn(request: Request): Promise<boolean> {
  const url = Deno.env.get('SUPABASE_URL');
  const authorization = request.headers.get('authorization') || '';
  const apikey = request.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
  if (!url || !/^Bearer \S+$/i.test(authorization)) return false;
  try {
    const response = await fetch(url + '/auth/v1/user', { headers: { authorization, apikey }, signal: AbortSignal.timeout(5000) });
    return response.ok && Boolean((await response.json())?.id);
  } catch {
    return false;
  }
}
