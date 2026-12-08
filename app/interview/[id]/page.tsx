"use client";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { post } from "@/lib/fetch";

const MAX_CLIP = 4 * 1024 * 1024;
const MAX_SECONDS = 8 * 60; // at 24 kbps, about 1.5 MB: well under the upload limit
type Clip = { blob: Blob; type: string };

export default function Interview() {
  const { id } = useParams<{ id: string }>(); const router = useRouter();
  const [turns, setTurns] = useState<{ speaker: string; text: string }[]>([]);
  const [answer, setAnswer] = useState(""); const [heard, setHeard] = useState("");
  const [server, setServer] = useState(false);
  const [listening, setListening] = useState(false); const [busy, setBusy] = useState(""); const [err, setErr] = useState(""); const [note, setNote] = useState("");
  const rec = useRef<any>(null);
  const media = useRef<MediaRecorder | null>(null); const chunks = useRef<Blob[]>([]); const clips = useRef<Clip[]>([]);
  const timer = useRef<any>(null); const pending = useRef<Promise<void>>(Promise.resolve());
  const question = [...turns].reverse().find((t) => t.speaker === "interviewer")?.text;

  const speak = (t: string) => { try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(t)); } catch {} };
  // Browsers block speech until the person taps something, so the first question isn't read aloud automatically.
  useEffect(() => {
    fetch(`/api/interview?sessionId=${id}`).then(async (r) => {
      if (r.status === 401) { window.location.href = "/login"; return; }
      const d = await r.json();
      if (d.turns) { setTurns(d.turns); setServer(!!d.features?.transcribe); } else setErr("This interview wasn’t found. Start a new one from the home page.");
    }).catch(() => setErr("The interview didn’t load. Check the connection and refresh."));
    return () => { clearTimeout(timer.current); rec.current?.abort?.(); try { media.current?.stop(); } catch {} try { speechSynthesis.cancel(); } catch {} };
  }, [id]);

  // One recording per press of Talk. The finished clip is kept for the supervisor to replay, and in server mode it is also transcribed.
  async function startAudio() {
    try {
      if (!window.MediaRecorder) return false;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const m = new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
      const type = (m.mimeType || "audio/webm").split(";")[0]; chunks.current = [];
      m.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      m.onstop = () => {
        clearTimeout(timer.current); stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks.current, { type }); chunks.current = [];
        if (!blob.size) return;
        clips.current.push({ blob, type });
        if (server) pending.current = pending.current.then(() => transcribe(blob, type));
      };
      m.start(2000); media.current = m;
      timer.current = setTimeout(() => { if (m.state !== "inactive") { m.stop(); rec.current?.stop?.(); setListening(false); setNote("Stopped at 8 minutes. Press Talk to keep going."); } }, MAX_SECONDS * 1000);
      return true;
    } catch { setNote(server ? "" : "Audio isn’t being saved on this device. The transcript still is."); return false; }
  }
  async function transcribe(blob: Blob, type: string) {
    if (blob.size > MAX_CLIP) { setNote("That recording was too long to transcribe. Type what was said, or record shorter answers."); return; }
    setBusy("Transcribing…");
    try {
      const r = await fetch(`/api/transcribe?sessionId=${id}`, { method: "POST", headers: { "Content-Type": type }, body: blob });
      if (r.status === 401) { window.location.href = "/login"; return; }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) setNote(d.error || "That clip wasn’t transcribed. Type what was said.");
      else if (d.text) { setAnswer((a) => (a ? a + " " : "") + d.text); setHeard((h) => (h ? h + " " : "") + d.text); setNote(""); }
      else setNote("Nothing was heard in that clip.");
    } catch { setNote("No connection. Type what was said, or try again."); }
    setBusy("");
  }
  const stopAudio = () => new Promise<void>((res) => {
    const m = media.current;
    if (!m || m.state === "inactive") return res();
    m.addEventListener("stop", () => res(), { once: true }); m.stop();
  });

  async function toggleMic() {
    if (listening) { rec.current?.stop?.(); setListening(false); await stopAudio(); return; }
    setErr(""); setNote("");
    try { speechSynthesis.cancel(); } catch {}
    if (server) {
      if (!(await startAudio())) return setErr("The microphone didn’t start. Allow it in the browser, or type the answer.");
      setListening(true); return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return setErr("Voice isn’t supported in this browser. Type the answer instead.");
    const r = new SR(); r.continuous = true; r.interimResults = false; r.lang = "en-US";
    r.onresult = (e: any) => { const t = Array.from(e.results).slice(e.resultIndex).map((x: any) => x[0].transcript).join(" ");
      setAnswer((a) => (a ? a + " " : "") + t); setHeard((h) => (h ? h + " " : "") + t); };
    r.onerror = (e: any) => { setListening(false); if (e.error === "not-allowed") setErr("Microphone access is blocked. Allow it in the browser, or type the answer."); };
    r.onend = () => setListening(false); rec.current = r;
    try { r.start(); setListening(true); startAudio(); } catch { setErr("The microphone didn’t start. Try again or type the answer."); }
  }

  async function send() {
    if (busy) return;
    if (listening) { rec.current?.stop?.(); setListening(false); await stopAudio(); await pending.current; }
    if (!answer.trim()) return setErr("Record or type an answer first.");
    setBusy("Thinking about the next question…"); setErr(""); setNote("");
    const { ok, data: d } = await post("/api/interview", { sessionId: id, answer, edited: heard !== "" && heard.trim() !== answer.trim() });
    setBusy("");
    if (!ok) return setErr(d.error || "The answer didn’t save, and it’s still in the box. Send it again.");
    setTurns((t) => [...t, { speaker: "employee", text: answer }, { speaker: "interviewer", text: d.question }]);
    const saved = clips.current; clips.current = [];
    setAnswer(""); setHeard(""); speak(d.question);
    // Upload each clip in order; a failure never affects the saved transcript.
    (async () => {
      for (let i = 0; i < saved.length; i++) {
        const c = saved[i];
        if (c.blob.size > MAX_CLIP) { setNote("One recording was too long to save as audio. The transcript is saved."); continue; }
        try {
          const r = await fetch(`/api/audio?sessionId=${id}&turnId=${d.turnId}&seq=${i}`, { method: "POST", headers: { "Content-Type": c.type }, body: c.blob });
          if (!r.ok && r.status !== 501) setNote("Some audio didn’t save. The transcript is saved.");
          if (r.status === 501) break;
        } catch { setNote("Some audio didn’t save. The transcript is saved."); }
      }
    })();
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
