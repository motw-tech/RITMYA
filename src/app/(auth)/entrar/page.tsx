import type { Metadata } from "next";
import { LoginForm } from "./LoginForm";
import { getAuthContent } from "@/lib/config";

export const metadata: Metadata = { title: "Entrar" };

export default async function EntrarPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const auth = await getAuthContent();
  return <LoginForm next={next} providers={auth.providers} />;
}
