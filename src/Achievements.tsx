import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Bootstrap, Member } from "./types";
import { ApiError, request, uid } from "./api";
import { ask } from "./ConfirmDialog";
import { emojiFor } from "./emoji";
import ItemMenu from "./ItemMenu";
import MemberAvatar from "./MemberAvatar";
import { Pill } from "./SharedComponents";
import {
  markFrom,
  markText,
  neededText,
  reaches,
  typedMark,
  type Goal,
  type Needed,
  type Result,
  type ResultPage,
  type TypedMark,
} from "./schoolResults";

const STATUS: Record<Result["status"], string> = {
    waiting: "Waiting for review",
    returned: "Sent back",
    approved: "Approved",
    withdrawn: "Withdrawn",
  },
  PHOTO_BYTES = 800000,
  /** The household's date, which is the one the server checks. */
  today = (timeZone = "UTC") =>
    new Date().toLocaleDateString("en-CA", { timeZone }),
  day = (date: string) =>
    new Date(date + "T12:00:00").toLocaleDateString([], {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
  counts = (goal: Goal) =>
    goal.data.counts === "once" ? "once" : "every test";

/** Makes a phone photo small enough to send, whole and upright. */
async function shrink(file: File) {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw Error("This photo could not be opened. Use a JPEG, PNG or WebP.");
  }
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height)),
    canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d")!;
  // JPEG has no transparency; paper is white.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    const image = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    if (image.length * 0.75 <= PHOTO_BYTES) return image;
  }
  throw Error("This photo is too detailed. Choose a smaller one.");
}

export function Dialog({
  title,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit?: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(e) => {
        // Choosing no file also sends "cancel"; only the dialog's own counts.
        if (e.target !== dialog.current) return;
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
    >
      <form
        className="editor stack"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          onSubmit?.();
        }}
      >
        <div className="section-heading">
          <h2>{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        {children}
      </form>
    </dialog>
  );
}

/** Runs one save at a time and keeps its message for the dialog. When someone
 *  else changed things first, the dialog is out of date and has to go. */
export function useSaving(onStale: (message: string) => void) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return {
    busy,
    problem: error && (
      <div className="error" role="alert">
        {error}
      </div>
    ),
    async save(work: () => Promise<unknown>) {
      setBusy(true);
      setError("");
      try {
        await work();
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) onStale(e.message);
        else setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
  };
}

function MarkFields({
  needed,
  typed,
  onChange,
}: {
  needed: Needed;
  typed: TypedMark;
  onChange: (typed: TypedMark) => void;
}) {
  const set = (change: Partial<TypedMark>) => onChange({ ...typed, ...change });
  if (needed.type === "grade")
    return (
      <label>
        Grade or level
        <input
          required
          maxLength={40}
          value={typed.text}
          onChange={(e) => set({ text: e.target.value })}
        />
      </label>
    );
  const number = (
    label: string,
    key: "score" | "total" | "value",
    max: number,
  ) => (
    <label>
      {label}
      <input
        required
        type="number"
        inputMode="decimal"
        step="0.01"
        min="0"
        max={max}
        value={typed[key]}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </label>
  );
  return (
    <>
      <label>
        How the mark is written
        <select
          value={typed.type}
          onChange={(e) => set({ type: e.target.value as TypedMark["type"] })}
        >
          <option value="marks">Marks, such as 18 of 20</option>
          <option value="percent">Percentage</option>
        </select>
      </label>
      {typed.type === "percent" ? (
        number("Percentage", "value", 200)
      ) : (
        <div className="form-grid">
          {number("Marks", "score", 20000)}
          {number("Out of", "total", 10000)}
        </div>
      )}
    </>
  );
}

function GoalForm({
  goal,
  children,
  onClose,
  onStale,
  onSaved,
}: {
  goal?: Goal;
  children: Member[];
  onClose: () => void;
  onStale: (message: string) => void;
  onSaved: () => void;
}) {
  const { busy, problem, save } = useSaving(onStale),
    [id] = useState(uid),
    [title, setTitle] = useState(goal?.data.title || ""),
    [assignee, setAssignee] = useState(
      // Someone who left, or is an adult now, is no longer a choice.
      children.find((c) => c.id === goal?.data.assignee)?.id || "",
    ),
    [type, setType] = useState(goal?.data.needed.type || "percent"),
    [value, setValue] = useState(
      goal?.data.needed.type === "percent"
        ? String(goal.data.needed.value)
        : "90",
    ),
    [text, setText] = useState(
      goal?.data.needed.type === "grade" ? goal.data.needed.text : "",
    ),
    [stars, setStars] = useState(String(goal?.data.stars || 10)),
    [often, setOften] = useState<string>(goal?.data.counts || "every");
  return (
    <Dialog
      title={goal ? "Edit goal" : "New school goal"}
      onClose={onClose}
      onSubmit={() =>
        void save(async () => {
          const data = {
            title,
            ...(goal?.data.emoji ? { emoji: goal.data.emoji } : {}),
            ...(assignee ? { assignee } : {}),
            needed:
              type === "grade"
                ? { type, text }
                : { type: "percent", value: Number(value) },
            stars: Number(stars),
            counts: often,
          };
          if (goal)
            await request("/resources/" + goal.id, "PATCH", {
              version: goal.version,
              data,
            });
          else await request("/resources", "POST", { id, kind: "goal", data });
          onSaved();
        })
      }
    >
      {problem}
      <label>
        Goal
        <input
          autoFocus
          required
          maxLength={300}
          placeholder="Maths test"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <p className="muted">
        The goal’s name appears in Stars earned, where the whole family can see
        it.
      </p>
      <label>
        For
        <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Every child</option>
          {children.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <div className="form-grid">
        <label>
          Mark needed
          <select
            value={type}
            onChange={(e) => setType(e.target.value as Needed["type"])}
          >
            <option value="percent">Percentage</option>
            <option value="grade">Grade or level</option>
          </select>
        </label>
        {type === "percent" ? (
          <label>
            At least, in %
            <input
              required
              type="number"
              inputMode="decimal"
              min="0.01"
              max="100"
              step="0.01"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
        ) : (
          <label>
            Grade or level
            <input
              required
              maxLength={40}
              placeholder="A or higher"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
        )}
        <label>
          Stars
          <input
            required
            type="number"
            min="1"
            max="100"
            step="1"
            value={stars}
            onChange={(e) => setStars(e.target.value)}
          />
        </label>
        <label>
          Counts
          <select value={often} onChange={(e) => setOften(e.target.value)}>
            <option value="every">For every test</option>
            <option value="once">Once for each child</option>
          </select>
        </label>
      </div>
      {goal && (
        <p className="muted">
          Results already sent keep the mark and stars they were sent with.
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy ? "Saving…" : "Save goal"}
      </button>
    </Dialog>
  );
}

function ResultForm({
  result,
  goals,
  children,
  memberId,
  latestDay,
  onClose,
  onStale,
  onSaved,
}: {
  result?: Result;
  goals: Goal[];
  /** Whose result it can be: every child for an adult, or just this child. */
  children: Member[];
  memberId: string;
  /** Today for the household; a test cannot be later. */
  latestDay: string;
  onClose: () => void;
  onStale: (message: string) => void;
  onSaved: () => void;
}) {
  const { busy, problem, save } = useSaving(onStale),
    [id] = useState(uid),
    [member, setMember] = useState(result?.member_id || memberId),
    goalsFor = (id: string) =>
      goals.filter(
        (g) =>
          (!g.data.assignee || g.data.assignee === id) &&
          !g.earned_by.includes(id),
      ),
    possible = goalsFor(member),
    // Kept by id: the goals can reload while the camera is open.
    [chosen, setChosen] = useState(() => possible[0]?.id || ""),
    goal = possible.find((g) => g.id === chosen),
    needed = result?.needed || goal?.data.needed,
    [typed, setTyped] = useState(() => typedMark(result?.mark)),
    [testedOn, setTestedOn] = useState(result?.tested_on || latestDay),
    [note, setNote] = useState(result?.note || ""),
    // Undefined keeps the photo that is there; null removes it.
    [image, setImage] = useState<string | null | undefined>(),
    hasPhoto = image ? true : image === undefined && !!result?.has_photo,
    mark = needed && markFrom(typed, needed);
  return (
    <Dialog
      title={result ? "Edit result" : "Add a school result"}
      onClose={onClose}
      onSubmit={() =>
        void save(async () => {
          if (!mark) throw Error("Check the mark, and fill in every part.");
          const body = { mark, testedOn, note, image };
          if (result)
            await request("/achievements/" + result.id, "PATCH", {
              ...body,
              version: result.version,
            });
          else
            await request("/achievements", "POST", {
              ...body,
              id,
              goalId: chosen,
              memberId: member,
            });
          onSaved();
        })
      }
    >
      {problem}
      {result?.review_note && (
        <p>
          <strong>To change:</strong> {result.review_note}
        </p>
      )}
      {!result && children.length > 1 && (
        <label>
          Whose result
          <select
            value={member}
            onChange={(e) => {
              setMember(e.target.value);
              setChosen(goalsFor(e.target.value)[0]?.id || "");
            }}
          >
            {children.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {!result &&
        (possible.length ? (
          <label>
            Goal
            <select
              required
              value={goal?.id || ""}
              onChange={(e) => setChosen(e.target.value)}
            >
              {!goal && <option value="">Choose a goal</option>}
              {possible.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.data.title} · {neededText(g.data.needed)} · {g.data.stars}{" "}
                  ★
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="muted">There are no goals left for this child.</p>
        ))}
      {needed && (
        <>
          <MarkFields needed={needed} typed={typed} onChange={setTyped} />
          <label>
            Test date
            <input
              required
              type="date"
              max={latestDay}
              value={testedOn}
              onChange={(e) => setTestedOn(e.target.value)}
            />
          </label>
          <label>
            Note (optional)
            <textarea
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <label>
            {hasPhoto ? "Change photo" : "Photo of the paper (optional)"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={(e) => {
                const input = e.target,
                  file = input.files?.[0];
                if (file)
                  void save(async () => {
                    try {
                      setImage(await shrink(file));
                    } finally {
                      input.value = "";
                    }
                  });
              }}
            />
          </label>
          {hasPhoto && (
            <div className="result-photo">
              <img
                src={
                  image
                    ? "data:image/jpeg;base64," + image
                    : `/api/achievements/${result!.id}/photo`
                }
                alt="The school paper to send"
              />
              <button
                type="button"
                className="quiet"
                onClick={() => setImage(result?.has_photo ? null : undefined)}
              >
                Remove photo
              </button>
            </div>
          )}
          <p className="muted">
            Only the child and the adults here can see the mark and photo.
          </p>
          <button className="primary" disabled={busy || !needed}>
            {busy ? "Saving…" : "Send for review"}
          </button>
        </>
      )}
    </Dialog>
  );
}

function ResultDetails({
  result,
  state,
  onClose,
  onStale,
  onEdit,
  onSaved,
}: {
  result: Result;
  state: Bootstrap;
  onClose: () => void;
  onStale: (message: string) => void;
  onEdit: () => void;
  /** Whether the balance changed too. */
  onSaved: (stars: boolean) => void;
}) {
  const { busy, problem, save } = useSaving(onStale),
    me = state.me!,
    adult = me.role !== "child",
    name = (id: string | null) => state.members.find((m) => m.id === id)?.name,
    pending = ["waiting", "returned"].includes(result.status),
    reviewing =
      adult && result.status === "waiting" && result.member_id !== me.id,
    mayChange =
      pending &&
      (result.member_id === me.id || result.added_by !== result.member_id),
    [typed, setTyped] = useState(() => typedMark(result.mark)),
    [note, setNote] = useState(""),
    [photoFailed, setPhotoFailed] = useState(false),
    mark = markFrom(typed, result.needed),
    below = !!mark && reaches(mark, result.needed) === false,
    path = "/achievements/" + result.id,
    act = (action: "approve" | "return") =>
      void save(async () => {
        await request(path + "/review", "POST", {
          version: result.version,
          action,
          note,
          ...(action === "approve" ? { mark } : {}),
        });
        onSaved(action === "approve");
      }),
    fact = (label: string, value?: ReactNode) =>
      value ? (
        <div>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ) : null;
  return (
    <Dialog title={result.goal_title} onClose={onClose}>
      {problem}
      <dl className="result-facts">
        {fact("Child", name(result.member_id))}
        {fact("Mark", markText(result.mark))}
        {fact(
          "Corrected to",
          result.corrected_mark && markText(result.corrected_mark),
        )}
        {fact("Needed", neededText(result.needed))}
        {fact("Stars", result.stars + " ★")}
        {fact("Test date", day(result.tested_on))}
        {fact("Status", STATUS[result.status])}
        {fact("Reviewed by", name(result.reviewed_by))}
        {fact("Note", result.note)}
        {fact("From the adult", result.review_note)}
      </dl>
      {result.has_photo && (
        <div className="result-photo">
          {photoFailed ? (
            <p className="muted" role="status">
              The photo could not be loaded.
            </p>
          ) : (
            <a
              href={"/api" + path + "/photo"}
              target="_blank"
              rel="noreferrer"
              aria-label="Open the photo full size"
            >
              <img
                src={"/api" + path + "/photo"}
                alt={"School paper for " + result.goal_title}
                onError={() => setPhotoFailed(true)}
              />
            </a>
          )}
          {adult && (
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={async () => {
                if (
                  await ask({
                    title: "Delete this photo?",
                    body: "The mark and any stars stay. The photo cannot be brought back.",
                    action: "Delete photo",
                    danger: true,
                  })
                )
                  void save(async () => {
                    await request(path + "/photo", "DELETE", {});
                    onSaved(false);
                  });
              }}
            >
              Delete photo
            </button>
          )}
        </div>
      )}
      {reviewing && (
        <>
          <h3>Correct the mark if it is wrong</h3>
          <MarkFields
            needed={result.needed}
            typed={typed}
            onChange={setTyped}
          />
          {below && (
            <p className="muted" role="status">
              This mark is below the goal, so it cannot be approved.
            </p>
          )}
          <label>
            Message for {name(result.member_id) || "the child"}
            <textarea
              rows={2}
              maxLength={500}
              placeholder="Needed when you send it back"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="actions">
            <button
              type="button"
              disabled={busy || !note.trim()}
              onClick={() => act("return")}
            >
              Send back
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy || !mark || below}
              onClick={() => act("approve")}
            >
              Approve · {result.stars} ★
            </button>
          </div>
        </>
      )}
      {mayChange && (
        <div className="actions">
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={async () => {
              if (
                await ask({
                  title: "Withdraw this result?",
                  body: "It leaves the list, and its photo is deleted.",
                  action: "Withdraw",
                  danger: true,
                })
              )
                void save(async () => {
                  await request(path + "/withdraw", "POST", {
                    version: result.version,
                  });
                  onSaved(false);
                });
            }}
          >
            Withdraw
          </button>
          <button type="button" disabled={busy} onClick={onEdit}>
            Edit result
          </button>
        </div>
      )}
    </Dialog>
  );
}

/** School goals and results. Give it the filter as its key, like Rewards. */
export default function Achievements({
  state,
  filter,
  offline,
  onStars,
}: {
  state: Bootstrap;
  /** The chosen person's id, or "everyone". */
  filter: string;
  offline: boolean;
  onStars: () => void;
}) {
  const [page, setPage] = useState<ResultPage | null>(null),
    [failed, setFailed] = useState(false),
    [loading, setLoading] = useState(false),
    [notice, setNotice] = useState(""),
    // Counts reloads, so an answer that comes late cannot undo a newer one.
    latest = useRef(0),
    [open, setOpen] = useState<
      | { view: "goal"; goal?: Goal }
      | { view: "form"; result?: Result }
      | { view: "details"; result: Result }
      | null
    >(null),
    me = state.me!,
    adult = me.role !== "child",
    kids = state.members.filter((m) => m.role === "child"),
    member = filter === "everyone" ? "" : "member=" + filter;
  async function load(before?: string) {
    const turn = ++latest.current;
    setLoading(true);
    setFailed(false);
    try {
      const query = [member, before && "before=" + encodeURIComponent(before)]
          .filter(Boolean)
          .join("&"),
        next = await request<ResultPage>(
          "/achievements" + (query && "?" + query),
        );
      if (turn !== latest.current) return;
      setPage((old) => ({
        ...next,
        results:
          before && old
            ? [
                ...old.results,
                // A result reviewed meanwhile can turn up again further down.
                ...next.results.filter(
                  (r) => !old.results.some((o) => o.id === r.id),
                ),
              ]
            : next.results,
      }));
    } catch {
      if (turn === latest.current) setFailed(true);
    } finally {
      if (turn === latest.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (offline) return;
    void load();
    const again = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", again);
    return () => {
      latest.current++;
      document.removeEventListener("visibilitychange", again);
    };
  }, [offline, filter]);
  const stale = (message: string) => {
      setOpen(null);
      setNotice(message);
      void load();
    },
    show = (next: NonNullable<typeof open>) => {
      setNotice("");
      setOpen(next);
    },
    saved = (stars = false) => {
      setOpen(null);
      setNotice("");
      void load();
      if (stars) onStars();
    },
    goals = (page?.goals || []).filter(
      (g) =>
        !member ||
        !g.data.assignee ||
        g.data.assignee === filter ||
        !kids.length,
    ),
    // Adults add for any child; a child only for themselves.
    whose = adult ? kids : [me],
    first = whose.find((m) => m.id === filter) || whose[0],
    canAdd = !!page?.goals.length && !!first;
  return (
    <section className="panel module-card achievements">
      <div className="card-head">
        <h2>School achievements</h2>
        <span className="row-end">
          {adult && (
            <button
              disabled={offline || !page || !kids.length}
              onClick={() => show({ view: "goal" })}
            >
              Add goal
            </button>
          )}
          {canAdd && (
            <button
              className="primary"
              disabled={offline}
              onClick={() => show({ view: "form" })}
            >
              Add a school result
            </button>
          )}
        </span>
      </div>
      {notice && (
        <div className="error" role="alert">
          {notice}
        </div>
      )}
      {offline && <p className="muted">Reconnect to see school results.</p>}
      {!offline && !page && loading && (
        <p className="muted">Loading school results…</p>
      )}
      {!offline && page && (
        <>
          {goals.map((g) => (
            <div className="overview-row" key={g.id}>
              <span className="reward-name">
                <span className="emoji" aria-hidden="true">
                  {emojiFor({ kind: "goal", data: g.data })}
                </span>{" "}
                {g.data.title}
                <small>
                  {[
                    neededText(g.data.needed),
                    counts(g),
                    adult &&
                      (g.data.assignee
                        ? kids.find((k) => k.id === g.data.assignee)?.name
                        : "Every child"),
                    !adult && g.earned_by.includes(me.id) && "Done",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              <span className="row-end">
                <Pill>{g.data.stars} ★</Pill>
                {adult && (
                  <ItemMenu
                    title={g.data.title}
                    onEdit={() => show({ view: "goal", goal: g })}
                    onDelete={async () => {
                      if (
                        await ask({
                          title: `Delete “${g.data.title}”?`,
                          body: "Stars already earned stay, and waiting results can still be reviewed.",
                          action: "Delete",
                          danger: true,
                        })
                      )
                        request("/resources/" + g.id, "DELETE", {}).then(
                          () => saved(),
                          (e: Error) => stale(e.message),
                        );
                    }}
                  />
                )}
              </span>
            </div>
          ))}
          {!goals.length && (
            <p className="muted">
              {!adult
                ? "No school goals yet. Ask an adult to add one."
                : kids.length
                  ? "Add a goal, such as 90% in a maths test, and the stars it earns."
                  : "Add a child under Household first."}
            </p>
          )}
          {page.results.length > 0 && <h3>Results</h3>}
          {page.results.map((r) => {
            const who = state.members.find((m) => m.id === r.member_id),
              review = adult && r.status === "waiting" && r.member_id !== me.id;
            return (
              <div className="overview-row" key={r.id}>
                {adult && who && (
                  <span className="participant-faces">
                    <MemberAvatar member={who} />
                  </span>
                )}
                <span className="reward-name">
                  {r.goal_title}
                  <small>
                    {[
                      adult && who?.name,
                      markText(r.corrected_mark || r.mark),
                      day(r.tested_on),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                  {r.status === "returned" && <small>“{r.review_note}”</small>}
                </span>
                <span className="row-end">
                  <Pill>
                    {r.status === "approved"
                      ? `+${r.stars} ★`
                      : STATUS[r.status]}
                  </Pill>
                  <button
                    aria-label={`${review ? "Review" : "Open"} ${r.goal_title}${adult && who ? " for " + who.name : ""}`}
                    onClick={() => show({ view: "details", result: r })}
                  >
                    {review ? "Review" : "Open"}
                  </button>
                </span>
              </div>
            );
          })}
          {page.next && !failed && (
            <button
              className="quiet"
              aria-label="Show more school results"
              disabled={loading}
              onClick={() => void load(page.next!)}
            >
              {loading ? "Loading…" : "Show more"}
            </button>
          )}
        </>
      )}
      {!offline && failed && (
        <>
          <p className="muted" role="status">
            School results could not be loaded.
          </p>
          <button className="quiet" onClick={() => void load()}>
            Try again
          </button>
        </>
      )}
      {open?.view === "goal" && (
        <GoalForm
          goal={open.goal}
          children={kids}
          onClose={() => setOpen(null)}
          onStale={stale}
          onSaved={() => saved()}
        />
      )}
      {open?.view === "form" && (first || open.result) && (
        <ResultForm
          result={open.result}
          goals={page?.goals || []}
          children={whose}
          memberId={first?.id || ""}
          latestDay={today(state.household.settings.timezone)}
          onClose={() => setOpen(null)}
          onStale={stale}
          onSaved={() => saved()}
        />
      )}
      {open?.view === "details" && (
        <ResultDetails
          result={open.result}
          state={state}
          onClose={() => setOpen(null)}
          onStale={stale}
          onEdit={() => show({ view: "form", result: open.result })}
          onSaved={saved}
        />
      )}
    </section>
  );
}
