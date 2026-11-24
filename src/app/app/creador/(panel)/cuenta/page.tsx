import { isAppRequest } from "@/lib/in-app";
import { CreatorAccountView } from "./AccountView";

export const metadata = { title: "Mi cuenta" };

export default async function CreatorAccount({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  return <CreatorAccountView searchParams={searchParams} mode={(await isAppRequest()) ? "app-menu" : "web"} />;
}
