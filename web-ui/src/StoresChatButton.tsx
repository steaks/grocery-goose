import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { openStoresChat } from "./api";

/** Opens the separate chat for choosing favorite stores. */
export function StoresChatButton({ children }: { children: string }) {
  const navigate = useNavigate();
  const { mutate, isPending, error } = useMutation({
    mutationFn: openStoresChat,
    onSuccess: ({ chatId }) => navigate({ to: "/chat/$chatId", params: { chatId } }),
  });
  return (
    <>
      <button type="button" disabled={isPending} onClick={() => mutate()}>
        {children}
      </button>
      {error && <p role="alert">{error.message}</p>}
    </>
  );
}
