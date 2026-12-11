const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Browsers send an Origin header with cross-site requests. Checking it stops
 * other websites you visit from controlling the browser through this server.
 * Pages from this computer are allowed, and so is WEB_APP_URL, the deployed web app.
 */
export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // Not from a web page, for example curl.
  const webApps = (process.env.WEB_APP_URL ?? "").split(",").map((url) => url.trim());
  if (webApps.includes(origin)) return true;
  try {
    return LOCAL_HOSTS.has(new URL(origin).hostname);
  } catch {
    return false;
  }
}
