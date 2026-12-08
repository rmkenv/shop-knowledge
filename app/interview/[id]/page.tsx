"use client";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { post } from "@/lib/fetch";

const MAX_CLIP = 4 * 1024 * 1024;

export default function Interview() {
  const { id } = useParams<{ id: string }>(); const router = useRouter();
  const [turns, setTurns] = useState<{ speaker: string; text: string }[]>([]);
  const [answer, setAnswer] = useState(""); const [heard, setHeard] = useState("");
  const [listening, setListening] = useState(false); const [busy, setBusy] = useState(""); const [err, setErr] = useState(""); const [note, setNote] = useState("");
  const rec = useRef<any>(null);
  const media = useRef<MediaRecorder | null>(null); const chunks = useRef<Blob[]>([]); const mime = useRef("audio/webm");
  const question = [...turns].reverse().find((t) => t.speaker === "interviewer")?.text;

  const speak = (t: string) => { try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(t)); } catch {} };
  // Browsers block speech until the person taps something, so the first question isn't read aloud automatically.
  useEffect(() => {
    fetch(`/api/interview?sessionId=${id}`).then(async (r) => {
      if (r.status === 401) { window.location.href = "/login"; return; }
      const d = await r.json();
      d.turns ? setTurns(d.turns) : setErr("This interview wasn’t found. Start a new one from the home page.");
    }).catch(() => setErr("The interview didn’t load. Check the connection and refresh."));
    return () => { rec.current?.abort?.(); try { media.current?.stop(); } catch {} try { speechSynthesis.cancel(); } catch {} };
  }, [id]);

  // Records the same mic the transcript comes from, so the original words can be checked later.
  async function startAudio() {
    try {
      if (!window.MediaRecorder) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const m = new MediaRecorder(stream); mime.current = m.mimeType || "audio/webm";
      m.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      m.onstop = () => stream.getTracks().forEach((t) => t.stop());
      m.start(2000); media.current = m;
    } catch { setNote("Audio isn’t being saved on this device. The transcript still is."); }
  }
  const stopAudio = () => new Promise<void>((res) => {
    const m = media.current;
    if (!m || m.state === "inactive") return res();
    m.addEventListener("stop", () => res(), { once: true }); m.stop();
  });

  function toggleMic() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return setErr("Voice isn’t supported in this browser. Type the answer instead.");
    if (listening) { rec.current?.stop(); stopAudio(); return; }
    const r = new SR(); r.continuous = true; r.interimResults = false; r.lang = "en-US";
    r.onresult = (e: any) => { const t = Array.from(e.results).slice(e.resultIndex).map((x: any) => x[0].transcript).join(" ");
      setAnswer((a) => (a ? a + " " : "") + t); setHeard((h) => (h ? h + " " : "") + t); };
    r.onerror = (e: any) => { setListening(false); if (e.error === "not-allowed") setErr("Microphone access is blocked. Allow it in the browser, or type the answer."); };
    r.onend = () => setListening(false); rec.current = r;
    try { speechSynthesis.cancel(); r.start(); setListening(true); setErr(""); startAudio(); } catch { setErr("The microphone didn’t start. Try again or type the answer."); }
  }

  async function send() {
    if (busy) return;
    if (!answer.trim()) return setErr("Record or type an answer first.");
    rec.current?.stop?.(); await stopAudio();
    setBusy("Thinking about the next question…"); setErr(""); setNote("");
    const { ok, data: d } = await post("/api/interview", { sessionId: id, answer, edited: heard !== "" && heard.trim() !== answer.trim() });
    setBusy("");
    if (!ok) return setErr("The answer didn’t save, and it’s still in the box. Send it again.");
    setTurns((t) => [...t, { speaker: "employee", text: answer }, { speaker: "interviewer", text: d.question }]);
    const clip = chunks.current.length ? new Blob(chunks.current, { type: mime.current }) : null; chunks.current = [];
    setAnswer(""); setHeard(""); speak(d.question);
    if (clip) {
      if (clip.size > MAX_CLIP) return setNote("That answer ran too long to save the audio. The transcript is saved.");
      fetch(`/api/audio?sessionId=${id}&turnId=${d.turnId}`, { method: "POST", headers: { "Content-Type": mime.current.split(";")[0] }, body: clip })
        .then((r) => setNote(r.ok ? "" : r.status === 501 ? "" : "The audio didn’t save. The transcript is saved."))
        .catch(() => setNote("The audio didn’t save. The transcript is saved."));
    }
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
    {err && <p className="err">{err}</p>}{note && <p className="src">{note}</p>}{busy && <p>{busy}</p>}
    <div className="row">
      <button onClick={send} disabled={!!busy}>Save answer</button>
      <button className="ghost" onClick={() => question && speak(question)}>Repeat question</button>
      <button className="ghost" onClick={finish} disabled={!!busy}>Finish and write procedures</button>
    </div>
    <div className="log">{turns.slice(0, -1).map((t, i) => <p key={i}><b>{t.speaker === "employee" ? "Answer" : "Q"}:</b> {t.text}</p>)}</div>
  </>);
}
