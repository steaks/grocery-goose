import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { type BrowserUse, BrowserUseError } from "browser-use-sdk/v4";

// The saved browser at Browser Use, which keeps cookies between trips so that
// websites remember the chosen store.

/** Where the id of a saved browser is kept, so websites remember the chosen store. */
export interface SavedProfile {
  /** Whose it is. */
  owner: string;
  /** Without it, the trip would be pointless, so don't go. */
  required: boolean;
  load: () => Promise<string | null>;
  save: (id: string) => Promise<void>;
}

// Browsers that start together wait for the same profile, instead of each creating one.
const openingProfiles = new Map<string, Promise<string>>();

/** Finds the saved browser, or creates it. `missingId` is one that no longer exists. */
export function openProfile(
  client: BrowserUse,
  profile: SavedProfile,
  missingId?: string,
): Promise<string> {
  const opening =
    openingProfiles.get(profile.owner) ??
    findOrCreateProfile(client, profile, missingId).finally(() =>
      openingProfiles.delete(profile.owner),
    );
  openingProfiles.set(profile.owner, opening);
  return opening;
}

async function findOrCreateProfile(
  client: BrowserUse,
  profile: SavedProfile,
  missingId?: string,
): Promise<string> {
  const savedId = await withRetries(profile.load);
  if (savedId && savedId !== missingId) return savedId;
  const name = `household-${randomUUID().slice(0, 8)}`;
  const { id } = await withRetries(() => client.profiles.create({ name }));
  await withRetries(() => profile.save(id));
  return id;
}

/** Rides out brief connection problems. Browser Use's own retries don't cover creating things. */
async function withRetries<T>(action: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await action();
    } catch (error) {
      const refused = error instanceof BrowserUseError && error.statusCode < 500;
      if (refused || attempt === 4) throw error;
      await sleep(attempt * 1000);
    }
  }
}
