/**
 * Cloudflare Pages middleware: sends visitors of the project's production
 * *.pages.dev address to the custom domain, which sits behind Cloudflare
 * Access. Without this, the pages.dev address would be a way round the login.
 *
 * The custom domain is NOT in this repo. Set it as the Pages environment
 * variable CANONICAL_HOST (for example "dashboard.example.com"). If the
 * variable is missing, nothing is redirected.
 */

/** Returns the URL to redirect to, or null to serve the request normally. */
export function redirectTarget(requestUrl, canonicalHost) {
  const canonical = (canonicalHost || '').trim().toLowerCase();
  if (!canonical) return null;
  const url = new URL(requestUrl);
  const host = url.hostname.toLowerCase();
  // Only the production address, <project>.pages.dev. Preview builds
  // (<hash>.<project>.pages.dev) are covered by "Restrict previews".
  if (!host.endsWith('.pages.dev') || host.split('.').length !== 3) return null;
  if (host === canonical) return null;
  url.hostname = canonical;
  url.protocol = 'https:';
  url.port = '';
  return url.toString();
}

export async function onRequest(context) {
  const target = redirectTarget(context.request.url, context.env.CANONICAL_HOST);
  if (target) return Response.redirect(target, 301);
  return context.next();
}
