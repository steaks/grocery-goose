import express from "express";
import { adminRoutes } from "../admin/routes.js";
import { onStop as stopBrowsers } from "../browsers/trip.js";
import { chatRoutes, onStop as stopStreams } from "../chatEngine/routes.js";
import { fileRoutes } from "../files/routes.js";
import { listRoutes } from "../groceryList/routes.js";
import { groceryListChatRoutes } from "../groceryListChat/routes.js";
import { householdChatRoutes } from "../householdChat/routes.js";
import { householdRoutes } from "../households/routes.js";
import { isAllowedOrigin } from "./origin.js";

export const app = express();

app.use((req, res, next) => {
  if (isAllowedOrigin(req.headers.origin)) return next();
  res.status(403).json({ error: "Requests from other sites are not allowed" });
});

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use(householdRoutes);
app.use(householdChatRoutes);
app.use(listRoutes);
app.use(groceryListChatRoutes);
app.use(chatRoutes);
app.use(fileRoutes);
app.use(adminRoutes);

/** Starts accepting requests, and stops the process if that fails. */
export function onStart(): void {
  const port = Number(process.env.PORT ?? 1338);
  // There is no sign-in yet, so on a computer, only accept connections from it.
  // The Docker image sets HOST to 0.0.0.0, so that Cloud Run can reach it.
  const host = process.env.HOST ?? "127.0.0.1";

  app.listen(port, host, (error) => {
    if (error) {
      console.error("Failed to start server:", error);
      process.exit(1);
    }
    console.log(`Server listening on http://localhost:${port}`);
  });
}

/** On a shutdown signal, ends live connections and stops browsers, then exits. */
export function onStop(): void {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, async () => {
      stopStreams();
      await stopBrowsers();
      process.exit(0);
    });
  }
}
