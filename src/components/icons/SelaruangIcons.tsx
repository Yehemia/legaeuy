import type { SafetyLevel } from "../../ipc/types";

interface IconProps {
  size?: number;
  className?: string;
}

/**
 * Selaruang identity mark: two layered tilted glass lenses (DESIGN.md Section 1).
 */
export function SelaruangLogoMark({ size = 28, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="4"
        y="9"
        width="16"
        height="16"
        rx="4"
        transform="rotate(-10 4 9)"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeOpacity="0.6"
        strokeWidth="1.5"
      />
      <rect
        x="11"
        y="6"
        width="16"
        height="16"
        rx="4"
        transform="rotate(8 11 6)"
        fill="var(--accent-primary)"
        fillOpacity="0.28"
        stroke="var(--accent-primary)"
        strokeWidth="1.75"
      />
      <path
        d="M15 11.5L22.5 12.5"
        stroke="var(--accent-primary)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Three distinct geometric shapes for safety semantics (DESIGN.md Section 6):
 * - safeToDelete: shield with checkmark
 * - checkFirst: diamond with inspect exclamation/question cue
 * - locked: closed padlock
 */
export function SafetyStatusIcon({
  level,
  size = 14,
  className,
}: IconProps & { level: SafetyLevel }) {
  if (level === "safeToDelete") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <path
          d="M8 1.5L13.5 3.6V7.7C13.5 11.1 11.2 13.7 8 14.7C4.8 13.7 2.5 11.1 2.5 7.7V3.6L8 1.5Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M5.6 8.1L7.3 9.8L10.6 6.3"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (level === "checkFirst") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <path
          d="M8 1.5L14.5 8L8 14.5L1.5 8L8 1.5Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M6.8 6.4C6.9 5.7 7.4 5.3 8.1 5.3C8.8 5.3 9.3 5.8 9.3 6.4C9.3 7.1 8.7 7.4 8.2 7.8C8 8 7.9 8.2 7.9 8.7"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <circle cx="8" cy="10.9" r="0.85" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="3"
        y="7.2"
        width="10"
        height="7"
        rx="1.8"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M5.2 7.2V5.3C5.2 3.7 6.4 2.5 8 2.5C9.6 2.5 10.8 3.7 10.8 5.3V7.2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="8" cy="10.6" r="1" fill="currentColor" />
    </svg>
  );
}

export function OverviewIcon({ size = 20, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="2.5"
        y="3"
        width="15"
        height="5.5"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <rect
        x="2.5"
        y="11"
        width="6.5"
        height="6"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <rect
        x="11"
        y="11"
        width="6.5"
        height="6"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

export function JunkIcon({ size = 20, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M3.5 5.5H16.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M7.5 3.2H12.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M5.2 5.5L6.1 16C6.2 16.8 6.8 17.3 7.6 17.3H12.4C13.2 17.3 13.8 16.8 13.9 16L14.8 5.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M8.5 9V14M11.5 9V14"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function DuplicatesIcon({ size = 20, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="6.5"
        y="3"
        width="10"
        height="11.5"
        rx="1.8"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M4.5 6.5H3.8C3.1 6.5 2.5 7.1 2.5 7.8V15.7C2.5 16.4 3.1 17 3.8 17H11.5C12.2 17 12.8 16.4 12.8 15.7V14.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function LargeAppsIcon({ size = 20, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M3 5.5C3 4.6 3.7 4 4.5 4H8.4L10 6H15.5C16.3 6 17 6.7 17 7.5V14.5C17 15.3 16.3 16 15.5 16H4.5C3.7 16 3 15.3 3 14.5V5.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M6.5 12H13.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M6.5 9.4H10.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function HistoryIcon({ size = 20, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="10" cy="10" r="7.2" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M10 6V10.3L12.8 12"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SettingsIcon({ size = 20, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M3 6H17M3 14H17"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle
        cx="7"
        cy="6"
        r="2.2"
        fill="var(--bg-card)"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <circle
        cx="13"
        cy="14"
        r="2.2"
        fill="var(--bg-card)"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

export function SearchIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="7.2" cy="7.2" r="4.8" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M11 11L14 14"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function CloseIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M4 4L12 12M12 4L4 12"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ThemeModeIcon({
  isDark,
  size = 18,
  className,
}: IconProps & { isDark: boolean }) {
  if (isDark) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 18 18"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <circle cx="9" cy="9" r="3.4" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M9 2.2V3.8M9 14.2V15.8M2.2 9H3.8M14.2 9H15.8M4.2 4.2L5.3 5.3M12.7 12.7L13.8 13.8M13.8 4.2L12.7 5.3M5.3 12.7L4.2 13.8"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M14.8 11.4A6.2 6.2 0 0 1 6.6 3.2A6.5 6.5 0 1 0 14.8 11.4Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}
