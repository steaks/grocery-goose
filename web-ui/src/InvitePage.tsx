import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { getInvite, householdQuery, type Invite, joinHousehold } from "./api";
import { Field } from "./Field";
import logo from "./logo.svg";
import { Pitch } from "./Pitch";
import { useEnter } from "./useEnter";

type Who = { memberId: string } | { name: string };

/** "The Smiths" becomes "The Smiths'", and "Alex" becomes "Alex's". */
const possessive = (name: string) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

/**
 * Where an invite link leads, and where entering a code does too. Most people
 * here are new, so joining with a name comes first, and picking an existing
 * member is the smaller choice below it.
 */
export function InvitePage({ code }: { code: string }) {
  const current = useQuery(householdQuery).data?.household;
  const { data: invite, error } = useQuery({
    queryKey: ["invite", code],
    queryFn: () => getInvite(code),
    retry: false,
    gcTime: 0,
  });
  const enter = useEnter();
  const join = useMutation({
    mutationFn: (who: Who) => joinHousehold(code, who),
    onSuccess: () => enter(),
  });
  useTitle(invite ? `Join ${invite.name} · Grocery Goose` : "Grocery Goose");

  const alreadyIn = current?.inviteCode === code.toUpperCase().replace(/[^A-Z0-9]/g, "");

  return (
    <main className="household welcome invite">
      <img className="logo" src={logo} alt="" />
      {error ? (
        <>
          <h1>This invite link doesn't work</h1>
          <p role="alert">{error.message}</p>
          {current && (
            <Link to="/" className="button">
              Go to {current.name}
            </Link>
          )}
        </>
      ) : !invite ? (
        <p role="status">Opening the invite…</p>
      ) : alreadyIn && !join.isPending && !join.isSuccess ? (
        <>
          <h1>You're already in {invite.name}</h1>
          <p>To invite someone else, send them this link.</p>
          <Link to="/" className="button primary">
            Go to your grocery list
          </Link>
        </>
      ) : (
        <JoinChoices
          invite={invite}
          switchingFrom={current && !alreadyIn ? current : null}
          join={join.mutate}
          pending={join.isPending}
          error={join.error}
          tried={join.variables}
        />
      )}
    </main>
  );
}

function JoinChoices({
  invite,
  switchingFrom,
  join,
  pending,
  error,
  tried,
}: {
  invite: Invite;
  switchingFrom: { name: string; inviteCode: string | null } | null;
  join: (who: Who) => void;
  pending: boolean;
  error: Error | null;
  /** What was last sent, so an error shows next to where it came from. */
  tried: Who | undefined;
}) {
  const [name, setName] = useState("");
  const returningId = useId();
  const typed = name.trim();
  const match = typed
    ? invite.members.find((member) => member.name.trim().toLowerCase() === typed.toLowerCase())
    : undefined;
  const failedAs = error && tried ? ("memberId" in tried ? "member" : "new") : null;
  const joiningAsNew = pending && tried && "name" in tried;

  return (
    <>
      {/* Invites are shared by the whole household, so there's no one person to name here. */}
      <h1>Join {possessive(invite.name)} grocery list</h1>
      <Pitch />

      <form
        className="join-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (typed && !pending) join({ name: typed });
        }}
      >
        {switchingFrom && (
          <p>
            This browser is in <strong>{switchingFrom.name}</strong> now, and joining switches it.
            To come back, you'll need that household's invite code:{" "}
            <strong>{switchingFrom.inviteCode}</strong>
          </p>
        )}
        <Field
          label="What is your name?"
          name="name"
          autoComplete="given-name"
          // The one thing to do on this page, often on a phone straight from a message.
          autoFocus
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
        />
        {match && (
          <p className="join-match" aria-live="polite">
            {match.name} is already a member — is that you?{" "}
            <button
              type="button"
              className="link-button"
              disabled={pending}
              onClick={() => join({ memberId: match.id })}
            >
              Continue as {match.name}
            </button>
          </p>
        )}
        {failedAs === "new" && <p role="alert">{error!.message}</p>}
        <button type="submit" className="primary" disabled={!typed || pending}>
          {joiningAsNew ? "Joining…" : `Join ${invite.name}`}
        </button>
      </form>

      {invite.members.length > 0 && (
        <section className="join-returning" aria-labelledby={returningId}>
          <p id={returningId}>Already a member of {invite.name}?</p>
          <ul>
            {invite.members.map((member) => (
              <li key={member.id}>
                <button
                  type="button"
                  className="chip"
                  disabled={pending}
                  aria-label={`Continue as ${member.name}`}
                  onClick={() => join({ memberId: member.id })}
                >
                  {member.name}
                </button>
              </li>
            ))}
          </ul>
          {failedAs === "member" && <p role="alert">{error!.message}</p>}
        </section>
      )}
    </>
  );
}

/** Sets the browser tab's title while this page is open. */
function useTitle(title: string) {
  useEffect(() => {
    const before = document.title;
    document.title = title;
    return () => {
      document.title = before;
    };
  }, [title]);
}
