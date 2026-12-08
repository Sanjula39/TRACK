import type { Metadata } from "next";
import Connections from "@/components/Connections";
import { describeMe } from "@/lib/me";

export const metadata: Metadata = {
  title: "Connections",
  description: "Connect Jira, Azure DevOps, Teams and the AI standup summary.",
};

export default async function SetupPage() {
  return <Connections initial={await describeMe()} defaultOrg={process.env.AZURE_DEVOPS_ORG?.trim() ?? ""} />;
}
