(function configureNestEaseApi() {
  const params = new URLSearchParams(window.location.search);
  const metaUrl = document.querySelector('meta[name="nestease-api-url"]')?.content?.trim();
  const queryUrl = params.get('api')?.trim();
  let storedUrl = '';
  try {
    storedUrl = window.localStorage.getItem('NESTEASE_API_URL')?.trim() || '';
  } catch {
    storedUrl = '';
  }
  const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  const configuredUrl = window.NESTEASE_API_URL || queryUrl || metaUrl || storedUrl;
  const apiUrl = configuredUrl || (isLocal ? 'http://localhost:3000/api' : '');
  window.NESTEASE_API_URL = apiUrl.replace(/\/+$/, '');
})();
