import { createFileRoute } from "@tanstack/react-router";
import { HouseholdPage } from "../HouseholdPage";

export const Route = createFileRoute("/_app/household")({
  component: HouseholdPage,
});
