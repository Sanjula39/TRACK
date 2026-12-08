import type { Metadata } from "next";
import FeatureGate from "@/components/FeatureGate";
import TodayBoard from "@/components/TodayBoard";

export const metadata: Metadata = {
  title: "Today",
  description: "Your own to-do list for the day.",
};

export default function TodayPage() {
  return (
    <FeatureGate feature="today">
      <TodayBoard />
    </FeatureGate>
  );
}
