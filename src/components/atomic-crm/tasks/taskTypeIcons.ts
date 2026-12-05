import {
  AtSign,
  Circle,
  Heart,
  Package,
  Phone,
  Presentation,
  Repeat2,
  UtensilsCrossed,
  Users,
  type LucideIcon,
} from "lucide-react";

// Descriptive glyphs of the task types (not actions: no tooltip, no button),
// so they live here and not in the action registry.
const TASK_TYPE_ICONS: Record<string, LucideIcon> = {
  email: AtSign,
  demo: Presentation,
  lunch: UtensilsCrossed,
  meeting: Users,
  "follow-up": Repeat2,
  "thank-you": Heart,
  ship: Package,
  call: Phone,
};

/** The icon of a task type; a plain circle for a type added in the settings. */
export const taskTypeIcon = (type: string): LucideIcon =>
  TASK_TYPE_ICONS[type] ?? Circle;
