import "./globals.css";
import Link from "next/link";
import { currentUser } from "@/lib/auth";
import SignOut from "@/components/SignOut";
export const metadata = { title: "Shop Knowledge" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser().catch(() => null);
  return (<html lang="en"><head>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&display=swap" />
  </head><body>
    {user && <nav className="nav" aria-label="Main">
      <Link href="/">Interviews</Link>
      {user.role !== "crew" && <Link href="/new">New interview</Link>}
      {user.role === "supervisor" && <Link href="/team">Team</Link>}
      <span className="who">{user.name} <SignOut /></span>
    </nav>}
    <main>{children}</main></body></html>);
}
