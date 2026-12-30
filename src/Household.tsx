import { ask } from "./ConfirmDialog";
import MemberAvatar from "./MemberAvatar";
import AvatarSettings from "./AvatarSettings";
import { useEffect, useState } from "react";
import { request } from "./api";
import type { Bootstrap, Member } from "./types";
import Devices from "./Devices";
import Menu from "./Menu";
import { ResetLinkForm } from "./Recovery";
import {
  ChildForm,
  InviteForm,
  ModulesForm,
  PasswordFields,
  pinField,
} from "./PeopleForms";
import { SwitchRow } from "./SharedComponents";

const pictures: Record<string, string> = {
  upload: "Photo",
  gravatar: "Gravatar",
  "gravatar-missing": "Illustration (no Gravatar found)",
  illustration: "Illustration",
  emoji: "Emoji",
  initials: "Initials",
};
type Account = {
  id: string;
  name: string;
  disabled_at: string | null;
  has_password: boolean;
  /** When a password reset link for this person stops working. */
  reset_open_until: string | null;
};
const roles = { admin: "Admin", adult: "Adult", child: "Child" };

export default function Household({
  state,
  refresh,
  notify,
}: {
  state: Bootstrap;
  refresh: () => Promise<void>;
  notify: (message: string) => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [avatarVersion, setAvatarVersion] = useState(0),
    [open, setOpen] = useState<{
      id: string;
      what: "picture" | "pin" | "reset" | "modules" | "to-pin" | "to-password";
    } | null>(null),
    [accounts, setAccounts] = useState<Account[]>([]);
  const me = state.me,
    admin = me?.role === "admin",
    adult = !!me && me.role !== "child";
  useEffect(() => {
    if (!admin) return;
    request<{ members: Account[] }>("/admin/members")
      .then((r) => setAccounts(r.members))
      .catch((e) => setError(e.message));
  }, [admin, state.members]);
  const removed = accounts.filter((m) => m.disabled_at),
    account = (id: string) => accounts.find((m) => m.id === id);
  /** True when it worked. */
  async function run(fn: () => Promise<unknown>, message?: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
      if (message) notify(message);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const options = (m: Member) => [
    ...(adult && m.role === "child"
      ? [{ kind: "pin", label: "Set a new PIN", emoji: "🔑" }]
      : []),
    ...(admin && m.role === "child" && account(m.id)
      ? [
          account(m.id)!.has_password
            ? { kind: "to-pin", label: "Sign in with a PIN", emoji: "🔢" }
            : {
                kind: "to-password",
                label: "Sign in with a password",
                emoji: "✉️",
              },
        ]
      : []),
    ...(admin
      ? [{ kind: "modules", label: "What they can open", emoji: "🧩" }]
      : []),
    ...(admin
      ? (["admin", "adult", "child"] as const)
          .filter((r) => r !== m.role)
          .map((r) => ({
            kind: r,
            label: "Make " + roles[r].toLowerCase(),
            emoji: { admin: "🛠️", adult: "🧑", child: "🧒" }[r],
          }))
      : []),
    ...(admin && m.id !== me?.id
      ? [
          ...(account(m.id)?.has_password
            ? [
                {
                  kind: "reset",
                  label: "Make a password reset link",
                  emoji: "🔗",
                },
              ]
            : []),
          ...(account(m.id)?.reset_open_until
            ? [
                {
                  kind: "cancel-reset",
                  label: "Cancel the reset link",
                  emoji: "✖️",
                },
              ]
            : []),
          { kind: "sign-out", label: "Sign out everywhere", emoji: "🚪" },
          { kind: "remove", label: "Remove access", emoji: "🚫" },
        ]
      : []),
  ];
  async function pick(m: Member, kind: string) {
    const path = "/members/" + m.id;
    if (
      kind === "pin" ||
      kind === "reset" ||
      kind === "modules" ||
      kind === "to-pin" ||
      kind === "to-password"
    )
      setOpen({ id: m.id, what: kind });
    else if (kind === "cancel-reset")
      void run(
        () => request(path + "/reset-link", "DELETE", {}),
        "The reset link no longer works.",
      );
    else if (kind === "sign-out") {
      if (
        await ask({
          title: `Sign ${m.name} out on every device?`,
          action: "Sign out",
        })
      )
        void run(
          () => request(path + "/revoke-sessions", "POST", {}),
          m.name + " is signed out everywhere.",
        );
    } else if (kind === "remove") {
      if (
        await ask({
          title: `Remove ${m.name}’s access?`,
          body: "What they added stays. Their connected calendars are disconnected.",
          action: "Remove access",
          danger: true,
        })
      )
        void run(() => request(path, "DELETE", {}), "Access removed.");
    } else if (
      await ask({
        title: `Make ${m.name} ${kind === "child" ? "a child" : "an " + kind}?`,
        action: "Change role",
      })
    )
      void run(() => request(path, "PATCH", { role: kind }), "Role changed.");
  }
  return (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="page-columns">
        <section className="panel module-card">
          <div className="card-head">
            <h2>Members</h2>
          </div>
          {state.members.map((m) => {
            const menu = options(m),
              editing = open?.id === m.id ? open.what : null;
            return (
              <div className="member-row" key={m.id}>
                <MemberAvatar key={m.id + ":" + avatarVersion} member={m} />
                <span className="member-info">
                  <strong>{m.name}</strong>
                  <small>
                    {roles[m.role]} · {m.has_pin ? "PIN ready" : "No PIN yet"}
                  </small>
                  <small>
                    Picture: {pictures[m.avatar_source || ""] || "Initials"}
                  </small>
                  {account(m.id)?.reset_open_until && (
                    <small>
                      Password reset link open until{" "}
                      {new Date(
                        account(m.id)!.reset_open_until!,
                      ).toLocaleTimeString([], {
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </small>
                  )}
                </span>
                <span className="row-end">
                  {((m.id === me?.id && m.role !== "child") ||
                    (adult && m.role === "child")) && (
                    <button
                      type="button"
                      aria-expanded={editing === "picture"}
                      onClick={() =>
                        setOpen(
                          editing === "picture"
                            ? null
                            : { id: m.id, what: "picture" },
                        )
                      }
                    >
                      {editing === "picture" ? "Done" : "Change picture"}
                    </button>
                  )}
                  {menu.length > 0 && (
                    <Menu
                      label="⋯"
                      ariaLabel={"Options for " + m.name}
                      className="quiet item-menu"
                      options={menu}
                      onPick={(kind) => pick(m, kind)}
                    />
                  )}
                </span>
                {editing === "picture" && (
                  <AvatarSettings
                    memberId={m.id}
                    onSaved={() => {
                      setAvatarVersion((v) => v + 1);
                      void refresh();
                    }}
                  />
                )}
                {editing === "reset" && (
                  <ResetLinkForm
                    member={m}
                    refresh={refresh}
                    onDone={() => setOpen(null)}
                  />
                )}
                {editing === "modules" && (
                  <ModulesForm
                    member={m}
                    shown={state.household.settings.modules}
                    busy={busy}
                    onCancel={() => setOpen(null)}
                    onSave={(modules) =>
                      void run(
                        () => request("/members/" + m.id, "PATCH", { modules }),
                        `Saved what ${m.name} can open.`,
                      ).then((ok) => ok && setOpen(null))
                    }
                  />
                )}
                {(editing === "to-pin" || editing === "to-password") && (
                  <form
                    className="avatar-panel"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const values = Object.fromEntries(
                          new FormData(e.currentTarget),
                        ),
                        way = editing === "to-pin" ? "pin" : "password";
                      void run(
                        () =>
                          request(`/members/${m.id}/sign-in`, "PUT", {
                            ...values,
                            way,
                          }),
                        `${m.name} now signs in with a ${way === "pin" ? "PIN" : "password"}.`,
                      ).then((ok) => ok && setOpen(null));
                    }}
                  >
                    <p className="fine">
                      {editing === "to-pin"
                        ? `${m.name}’s email and password stop working, and every device is signed out.`
                        : `${m.name} signs in like an adult and keeps the limits of a child. Every device is signed out.`}
                    </p>
                    {editing === "to-pin" ? (
                      <label>
                        New PIN for {m.name} (6–10 digits)
                        <input name="pin" autoFocus {...pinField} />
                      </label>
                    ) : (
                      <PasswordFields />
                    )}
                    <div className="actions">
                      <button className="primary" disabled={busy}>
                        Save
                      </button>
                      <button type="button" onClick={() => setOpen(null)}>
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
                {editing === "pin" && (
                  <form
                    className="avatar-panel"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const values = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      void run(
                        () =>
                          request("/pin", "POST", {
                            ...values,
                            memberId: m.id,
                          }),
                        `${m.name} has a new PIN.`,
                      ).then((ok) => ok && setOpen(null));
                    }}
                  >
                    <label>
                      New PIN for {m.name} (6–10 digits)
                      <input name="pin" autoFocus {...pinField} />
                    </label>
                    <div className="actions">
                      <button className="primary" disabled={busy}>
                        Save PIN
                      </button>
                      <button type="button" onClick={() => setOpen(null)}>
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
          {admin && state.members.some((m) => m.role === "child") && (
            <>
              <SwitchRow
                label="Children can sign in with their PIN on any device"
                checked={state.household.settings.childSignIn ?? true}
                disabled={busy}
                onChange={(childSignIn) =>
                  void run(
                    () =>
                      request("/household", "PATCH", {
                        name: state.household.name,
                        modules: state.household.settings.modules,
                        childSignIn,
                      }),
                    childSignIn
                      ? "Children can sign in with their PIN."
                      : "Children use their PIN only on shared screens.",
                  )
                }
              />
              <p className="fine">
                Anyone who can open this address sees the names and pictures of
                children who use a PIN. Choose PINs that are hard to guess.
              </p>
            </>
          )}
          {admin &&
            removed.map((m) => (
              <div className="overview-row" key={m.id}>
                <span className="reward-name">
                  {m.name}
                  <small>Access removed</small>
                </span>
                <span className="row-end">
                  <button
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await ask({
                          title: `Give ${m.name} access again?`,
                          action: "Restore access",
                        })
                      )
                        void run(
                          () => request(`/members/${m.id}/restore`, "POST", {}),
                          "Access restored.",
                        );
                    }}
                  >
                    Restore access
                  </button>
                </span>
              </div>
            ))}
        </section>
        {/* Only people with an account password can manage devices. */}
        {me && (state.sensitiveAccess || me.email) && (
          <Devices state={state} refresh={refresh} />
        )}
      </div>
      {adult && (
        <div className="page-columns household-forms">
          {admin && <InviteForm state={state} busy={busy} run={run} />}
          <ChildForm busy={busy} run={run} />
        </div>
      )}
    </>
  );
}
