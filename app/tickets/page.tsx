import FeatureGate from "@/components/FeatureGate";
import type { Metadata } from "next";
import TicketSearch from "@/components/TicketSearch";

export const metadata: Metadata = {
  title: "Ticket Search",
  description: "Find a Jira ticket by number and see its status and PRs.",
};

export default function TicketsPage() {
  return (
    <FeatureGate feature="tickets">
      <TicketSearch />
    </FeatureGate>
  );
}
