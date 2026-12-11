// Serves the built web app on Cloud Run, and forwards /api to the server like
// Vite does locally. The pages and the API then share one address, so the
// sign-in cookie works without CORS. Run with: node server.ts (after npm run build)

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import path from "node:path";

const port = Number(process.env.PORT ?? 8080);
const api = new URL(process.env.API_URL ?? "http://localhost:1338");
const root = path.join(import.meta.dirname, "dist");

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    forward(req, res, req.url!.slice("/api".length) || "/");
  } else {
    serveFile(url.pathname, res).catch((error) => {
      console.error("Couldn't serve a file:", error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  }
});

/** Sends the request on to the server, without the /api prefix. */
function forward(req: http.IncomingMessage, res: http.ServerResponse, apiPath: string): void {
  const send = api.protocol === "https:" ? https.request : http.request;
  const upstream = send(
    {
      protocol: api.protocol,
      hostname: api.hostname,
      port: api.port,
      method: req.method,
      path: apiPath,
      // Keeps the Origin header, so the server can still check where requests come from.
      headers: { ...req.headers, host: api.host },
    },
    (response) => {
      res.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(res);
    },
  );
  upstream.on("error", (error) => {
    console.error("Couldn't reach the server:", error.message);
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "The server couldn't be reached. Try again in a moment." }));
    } else {
      res.end();
    }
  });
  // A page closing its live chat updates must close them on the server too.
  res.on("close", () => upstream.destroy());
  req.pipe(upstream);
}

/** A built file, or the app's page for any other address, so the router can show it. */
async function serveFile(pathname: string, res: http.ServerResponse): Promise<void> {
  let file = path.join(root, decodeURIComponent(pathname));
  if (!file.startsWith(root + path.sep) || !(await isFile(file))) {
    file = path.join(root, "index.html");
  }
  res.writeHead(200, {
    "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
    // Files in assets/ have a hash in their name, so a new build gets new names.
    "cache-control": pathname.startsWith("/assets/")
      ? "public, max-age=31536000, immutable"
      : "no-cache",
  });
  createReadStream(file).pipe(res);
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

server.listen(port, "0.0.0.0", () => {
  console.log(`Web app on port ${port}, sending /api to ${api.origin}`);
});

process.once("SIGTERM", () => server.close());
