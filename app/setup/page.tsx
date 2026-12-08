import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import SetupForm from "./SetupForm";
export const dynamic = "force-dynamic";

export default async function Setup() {
  const [{ n }] = await sql`select count(*)::int n from users`;
  if (n > 0) redirect("/login");
  return (<>
    <h1>Create the first supervisor</h1>
    <p className="lede">This account can approve procedures and add everyone else. The setup code is the AUTH_SECRET value from your Vercel environment variables.</p>
    <SetupForm />
  </>);
}
