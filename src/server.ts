import app from "./app";
import { ensureDbReady } from "./config/db";
import { env } from "./config/env";

async function startServer(): Promise<void> {
  try {
    await ensureDbReady();
  } catch (error) {
    console.error("Failed to initialize database:", error);
    process.exit(1);
  }

  const server = app.listen(env.PORT, () => {
    console.log(`EventHive server listening on port ${env.PORT}`);
  });

  process.on("SIGTERM", () => {
    server.close(() => {
      process.exit(0);
    });
  });
}

if (process.env.VERCEL !== "1") {
  void startServer();
}

export default app;
