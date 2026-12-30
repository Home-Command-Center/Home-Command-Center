import { useState } from "react";
import { request } from "./api";
import { SwitchRow } from "./SharedComponents";
import {
  MODULES,
  MODULE_LABELS,
  type Bootstrap,
  type Member,
  type Module,
} from "./types";

/** Runs a change, shows any error, and says whether it worked. */
type Run = (fn: () => Promise<unknown>, message?: string) => Promise<boolean>;

export const pinField = {
  type: "password",
  inputMode: "numeric",
  pattern: "[0-9]{6,10}",
  title: "6 to 10 digits",
  minLength: 6,
  maxLength: 10,
  required: true,
  autoComplete: "new-password",
} as const;

/** Which features someone can use, out of those the household uses. */
function ModuleChoice({
  shown,
  chosen,
  onChange,
}: {
  shown: Module[];
  chosen: Module[];
  onChange: (modules: Module[]) => void;
}) {
  return (
    <div role="group" aria-label="What they can open">
      <h3>What they can open</h3>
      {MODULES.filter((m) => shown.includes(m)).map((m) => (
        <SwitchRow
          key={m}
          label={MODULE_LABELS[m]}
          checked={chosen.includes(m)}
          onChange={(on) =>
            onChange(on ? [...chosen, m] : chosen.filter((x) => x !== m))
          }
        />
      ))}
    </div>
  );
}

/** Changes what a member can open after they joined. */
export function ModulesForm({
  member,
  shown,
  busy,
  onSave,
  onCancel,
}: {
  member: Member;
  shown: Module[];
  busy: boolean;
  onSave: (modules: Module[]) => void;
  onCancel: () => void;
}) {
  // Features the household has off keep their earlier choice.
  const [chosen, setChosen] = useState<Module[]>(
    member.allowed_modules || [...MODULES],
  );
  return (
    <form
      className="avatar-panel"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(chosen);
      }}
    >
      <ModuleChoice shown={shown} chosen={chosen} onChange={setChosen} />
      <div className="actions">
        <button className="primary" disabled={busy}>
          Save
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Email and first password of a child who signs in like an adult. */
export function PasswordFields() {
  return (
    <>
      <label>
        Email for signing in
        <input name="email" type="email" required autoComplete="off" />
      </label>
      <label>
        Password (at least 12 characters)
        <input
          name="password"
          type="password"
          minLength={12}
          maxLength={256}
          required
          autoComplete="new-password"
        />
      </label>
    </>
  );
}

export function InviteForm({
  state,
  busy,
  run,
}: {
  state: Bootstrap;
  busy: boolean;
  run: Run;
}) {
  const [modules, setModules] = useState<Module[]>(
      state.household.settings.modules,
    ),
    [role, setRole] = useState("adult"),
    [invite, setInvite] = useState("");
  return (
    <section className="panel module-card" id="invite-member">
      <div className="card-head">
        <h2>Invite someone</h2>
      </div>
      <p className="muted">
        They choose their own password and PIN when they open the link.
      </p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const result = await request<{ token: string }>(
              "/invitations",
              "POST",
              { role, modules },
            );
            setInvite(
              location.origin + location.pathname + "#invite=" + result.token,
            );
          });
        }}
      >
        <label>
          Role
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="adult">Adult</option>
            <option value="child">Child with their own account</option>
          </select>
        </label>
        <ModuleChoice
          shown={state.household.settings.modules}
          chosen={modules}
          onChange={setModules}
        />
        <button className="primary" disabled={busy}>
          Create invitation link
        </button>
      </form>
      {invite && (
        <label className="invite-link">
          Send them this link
          <input readOnly value={invite} onFocus={(e) => e.target.select()} />
          <small>Works once, for seven days.</small>
        </label>
      )}
    </section>
  );
}

export function ChildForm({ busy, run }: { busy: boolean; run: Run }) {
  const [signIn, setSignIn] = useState("pin");
  return (
    <section className="panel module-card">
      <div className="card-head">
        <h2>Add a child</h2>
      </div>
      <p className="muted">
        {signIn === "pin"
          ? "For younger children. They tap their face and enter a PIN, on any device or a shared screen."
          : "For older children. They sign in like an adult and keep the limits of a child."}
      </p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget,
            values = Object.fromEntries(new FormData(form));
          void run(
            () => request("/members", "POST", values),
            "Child added.",
          ).then((ok) => ok && form.reset());
        }}
      >
        <label>
          Name
          <input name="name" required maxLength={100} />
        </label>
        <label>
          They sign in with
          <select
            name="signIn"
            value={signIn}
            onChange={(e) => setSignIn(e.target.value)}
          >
            <option value="pin">A PIN</option>
            <option value="password">An email and password</option>
          </select>
        </label>
        {signIn === "pin" ? (
          <label>
            PIN (6–10 digits)
            <input name="pin" {...pinField} />
          </label>
        ) : (
          <PasswordFields />
        )}
        <label>
          Colour
          <input name="color" type="color" defaultValue="#e99866" />
        </label>
        <button className="primary" disabled={busy}>
          Add child
        </button>
      </form>
    </section>
  );
}
