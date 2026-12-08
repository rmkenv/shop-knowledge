import { redirect } from "next/navigation";
import { withOrg } from "@/lib/db";
import { getOrg } from "@/lib/tenant";
import { notFound } from "next/navigation";
import SetupForm from "./SetupForm";
export const dynamic = "force-dynamic";

export default async function Setup() {
  const org = await getOrg();
  if (!org || org.status !== "active") notFound();
  const [{ n }] = await withOrg(org.id, (db) => db`select count(*)::int n from users`);
  if (n > 0) redirect("/login");
  return (<>
    <h1>Create the first supervisor</h1>
    <p className="lede">This account can approve procedures and add everyone else. The setup code is the AUTH_SECRET value from your Vercel environment variables.</p>
    <SetupForm />
  </>);
}
