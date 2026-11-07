import { redirect } from "next/navigation";

/** Sin premios trimestrales (reunión del 07/11/2026): solo queda la bolsa de premios de cada campaña. */
export default function AdminRankingPage() {
  redirect("/app/admin");
}
