import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { createHousehold } from "./api";
import { Field, readForm } from "./Field";
import logo from "./logo.svg";
import { Pitch } from "./Pitch";
import { useEnter } from "./useEnter";

/** Shown until this browser belongs to a household. */
export function Welcome() {
  return (
    <main className="household welcome">
      <img className="logo" src={logo} alt="" />
      <h1>Welcome to Grocery Goose</h1>
      <Pitch />
      <div className="choices">
        <CreateForm />
        <JoinForm />
      </div>
    </main>
  );
}

function CreateForm() {
  const enter = useEnter();
  const { mutate, isPending, error } = useMutation({
    mutationFn: createHousehold,
    // Getting started continues in a chat about favorite stores.
    onSuccess: ({ chatId }) => enter(chatId),
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const read = readForm(event.currentTarget);
        mutate({
          name: read("name"),
          postalCode: read("postalCode"),
          memberName: read("memberName"),
        });
      }}
    >
      <h2>Create a household</h2>
      <p>Create a grocery list for your family.</p>
      <Field label="Your name" name="memberName" required autoComplete="given-name" />
      <Field label="Household name" name="name" required placeholder="The Smiths" />
      <Field
        label="ZIP code"
        hint="Used to find the stores nearest you."
        name="postalCode"
        required
        maxLength={20}
        inputMode="numeric"
        autoComplete="postal-code"
      />
      {error && <p role="alert">{error.message}</p>}
      <button type="submit" className="primary" disabled={isPending}>
        Create my list
      </button>
    </form>
  );
}

function JoinForm() {
  const navigate = useNavigate();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const code = readForm(event.currentTarget)("code");
        void navigate({ to: "/join/$code", params: { code } });
      }}
    >
      <h2>Got an invite?</h2>
      <p>Open the link someone sent you, or enter the code from it here.</p>
      <Field
        label="Invite code"
        name="code"
        required
        autoCapitalize="characters"
        spellCheck={false}
      />
      <button type="submit" className="primary">
        Continue
      </button>
    </form>
  );
}
