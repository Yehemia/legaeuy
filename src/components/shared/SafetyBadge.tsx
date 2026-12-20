import { useI18n } from "../../i18n";
import type { SafetyLevel } from "../../ipc/types";
import { SafetyStatusIcon } from "../icons/LegaEuyIcons";

export interface SafetyBadgeProps {
  level: SafetyLevel;
  ruleCode?: string;
}

/**
 * 3-signal safety badge: color + distinct geometric icon + localized text label.
 */
export function SafetyBadge({ level, ruleCode }: SafetyBadgeProps) {
  const { formatSafetyLabel } = useI18n();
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
