import { onStart as startTracking } from "./chatEngine/tracking.js";
import { onStart as startDatabase } from "./db/connection.js";
import { onStart as startServer, onStop as stopServerOnSignal } from "./server/app.js";

try {
  // Optional settings, such as OPENROUTER_API_KEY. Git ignores this file.
  process.loadEnvFile(new URL("../.env", import.meta.url));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

startServer();
startDatabase();
startTracking();
stopServerOnSignal();
