import FeatureGate from "@/components/FeatureGate";
import AvailabilityBoard from "@/components/AvailabilityBoard";

export default function AvailabilityPage() {
  return (
    <FeatureGate feature="availability">
      <AvailabilityBoard />
    </FeatureGate>
  );
}
