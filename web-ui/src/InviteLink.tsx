import { useMutation } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useRef } from "react";

/** A link that opens the page for joining the household. */
export function InviteLink({ code }: { code: string }) {
  const { href } = useRouter().buildLocation({ to: "/join/$code", params: { code } });
  const link = new URL(href, window.location.origin).href;
  const inputRef = useRef<HTMLInputElement>(null);
  const copy = useMutation({
    mutationFn: async (text: string) => {
      inputRef.current?.select(); // So it can also be copied by hand.
      await navigator.clipboard.writeText(text);
    },
  });
  const copied = copy.isSuccess && copy.variables === link;

  return (
    <>
      <div className="inline-form">
        <label className="field">
          Invite Link
          <input
            ref={inputRef}
            readOnly
            value={link}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
        <button type="button" className="primary" onClick={() => copy.mutate(link)}>
          <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
        </button>
      </div>
      {copy.isError && <p role="alert">Couldn't copy it. Select the link and copy it yourself.</p>}
    </>
  );
}
