import express, { Router } from "express";
import { describeError } from "../server/errors.js";
import { memberOf, readId, reply, requireMember } from "../server/http.js";
import { createFile, discardFile, getFile, isImage, MAX_FILE_BYTES } from "./files.js";
import { readObject } from "./storage.js";

// Files that people attach to chat messages.

export const fileRoutes = Router();
fileRoutes.use("/files", requireMember);

fileRoutes.post(
  "/files",
  express.raw({ type: () => true, limit: MAX_FILE_BYTES }),
  reply(async (req) => ({
    file: await createFile(
      String(req.query.name ?? ""),
      String(req.headers["content-type"] ?? "").split(";")[0]!.trim(),
      Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
    ),
  })),
);

fileRoutes.delete("/files/:id", reply((req) => discardFile(readId(req.params.id))));

fileRoutes.get("/files/:id", async (req, res) => {
  try {
    const file = await getFile(readId(req.params.id), memberOf(res).householdId);
    if (!file) {
      res.status(404).json({ error: "File not found" });
      return;
    }
    const data = await readObject(file.id);
    // Only images open in the page. Anything else could contain a web page.
    if (!isImage(file.type)) res.attachment(file.name);
    res.set({
      "Content-Type": file.type === "text/plain" ? "text/plain; charset=utf-8" : file.type,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": "private, max-age=86400, immutable",
    });
    res.send(data);
  } catch (error) {
    console.error("Could not read a file:", error);
    res.status(502).json({ error: describeError(error) });
  }
});
