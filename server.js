import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const rootDir = process.cwd();
const envPath = path.join(rootDir, ".env");

if (fs.existsSync(envPath)) {
  const envLines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of envLines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || "/", `http://${req.headers.host || "localhost:3000"}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  if (pathname.startsWith("/api/")) {
    const routeName = pathname.replace(/^\/api\//, "").replace(/\/+$/, "");
    const candidatePaths = [
      path.join(rootDir, "api", `${routeName}.js`),
      path.join(rootDir, "api", routeName, "index.js"),
    ];
    const handlerFile = candidatePaths.find((p) => fs.existsSync(p));

    if (!handlerFile) {
      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "API route not found" }));
      return;
    }

    try {
      const mod = await import(`${pathToFileURL(handlerFile).href}?t=${Date.now()}`);
      const handler = mod.default || mod.handler;
      if (typeof handler !== "function") {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "Invalid API handler export" }));
        return;
      }

      let rawBody = "";
      for await (const chunk of req) {
        rawBody += chunk;
      }

      let parsedBody = rawBody;
      if (rawBody && req.headers["content-type"]?.includes("application/json")) {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          parsedBody = rawBody;
        }
      }

      req.query = Object.fromEntries(urlObj.searchParams.entries());
      req.body = parsedBody;

      res.status = (code) => {
        res.statusCode = code;
        return res;
      };
      res.json = (data) => {
        if (!res.headersSent) {
          res.setHeader("Content-Type", "application/json; charset=utf-8");
        }
        res.end(JSON.stringify(data));
      };
      res.send = (data) => {
        if (typeof data === "object" && data !== null) {
          res.json(data);
        } else {
          res.end(String(data));
        }
      };

      await handler(req, res);
      if (!res.writableEnded) {
        res.end();
      }
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: err.message || "Internal server error" }));
    }
    return;
  }

  const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const filePath = path.resolve(rootDir, relPath);

  if (!filePath.startsWith(rootDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

const port = 3000;
server.listen(port, () => {
  console.log(`Server jalan di http://localhost:${port}`);
});