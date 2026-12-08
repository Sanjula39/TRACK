import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Standup",
  description: "Search a person or ticket for standup and workload.",
};

export default function StandupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
