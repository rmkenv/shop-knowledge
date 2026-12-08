"use client";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { post } from "@/lib/fetch";

export default function Interview() {
  const { id } = useParams<{ id: string }>(); const router = useRouter();
  const [turns, setTurns] = useState<{ speaker: string; text: string }[]>([]);
  const [answer, setAnswer] = useState(""); const [heard, setHeard] = useState("");
  const [listening, setListening] = useState(false); const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  const rec = useRef<any>(null);
  const question = [...turns].reverse().find((t) => t.speaker === "interviewer")?.text;

  const speak = (t: string) => { try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(t)); } catch {} };
  // Browsers block speech until the person taps something, so the first question isn't read aloud automatically.
  useEffect(() => {
    fetch(`/api/interview?sessionId=${id}`).then((r) => r.json())
      .then((d) => d.turns ? setTurns(d.turns) : setErr("This interview wasn’t found. Start a new one from the home page."))
      .catch(() => setErr("The interview didn’t load. Check the connection and refresh."));
    return () => { rec.current?.abort?.(); try { speechSynthesis.cancel(); } catch {} };
  }, [id]);

  function toggleMic() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return setErr("Voice isn’t supported in this browser. Type the answer instead.");
    if (listening) { rec.current?.stop(); return; }
    const r = new SR(); r.continuous = true; r.interimResults = false; r.lang = "en-US";
    r.onresult = (e: any) => { const t = Array.from(e.results).slice(e.resultIndex).map((x: any) => x[0].transcript).join(" ");
      setAnswer((a) => (a ? a + " " : "") + t); setHeard((h) => (h ? h + " " : "") + t); };
    r.onerror = (e: any) => { setListening(false); if (e.error === "not-allowed") setErr("Microphone access is blocked. Allow it in the browser, or type the answer."); };
    r.onend = () => setListening(false); rec.current = r;
    try { speechSynthesis.cancel(); r.start(); setListening(true); setErr(""); } catch { setErr("The microphone didn’t start. Try again or type the answer."); }
  }

  async function send() {
    if (busy) return;
    if (!answer.trim()) return setErr("Record or type an answer first.");
    rec.current?.stop?.();
    setBusy("Thinking about the next question…"); setErr("");
    const { ok, data: d } = await post("/api/interview", { sessionId: id, answer, edited: heard !== "" && heard.trim() !== answer.trim() });
    setBusy("");
    if (!ok) return setErr("The answer didn’t save, and it’s still in the box. Send it again.");
    setTurns((t) => [...t, { speaker: "employee", text: answer }, { speaker: "interviewer", text: d.question }]);
    setAnswer(""); setHeard(""); speak(d.question);
  }

  async function finish() {
    if (busy) return;
    if (answer.trim()) return setErr("There’s an unsaved answer in the box. Save it first, or clear the box to finish.");
    setBusy("Writing draft procedures. This can take a minute…"); setErr("");
    const { ok, data } = await post("/api/sop", { sessionId: id });
    if (!ok) { setBusy(""); return setErr(data.error || "The procedures weren’t written. Try again."); }
    router.push(`/report/${id}`);
  }

  return (<>
    <div className="question" aria-live="polite">{question ?? "Loading the first question…"}</div>
    <button className={`mic ${listening ? "on" : ""}`} onClick={toggleMic} aria-pressed={listening}>{listening ? "Stop" : "Talk"}</button>
    <label htmlFor="a">Answer — fix any words the transcript got wrong</label>
    <textarea id="a" rows={5} value={answer} onChange={(e) => setAnswer(e.target.value)} />
    {err && <p className="err">{err}</p>}{busy && <p>{busy}</p>}
    <div className="row">
      <button onClick={send} disabled={!!busy}>Save answer</button>
      <button className="ghost" onClick={() => question && speak(question)}>Repeat question</button>
      <button className="ghost" onClick={finish} disabled={!!busy}>Finish and write procedures</button>
    </div>
    <div className="log">{turns.slice(0, -1).map((t, i) => <p key={i}><b>{t.speaker === "employee" ? "Answer" : "Q"}:</b> {t.text}</p>)}</div>
  </>);
}
