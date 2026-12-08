import FeatureGate from "@/components/FeatureGate";
import type { Metadata } from "next";
import PostPr from "@/components/PostPr";

export const metadata: Metadata = {
  title: "Post PR",
  description: "Ask for PR approval in Jira and Teams.",
};

export default function PostPrPage() {
  return (
    <FeatureGate feature="post-pr">
      <PostPr />
    </FeatureGate>
  );
}
