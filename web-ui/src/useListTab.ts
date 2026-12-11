import { useState } from "react";

export type ListTab = "list" | "prices";

const KEY = "list-tab";

/** Which side of the grocery list is open. This browser remembers it. */
export function useListTab() {
  const [tab, setTab] = useState<ListTab>(() =>
    localStorage.getItem(KEY) === "prices" ? "prices" : "list",
  );
  const change = (next: ListTab) => {
    setTab(next);
    localStorage.setItem(KEY, next);
  };
  return [tab, change] as const;
}
