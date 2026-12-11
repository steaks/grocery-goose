import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useState } from "react";
import { listQuery } from "./api";
import { GroceryList } from "./GroceryList";
import { Icon } from "./Icon";
import logo from "./logo.svg";
import { useEscape } from "./useEscape";

/**
 * The list next to every page. Without room for that, it's a bar that opens over the page.
 * Either can fill the whole screen.
 */
export function ListPanel() {
  const { pathname } = useLocation();
  const [view, setView] = useState({ size: "", on: "" });
  // Going to another page puts it back.
  const size = view.on === pathname ? view.size : "";
  const show = (next: "" | "open" | "full") => setView({ size: next, on: pathname });
  useEscape(size !== "", () => show(""));

  const items = useQuery(listQuery).data?.items;
  const toBuy = items?.filter(({ checked }) => !checked).length;
  const isFull = size === "full";
  const fullButton = (
    <button
      type="button"
      className="icon"
      aria-label={isFull ? "Exit full screen" : "Full screen"}
      title={isFull ? "Exit full screen" : "Full screen"}
      onClick={() => show(isFull ? "" : "full")}
    >
      <Icon>
        <path
          d={
            isFull
              ? "M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7"
              : "M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7"
          }
        />
      </Icon>
    </button>
  );

  return (
    <section className={`list-panel ${size}`} aria-label="Grocery list">
      <div className="list-heading">
        <img className="logo" src={logo} alt="" />
        <h2>Grocery list</h2>
        {fullButton}
      </div>
      <div className="list-bar">
        <button
          type="button"
          aria-expanded={size === "open"}
          onClick={() => show(size === "open" ? "" : "open")}
        >
          Grocery list{toBuy ? ` (${toBuy})` : ""}
        </button>
        {fullButton}
      </div>
      <div className="list-panel-body">
        <GroceryList />
      </div>
    </section>
  );
}
