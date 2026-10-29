import { redirect } from "next/navigation";
import { homeFor, requireSession } from "@/lib/auth";

export default async function AppIndex() {
  const s = await requireSession();
  if (s.profile.status === "suspended") redirect("/app/suspendido");
  redirect(homeFor(s.profile.role));
}
