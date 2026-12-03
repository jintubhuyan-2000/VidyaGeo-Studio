import "dotenv/config";
import http from "node:http";
import path from "node:path";
import express from "express";
import { createApiRouter } from "./src/server/app.ts";
import { attachLiveWebSocket } from "./src/server/live.ts";

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "22mb" }));

  app.use("/api", createApiRouter());
  app.use("/api", (_req, res) => {
    res.status(404).json({ ok: false, error: "API endpoint not found." });
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const server = http.createServer(app);
  attachLiveWebSocket(server);

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`VidyaGeo Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
