import "./globals.css";
import Link from "next/link";
import { currentUser } from "@/lib/auth";
import { getOrg } from "@/lib/tenant";
import SignOut from "@/components/SignOut";
export const metadata = { title: "Shop Knowledge" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const org = await getOrg().catch(() => null);
  const user = await currentUser().catch(() => null);
  return (<html lang="en"><head>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&display=swap" />
  </head><body>
    {user && <nav className="nav" aria-label="Main">
      <b>{org?.name}</b>
      <Link href="/">Interviews</Link>
      {user.role !== "crew" && <Link href="/new">New interview</Link>}
      {user.role !== "crew" && <Link href="/assets">Assets</Link>}
      {user.role === "supervisor" && <Link href="/team">Team</Link>}
      {user.role === "supervisor" && <Link href="/audit">Activity</Link>}
      <span className="who"><Link href="/account">{user.name}</Link> <SignOut /></span>
    </nav>}
    {user?.role === "supervisor" && !user.mfa && !user.mustChange && <p className="notice">Supervisors approve procedures. <Link href="/account">Turn on two-step sign-in</Link> to protect that.</p>}
    {user?.mustChange && <p className="notice"><Link href="/account">Change your temporary password</Link> before you start.</p>}
    <main>{children}</main></body></html>);
}
