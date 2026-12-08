"use client";
import { post } from "@/lib/fetch";
export default function SignOut() {
  return <button className="ghost small" onClick={async () => { await post("/api/auth/logout", {}); window.location.href = "/login"; }}>Sign out</button>;
}
