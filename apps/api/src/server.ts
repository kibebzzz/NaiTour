import { app } from "./app.ts";
import { env } from "./config/env.ts";
import { prisma } from "./db/prisma.ts";

async function startServer() {
  try {
    await prisma.$connect();
  } catch {
    console.error("Database connection failed; API startup was stopped.");
    process.exitCode = 1;
    return;
  }

  const server = app.listen(env.API_PORT, env.API_HOST, () => {
    console.log(`NaiTour API listening on http://${env.API_HOST}:${env.API_PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      void prisma.$disconnect().finally(() => process.exit(0));
    });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

void startServer();
