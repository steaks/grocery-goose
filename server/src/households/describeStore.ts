import type { Store } from "./db.js";

/** Such as "Safeway, safeway.com, 1 Main St, Denver, CO, 80203". Written for the AI. */
export const describeStore = ({ name, website, address, postalCode, addressVerified }: Omit<Store, "id">) =>
  [name, website, address, postalCode].filter(Boolean).join(", ") +
  (address && !addressVerified ? " (address not verified)" : "");
