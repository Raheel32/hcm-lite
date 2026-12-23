import { useEffect, useRef, useState } from "react";
import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { Alert, Button, Icon } from "./ui.jsx";
import { t, tx } from "../i18n/index.js";

// Questions the backend can really answer for each role
const STAFF_QUESTIONS = ["Who is on leave today?", "Who came late most often this month?", "How many employees are in each department?"];
const SUGGESTIONS = {
  admin: [...STAFF_QUESTIONS, "What did payroll cost last month?"],
  hr: [...STAFF_QUESTIONS, "How is attendance this month?"],
  employee: ["How many leave days do I have left?", "When is a check-in counted as late?", "How is my income tax worked out?"],
};

// What was looked up for an answer, in plain words
const SOURCES = {
  get_headcount: "headcount",
  get_attendance_summary: "attendance",
  get_late_comers: "late arrivals",
  get_leave_summary: "leave",
  get_payroll_summary: "finalized payroll",
  search_employees: "employee directory",
  get_my_leave_balance: "your leave balance",
};

const MAX_LENGTH = 1000;

// A button on every page and a panel beside it. The conversation lives here, so it survives closing the
// panel and changing pages. It is never stored: signing out or reloading the page clears it.
export default function Assistant() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState([]); // { id, question, answer?, sources?, label?, error? }
  const [busy, setBusy] = useState(false);
  const nextId = useRef(0);
  const thread = useRef(0); // goes up on "New chat", so a late answer to the old chat is dropped

  async function ask(question, retryId) {
    const id = retryId ?? (nextId.current += 1);
    const current = thread.current;
    // The server accepts the last 6 messages of up to 2000 characters: three answered questions
    const history = turns.filter((t) => t.answer).slice(-3).flatMap((t) => [
      { role: "user", content: t.question },
      { role: "assistant", content: t.answer.slice(0, 2000) },
    ]);
    setTurns((list) => [...list.filter((t) => t.id !== id), { id, question }]);
    setBusy(true);
    const finish = (result) => {
      if (thread.current !== current) return;
      setTurns((list) => list.map((t) => (t.id === id ? { ...t, ...result } : t)));
      setBusy(false);
    };
    try {
      const res = await api("/ai/chat", { method: "POST", body: { message: question, history } });
      finish({ answer: res.answer, label: res.label, sources: res.tools_used.map((name) => SOURCES[name]).filter(Boolean) });
    } catch (err) {
      finish({ error: err.message });
    }
  }

  function clear() {
    thread.current += 1;
    setTurns([]);
    setBusy(false);
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t("Open the AI assistant")} aria-haspopup="dialog"
        className="fixed bottom-4 end-4 z-20 flex items-center gap-2 rounded-full bg-ai p-3.5 text-title-sm text-white shadow-modal transition-colors hover:bg-on-secondary-fixed-variant sm:bottom-6 sm:end-6 sm:px-5 print:hidden">
        <Icon name="auto_awesome" filled className="text-[22px]" />
        <span className="hidden sm:inline">{t("AI assistant")}</span>
      </button>
      {open && <Panel turns={turns} busy={busy} onAsk={ask} onClear={clear} onClose={() => setOpen(false)} />}
    </>
  );
}

function Panel({ turns, busy, onAsk, onClear, onClose }) {
  const { role } = useAuth().user;
  const [text, setText] = useState("");
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const endRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    inputRef.current.focus();
    return () => dialog.close();
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [turns, busy]);

  function send(e) {
    e?.preventDefault();
    const question = text.trim();
    if (!question || busy) return;
    setText("");
    onAsk(question);
  }

  return (
    <dialog ref={dialogRef} aria-label={t("AI assistant")}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClose={() => { if (dialogRef.current && !dialogRef.current.open) onClose(); }}
      onClick={(e) => { if (e.target === dialogRef.current) onClose(); }} // a click beside the panel
      className="fixed inset-y-0 start-auto end-0 m-0 h-dvh max-h-none w-full max-w-md bg-surface p-0 text-on-surface shadow-modal backdrop:bg-inverse-surface/40">
      <div className="flex h-full flex-col">
        <header className="flex shrink-0 items-center gap-space-sm bg-ai px-space-md py-3 text-white">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/15"><Icon name="auto_awesome" filled className="text-[22px]" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-title-md">{t("AI assistant")}</h2>
            <p className="text-body-sm text-white/85">{t("Sees only what your role may see. It cannot change anything.")}</p>
          </div>
          {turns.length > 0 && <button type="button" onClick={() => { onClear(); inputRef.current.focus(); }} className="shrink-0 rounded-lg px-2 py-1.5 text-title-sm hover:bg-white/15">{t("New chat")}</button>}
          <button type="button" onClick={onClose} aria-label={t("Close")} className="shrink-0 rounded-lg p-1.5 hover:bg-white/15"><Icon name="close" className="text-[20px]" /></button>
        </header>

        <div className="flex-1 space-y-space-md overflow-y-auto p-space-md" role="log" aria-live="polite" aria-busy={busy}>
          {turns.length === 0 && (
            <div className="space-y-space-md">
              <p className="text-body-md text-on-surface-variant">{role === "employee" ? t("Ask about your leave or the company rules. English, Urdu and Roman Urdu all work.") : "Ask about people, attendance, leave, payroll or the company rules. English, Urdu and Roman Urdu all work."}</p>
              <ul className="space-y-space-sm">
                {SUGGESTIONS[role].map((q) => (
                  <li key={q}>
                    <button type="button" disabled={busy} onClick={() => onAsk(tx(q))} className="w-full rounded-lg border border-ai/25 bg-ai-tint px-space-md py-2.5 text-start text-title-sm text-on-secondary-fixed-variant hover:border-ai">{tx(q)}</button>
                  </li>
                ))}
              </ul>
              <p className="text-body-sm text-on-surface-variant">{t("Your question, and the company data needed to answer it, are sent to the AI service your company set up.")}</p>
            </div>
          )}
          {turns.map((turn, i) => (
            <div key={turn.id} className="space-y-space-sm">
              <p dir="auto" className="ms-auto w-fit max-w-[85%] whitespace-pre-line rounded-xl rounded-ee-sm bg-inverse-surface px-space-md py-2.5 text-body-md text-white [overflow-wrap:anywhere]">
                <span className="sr-only">{t("You: ")}</span>{turn.question}
              </p>
              {turn.answer && (
                <div dir="auto" className="w-fit max-w-[95%] rounded-xl rounded-es-sm border border-ai/20 bg-surface-container-lowest px-space-md py-3">
                  <Answer text={turn.answer} />
                  <p className="mt-2 text-body-sm text-on-surface-variant">
                    <span className="text-on-secondary-fixed-variant">{tx(turn.label)}</span>
                    {turn.sources?.length > 0 && <> · {t("Checked: {sources}", { sources: turn.sources.map(tx).join(", ") })}</>}
                  </p>
                </div>
              )}
              {turn.error && (
                <div className="space-y-space-sm">
                  <Alert>{turn.error}</Alert>
                  {i === turns.length - 1 && <Button variant="secondary" icon="refresh" disabled={busy} onClick={() => onAsk(turn.question, turn.id)}>Try again</Button>}
                </div>
              )}
              {!turn.answer && !turn.error && <p className="w-fit animate-pulse rounded-xl bg-ai-tint px-space-md py-2.5 text-body-md text-on-surface-variant motion-reduce:animate-none">{t("Looking it up…")}</p>}
            </div>
          ))}
          <div ref={endRef} />
        </div>

        <form onSubmit={send} className="shrink-0 border-t border-surface-container bg-surface-container-lowest p-space-md">
          <div className="flex items-end gap-space-sm">
            <label htmlFor="chat" className="sr-only">{t("Your question")}</label>
            <textarea id="chat" ref={inputRef} rows={2} value={text} maxLength={MAX_LENGTH} placeholder={t("Ask a question")}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) send(e); }}
              className="min-w-0 flex-1 resize-none rounded-lg border border-on-surface/15 px-3.5 py-2.5 text-body-lg outline-none focus:border-ai focus:ring-2 focus:ring-ai/25" />
            <Button variant="ai" disabled={busy || !text.trim()} className="disabled:opacity-50">Send</Button>
          </div>
          <p className="mt-2 text-body-sm text-on-surface-variant">{t("AI can be wrong. Check important numbers on their page.")}</p>
        </form>
      </div>
    </dialog>
  );
}

// Models often answer with **bold** and lists. Everything else stays plain text, so an answer can never add HTML or links.
function Answer({ text }) {
  const blocks = [];
  for (const line of text.split("\n")) {
    const item = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    const last = blocks.at(-1);
    if (item) {
      const type = /^\s*\d/.test(line) ? "ol" : "ul";
      if (last?.type === type) last.items.push(item[1]);
      else blocks.push({ type, items: [item[1]] });
    } else if (line.trim()) {
      blocks.push({ type: "p", text: line.replace(/^#+\s*/, "") });
    }
  }
  return (
    <div className="space-y-2 text-body-md text-on-surface [overflow-wrap:anywhere]">
      {blocks.map((b, i) => {
        if (b.type === "p") return <p key={i}><Bold text={b.text} /></p>;
        const List = b.type;
        return <List key={i} className={`space-y-1 ps-5 ${b.type === "ol" ? "list-decimal" : "list-disc"}`}>{b.items.map((t, j) => <li key={j}><Bold text={t} /></li>)}</List>;
      })}
    </div>
  );
}

function Bold({ text }) {
  return text.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
}
