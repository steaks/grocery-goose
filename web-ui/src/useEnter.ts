import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { clearHouseholdData, householdQuery } from "./api";

/**
 * Opens the site after this browser joined or created a household.
 *
 * The household has to load before the address changes to one that needs it. Otherwise
 * the page briefly shows Welcome, which is what a browser without a household gets.
 */
export function useEnter() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async (chatId?: string) => {
    // Nothing from an earlier household may show up in this one.
    clearHouseholdData(queryClient);
    // From Welcome: it stays on screen at any address until the household loads, so going
    // first means the chat shows next, not a new chat first. The address could also be a
    // chat from another household.
    if (chatId) await navigate({ to: "/chat/$chatId", params: { chatId } });
    // Waits for the new household to load.
    await queryClient.invalidateQueries(householdQuery);
    // From an invite: its page needs no household, so it stays on screen until now.
    if (!chatId) await navigate({ to: "/" });
  };
}
