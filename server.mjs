/**
 * PulseBoard v1.0.0 — Zero-dependency Node ESM Static Server.
 * Default port: 5183 (override with PORT env var or --port <num>).
 */

import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname);

const MIME_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
});

const ALLOWED_STATIC_PREFIXES = ["/index.html", "/src/", "/docs/"];

function parseCliArgs(argv) {
  const args = {
    host: process.env.HOST || "127.0.0.1",
    port: Number(process.env.PORT || 5183),
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--port" && argv[i + 1]) {
      args.port = Number(argv[i + 1]);
      i += 1;
    } else if (token.startsWith("--port=")) {
      args.port = Number(token.slice("--port=".length));
    } else if (token === "--host" && argv[i + 1]) {
      args.host = argv[i + 1];
      i += 1;
    } else if (token.startsWith("--host=")) {
      args.host = token.slice("--host=".length);
    }
  }

  if (!Number.isInteger(args.port) || args.port < 1 || args.port > 65535) {
    args.port = 5183;
  }
  return args;
}

function resolveSafePath(urlPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPathname);
  } catch {
    return null;
  }

  const normalizedUrl = decoded === "/" ? "/index.html" : decoded;
  if (normalizedUrl.includes("\0") || normalizedUrl.includes("\\")) {
    return null;
  }

  const isAllowed = ALLOWED_STATIC_PREFIXES.some(
    (prefix) => normalizedUrl === prefix || normalizedUrl.startsWith(prefix)
  );
  if (!isAllowed) {
    return null;
  }

  const candidate = path.resolve(ROOT_DIR, "." + normalizedUrl);
  const relative = path.relative(ROOT_DIR, candidate);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }
  return candidate;
}

export function createPulseBoardServer() {
  return http.createServer(async (req, res) => {
    const method = (req.method || "GET").toUpperCase();
    const requestUrl = new URL(req.url || "/", "http://127.0.0.1");

    if (requestUrl.pathname === "/health" && (method === "GET" || method === "HEAD")) {
      const body = JSON.stringify({
        status: "ok",
        app: "pulse-board",
        version: "1.0.0",
      });
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      if (method === "HEAD") {
        res.end();
      } else {
        res.end(body);
      }
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ detail: "Method not allowed" }));
      return;
    }

    const filePath = resolveSafePath(requestUrl.pathname);
    if (!filePath) {
      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ detail: "Not found" }));
      return;
    }

    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) {
        res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ detail: "Not found" }));
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";
      const data = await fs.readFile(filePath);
      res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Length": data.byteLength,
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
      });
      if (method === "HEAD") {
        res.end();
      } else {
        res.end(data);
      }
    } catch {
      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ detail: "Not found" }));
    }
  });
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isDirectExecution) {
  const { host, port } = parseCliArgs(process.argv.slice(2));
  const server = createPulseBoardServer();

  server.listen(port, host, () => {
    console.log(`PulseBoard v1.0.0 listening on http://${host}:${port}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
