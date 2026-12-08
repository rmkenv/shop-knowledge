import { redirect } from "next/navigation";
import { currentUser, STAFF } from "@/lib/auth";

export default async function InterviewGuard({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!STAFF.includes(user.role)) redirect("/");
  return children;
}
