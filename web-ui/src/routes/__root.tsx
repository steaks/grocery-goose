import { useQuery } from "@tanstack/react-query";
import { createRootRoute, Outlet, useMatch, useMatchRoute } from "@tanstack/react-router";
import { householdQuery } from "../api";
import { Welcome } from "../Welcome";

export const Route = createRootRoute({
  component: Root,
  notFoundComponent: () => <p>Page not found.</p>,
});

function Root() {
  const { data, error } = useQuery(householdQuery);
  // An invite link works without a household.
  const invited = useMatch({ from: "/join/$code", shouldThrow: false });
  // The observability pages show every household.
  const isAdmin = !!useMatchRoute()({ to: "/observability", fuzzy: true });
  if (isAdmin) return <Outlet />;
  if (data) return data.household || invited ? <Outlet /> : <Welcome />;
  return error ? <p role="alert">{error.message}</p> : <p role="status">Loading…</p>;
}
