// server.js — API + (optionally) serves the built frontend as one app.
import "dotenv/config";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import path from "path";
import { fileURLToPath } from "url";
import { initSchema } from "./db/init.js";
import { assertSecrets } from "./middleware/auth.js";
import { startTokenSweep } from "./content/token-store.js";
import authRoutes from "./routes/auth.js";
import learnRoutes from "./routes/learn.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  assertSecrets();          // refuse to start without strong, distinct secrets
  await initSchema();       // async now (MySQL or SQLite)
  startTokenSweep();        // periodic cleanup of expired consumed-token rows

  const app = express();
  app.set("trust proxy", 1); // Hostinger runs behind a proxy; needed for rate-limit + secure cookies
  app.disable("x-powered-by");
  app.use(helmet({ contentSecurityPolicy: false })); // CSP off so the SPA/font CDN loads; tighten later

  // CORS: when the frontend is served by THIS app (same origin), CORS is moot.
  // When hosted separately, set CORS_ORIGIN to the frontend URL.
  const ORIGIN = process.env.CORS_ORIGIN || "http://localhost:5173";
  app.use(cors({ origin: ORIGIN, credentials: true }));

  app.use(express.json({ limit: "16kb" }));
  app.use(cookieParser());
  app.use(rateLimit({ windowMs: 60_000, max: 120, standardHeaders: true, legacyHeaders: false }));

  app.get("/api/health", (req, res) => res.json({ ok: true }));
  app.use("/api/auth", authRoutes);
  app.use("/api/learn", learnRoutes);

  // Serve the built frontend (copy the Vite dist/ into ./public before deploy).
  // This lets the whole thing run as ONE Hostinger Node app on one domain.
  const staticDir = process.env.STATIC_DIR || path.join(__dirname, "../public");
  app.use(express.static(staticDir));
  // SPA fallback: any non-API route returns index.html so client routing works.
  app.get(/^\/(?!api\/).*/, (req, res, next) => {
    res.sendFile(path.join(staticDir, "index.html"), (err) => err && next());
  });

  app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: "Internal error." }); });

  const PORT = process.env.PORT || 4000;
  app.listen(PORT, () => console.log(`LingoMzansi on :${PORT} (driver=${process.env.DB_DRIVER||"sqlite"}, origin=${ORIGIN})`));
}

main().catch((e) => { console.error("Fatal startup error:", e); process.exit(1); });
