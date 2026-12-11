/** Trims what someone typed, and turns nothing into null. */
export function clean(value: unknown, maxLength = 200): string | null {
  const words = typeof value === "string" ? value.replace(/[\s\0]+/g, " ").trim() : "";
  return words.slice(0, maxLength) || null;
}
