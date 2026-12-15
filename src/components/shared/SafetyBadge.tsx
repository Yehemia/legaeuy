import type { SafetyLevel } from "../../ipc/types";
import { formatSafetyLabel } from "../../utils/format";
import { SafetyStatusIcon } from "../icons/SelaruangIcons";

export interface SafetyBadgeProps {
  level: SafetyLevel;
  ruleCode?: string;
}

/**
 * 3-signal safety badge: color + distinct geometric icon + Indonesian text label (DESIGN.md Section 6).
 */
export function SafetyBadge({ level, ruleCode }: SafetyBadgeProps) {
  const modifier =
    level === "safeToDelete"
      ? "safety-badge--safe"
      : level === "checkFirst"
        ? "safety-badge--check"
        : "safety-badge--locked";

  return (
    <span className={`safety-badge ${modifier}`}>
      <SafetyStatusIcon level={level} />
      {formatSafetyLabel(level, ruleCode)}
    </span>
  );
}
