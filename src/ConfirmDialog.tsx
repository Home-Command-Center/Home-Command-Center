import { useEffect, useRef, useState } from "react";

type Question = {
  title: string;
  /** What happens next, when the title does not say it all. */
  body?: string;
  /** Names the action, such as "Delete"; never just "OK". */
  action: string;
  /** Something is lost: the button turns red. */
  danger?: boolean;
};
type Asked = Question & { answer: (yes: boolean) => void };
let show: ((q: Asked) => void) | null = null;

/** Asks before doing something, in the app's own dialog. */
export function ask(question: Question): Promise<boolean> {
  if (!show)
    return Promise.resolve(
      window.confirm([question.title, question.body].filter(Boolean).join(" ")),
    );
  return new Promise((answer) => show!({ ...question, answer }));
}

/** Shown once, by the app. Closing it any other way means no. */
export default function ConfirmDialog() {
  const [asked, setAsked] = useState<Asked | null>(null),
    current = useRef<Asked | null>(null),
    dialog = useRef<HTMLDialogElement>(null);
  function finish(yes: boolean) {
    current.current?.answer(yes);
    current.current = null;
    setAsked(null);
  }
  useEffect(() => {
    show = (q) => {
      current.current?.answer(false);
      current.current = q;
      setAsked(q);
    };
    return () => {
      show = null;
      // A wall screen can lock while a question is open.
      current.current?.answer(false);
      current.current = null;
    };
  }, []);
  useEffect(() => {
    const d = dialog.current;
    if (!asked || !d) return;
    d.showModal();
    return () => d.close();
  }, [asked]);
  if (!asked) return null;
  return (
    <dialog
      ref={dialog}
      className="item-details confirm-dialog"
      role="alertdialog"
      aria-labelledby="confirm-title"
      aria-describedby={asked.body ? "confirm-body" : undefined}
      onCancel={(e) => {
        e.preventDefault();
        finish(false);
      }}
      onClick={(e) => {
        if (e.target === dialog.current) finish(false);
      }}
    >
      <div className="details-body">
        <h2 id="confirm-title">{asked.title}</h2>
        {asked.body && <p id="confirm-body">{asked.body}</p>}
        <div className="actions">
          <button onClick={() => finish(false)}>Cancel</button>
          <button
            className={"primary" + (asked.danger ? " confirm-danger" : "")}
            onClick={() => finish(true)}
          >
            {asked.action}
          </button>
        </div>
      </div>
    </dialog>
  );
}
