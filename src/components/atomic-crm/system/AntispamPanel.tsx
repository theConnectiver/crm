import { LearningSection } from "./LearningSection";
import { ListsSection } from "./ListsSection";
import { ThresholdsSection } from "./ThresholdsSection";

export const AntispamPanel = () => (
  <div className="flex flex-col gap-6">
    <ThresholdsSection />
    <ListsSection />
    <LearningSection />
  </div>
);
