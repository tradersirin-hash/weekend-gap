// Serves the static site (site/) on http://localhost:5173. The site only reads site/data; it never calls the API.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, normalize, extname, resolve } from "node:path";

const ROOT = resolve("site");
const PORT = Number(process.env.PORT) || 5173;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (path.endsWith("/")) path += "index.html";
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT)) throw Object.assign(new Error("forbidden"), { code: 403 });
    if (!(await stat(file)).isFile()) throw Object.assign(new Error("not found"), { code: 404 });
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "cache-control": "no-cache" });
    res.end(await readFile(file));
  } catch (err) {
    const code = err.code === 403 ? 403 : 404;
    res.writeHead(code, { "content-type": "text/plain" });
    res.end(code === 403 ? "Forbidden" : "Not found");
  }
}).listen(PORT, () => console.log(`Weekend Gap: http://localhost:${PORT}`));
