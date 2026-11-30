// Shared Admin API URL configuration for local development and production.
// Set this value to the deployed Admin API origin before production deployment.
// Example: 'https://your-admin-api.onrender.com'
window.MCOFFEE_ADMIN_API_BASE_URL =
  'https://YOUR-RENDER-SERVICE.onrender.com';
window.getMcoffeeAdminApiBaseUrl = function getMcoffeeAdminApiBaseUrl() {
  const configuredBase = String(window.MCOFFEE_ADMIN_API_BASE_URL || '').trim();

  if (configuredBase) {
    return configuredBase.replace(/\/$/, '');
  }

  const hostname = window.location?.hostname;
  if (hostname && ['localhost', '127.0.0.1'].includes(hostname)) {
    return 'http://127.0.0.1:8787';
  }

  throw new Error(
    'Admin API URL is not configured. Set window.MCOFFEE_ADMIN_API_BASE_URL in admin-js/admin-api-config.js.'
  );
};
