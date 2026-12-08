import { redirect } from "next/navigation";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const q = (await searchParams).q?.trim();
  if (q) redirect(`/standup?q=${encodeURIComponent(q)}`);
  redirect("/availability");
}
