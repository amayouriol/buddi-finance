// Sign in with Google, for the published app only. On this computer the emailed code stays.
// Loads after app.js.
(() => {
  if (window.buddiIsLocal || !window.buddiSupabase) return;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'primary-button auth-submit';
  button.id = 'google-sign-in';
  button.innerHTML = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.2 5.5-4.800 7.200l7.700 6C44.400 38 47 31.900 47 24.600z"/><path fill="#FBBC05" d="M10.500 28.600c-.5-1.500-.8-3-.8-4.600s.3-3.100.8-4.600l-8-6.200C.900 16.500 0 20.100 0 24s.900 7.500 2.600 10.800l7.900-6.200z"/><path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.700-6c-2.200 1.500-4.900 2.300-8.200 2.300-6.300 0-11.600-4.200-13.500-9.900l-8 6.200C6.500 42.600 14.600 48 24 48z"/></svg><b>Continue with Google</b>';
  document.getElementById('auth-submit').before(button);

  const showGoogle = () => {
    document.getElementById('auth-title').textContent = 'Sign in to your space';
    document.getElementById('auth-description').textContent = 'Use the Google account you were invited with.';
    document.getElementById('auth-email').required = false;
    document.getElementById('auth-email-field').classList.add('hidden');
    document.getElementById('auth-submit').classList.add('hidden');
    button.disabled = false;
  };
  const showEmailStep = setAuthStep;
  setAuthStep = () => { showEmailStep('email'); showGoogle(); };
  showGoogle();
  // Coming back with the browser's Back button shows the page as it was left.
  window.addEventListener('pageshow', () => { button.disabled = false; });

  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const result = await window.buddiSupabase.auth.signInWithOAuth({
        provider:'google',
        options:{ redirectTo:new URL('../', window.location.href).href, queryParams:{ prompt:'select_account' } }
      });
      if (result.error) throw result.error;
    } catch (error) {
      button.disabled = false;
      showAuthError(error.message || 'Could not open Google. Try again.');
    }
  });

  // Google sends the person back here with the reason when they could not enter.
  const returned = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
  const reason = returned.get('error_description');
  if (reason) {
    window.history.replaceState(null, '', window.location.pathname);
    // The database refuses accounts nobody invited (supabase/hosted/invited_only.sql); Auth reports it with this text.
    showAuthError(returned.get('error') === 'access_denied' && !/sign ?ups?|database/i.test(reason) ? 'You did not finish signing in with Google.'
      : /sign ?ups?|saving new user/i.test(reason) ? 'This Google account has not been invited to Buddi. Ask your friend to invite this exact email.'
      : 'Could not sign in: ' + reason);
  }
})();
