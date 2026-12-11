import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  addMember,
  changeInviteCode,
  clearHouseholdData,
  describeLocation,
  householdQuery,
  type HouseholdResponse,
  leaveBrowser,
  removeMember,
  removeStore,
  updateHousehold,
} from "./api";
import { BackToChat } from "./BackToChat";
import { Badge } from "./Badge";
import { Field, readForm } from "./Field";
import { InviteLink } from "./InviteLink";
import { StoresChatButton } from "./StoresChatButton";

export function HouseholdPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data } = useQuery(householdQuery);
  const { mutate, isPending, error } = useMutation({
    mutationFn: (action: () => Promise<HouseholdResponse>) => action(),
    onSuccess: (result) => queryClient.setQueryData(householdQuery.queryKey, result),
  });
  const leave = useMutation({
    mutationFn: leaveBrowser,
    onSuccess: async () => {
      // The next household mustn't see anything from this one.
      clearHouseholdData(queryClient);
      await navigate({ to: "/" });
      queryClient.setQueryData(householdQuery.queryKey, { household: null });
    },
  });

  const household = data?.household;
  if (!household) return null;
  const problem = error ?? leave.error;
  const others = household.members.length > 1;

  return (
    <div className="household">
      <h1>{household.name}</h1>
      {problem && <p role="alert">{problem.message}</p>}

      <form
        // Starts again from the saved values after they change.
        key={`${household.name}/${household.postalCode}`}
        onSubmit={(event) => {
          event.preventDefault();
          const read = readForm(event.currentTarget);
          const input = { name: read("name"), postalCode: read("postalCode") };
          mutate(() => updateHousehold(input));
        }}
      >
        <h2>Details</h2>
        <Field label="Household Name" name="name" required defaultValue={household.name} />
        <Field
          label="ZIP Code"
          name="postalCode"
          maxLength={20}
          defaultValue={household.postalCode ?? ""}
        />
        <button type="submit" disabled={isPending}>
          Save
        </button>
      </form>

      <section>
        <h2>Favorite stores</h2>
        {household.stores.length === 0 && (
          <p>None yet. The AI checks these when you ask for a price without naming a store.</p>
        )}
        <ul>
          {household.stores.map((store) => (
            <li key={store.id}>
              <span className="store">
                <Badge name={store.name} />
                <span>
                  <strong>{store.name}</strong>
                  <small>{[store.website, describeLocation(store)].filter(Boolean).join(", ")}</small>
                </span>
              </span>
              <button
                type="button"
                className="quiet"
                disabled={isPending}
                aria-label={`Remove ${store.name}`}
                onClick={() => mutate(() => removeStore(store.id))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <StoresChatButton>Choose stores in a chat</StoresChatButton>
      </section>

      <section>
        <h2>Members</h2>
        <ul>
          {household.members.map((member) => (
            <li key={member.id}>
              <span className="store">
                <Badge name={member.name} />
                <span>
                  {member.name}
                  {member.id === household.memberId && " (you)"}
                </span>
              </span>
              {member.id !== household.memberId && (
                <button
                  type="button"
                  className="quiet"
                  disabled={isPending}
                  aria-label={`Remove ${member.name}`}
                  onClick={() => {
                    const question = `Remove ${member.name}? The invite code and link will change too.`;
                    if (window.confirm(question)) mutate(() => removeMember(member.id));
                  }}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const name = readForm(form)("name");
            mutate(() => addMember(name), { onSuccess: () => form.reset() });
          }}
        >
          <Field label="Add someone" name="name" placeholder="Their name" required />
          <button type="submit" disabled={isPending}>
            Add member
          </button>
        </form>
      </section>

      <section>
        <h2>Invite someone</h2>
        <p>Send them the link, or give them the code. Anyone who has either can join and see your chats.</p>
        {household.inviteCode && <InviteLink code={household.inviteCode} />}
        <p>Or use this code:</p>
        <p className="invite-code">{household.inviteCode}</p>
        <button type="button" disabled={isPending} onClick={() => mutate(changeInviteCode)}>
          Change the code and link
        </button>
      </section>

      <section>
        <h2>Use a different household</h2>
        <p>
          This browser will forget {household.name}. Save the invite code first: you need it to
          come back{others ? ", unless another member gives it to you" : ""}.
        </p>
        <button type="button" disabled={leave.isPending} onClick={() => leave.mutate()}>
          Switch household
        </button>
      </section>

      <BackToChat />
    </div>
  );
}
