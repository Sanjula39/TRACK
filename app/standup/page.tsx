import FeatureGate from "@/components/FeatureGate";
import StandupSearch from "@/components/StandupSearch";

export default function StandupPage() {
  return (
    <FeatureGate feature="standup">
      <StandupSearch />
    </FeatureGate>
  );
}
