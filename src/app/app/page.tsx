import { redirect } from "next/navigation";
import { homeFor, requireSession } from "@/lib/auth";

export default async function AppIndex() {
  const s = await requireSession();
  if (s.profile.status === "suspended" && !s.viewingAs) redirect("/auth/suspendida");
  redirect(homeFor(s.profile.role));
}
