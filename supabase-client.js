// Which Supabase project the app talks to.
// On this computer (127.0.0.1 or localhost) it always uses the local stack.
// Anywhere else it uses the hosted project below. Until both values are filled in,
// the published page only shows a notice and cannot sign anyone in.
// The publishable key is safe to expose in a browser; never put a secret or
// service-role key in this file.
(() => {
  const local = { url:'http://127.0.0.1:54321', publishableKey:'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH' };
  const hosted = { url:'https://cqlotsqcraocvyhqkmuf.supabase.co', publishableKey:'sb_publishable_5k4Hrc40FZUCRuAUv2JSNA_2ze79U8X' };

  window.buddiIsLocal = ['127.0.0.1', 'localhost'].includes(window.location.hostname);
  const project = window.buddiIsLocal ? local : hosted;
  if (!project.url || !project.publishableKey) return;

  if (!window.supabase?.createClient) {
    throw new Error('Supabase JS did not load. Refresh the page.');
  }

  window.buddiSupabase = window.supabase.createClient(project.url, project.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
})();
