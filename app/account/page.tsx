import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import PasswordForm from "./PasswordForm";
import MfaPanel from "./MfaPanel";
export const dynamic = "force-dynamic";

export default async function Account() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return (<>
    <h1>Your account</h1>
    <p className="lede">Signed in as {user.name} ({user.role}).</p>
    <h2>Change password</h2>
    <PasswordForm />
    <h2>Two-step sign-in</h2>
    <MfaPanel enabled={user.mfa} />
  </>);
}
