import { Outlet } from "@tanstack/react-router";
import { ListPanel } from "./ListPanel";
import { TopBar } from "./TopBar";

/** The grocery list stays in place while the page next to it changes. */
export function AppLayout() {
  return (
    <>
      <TopBar />
      <main className="with-list">
        <ListPanel />
        <div className="page">
          <Outlet />
        </div>
      </main>
    </>
  );
}
