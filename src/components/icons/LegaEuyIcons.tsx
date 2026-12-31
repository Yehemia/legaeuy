import type { SafetyLevel } from "../../ipc/types";

interface IconProps {
  size?: number;
  className?: string;
}

/**
 * LegaEuy brand mark matching src-tauri/icons/legaeuy-ikon.svg.
 */
export function LegaEuyLogoMark({ size = 30, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 114 114"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="6"
        y="6"
        width="102"
        height="102"
        rx="20.7"
        fill="#FFFFFF"
        stroke="rgba(15, 23, 42, 0.14)"
        strokeWidth="2"
      />
      <path
        d="M44.7644 21.5554L44.8873 21.5547C45.0004 21.7054 45.0052 21.9396 45.0071 22.1385C45.0346 24.9587 44.9777 27.7869 44.9925 30.6065L45.0042 57.3354L45.0046 61.9218C45.004 63.6314 44.7072 66.135 46.3129 67.2051C47.5301 68.0163 49.149 67.8153 50.5727 67.8097L54.8092 67.8035L68.7056 67.8035C71.1316 67.8032 73.5556 67.7854 75.9813 67.8255C78.4427 67.8663 79.9358 69.2972 81.8859 70.5381L85.9176 73.1411C86.6357 73.5959 88.1454 74.4013 88.6459 74.9646C88.7595 75.3967 88.4049 75.7184 88.0605 75.9126C85.7089 77.2381 83.3167 78.5297 80.9646 79.8534L64.4229 89.1437C63.0994 89.8683 61.7804 90.6015 60.4661 91.3426C59.6939 91.7705 58.9257 92.1959 58.1429 92.605C54.2866 94.6188 51.2147 92.0302 47.945 90.1433C43.0171 87.2719 38.1126 84.3599 33.2322 81.4059C32.2878 80.8342 31.3342 80.2776 30.3718 79.7375C29.6637 79.3345 28.7945 78.8702 28.1523 78.3931C27.2629 77.7188 26.5203 76.8655 25.9712 75.8859C25.2684 74.5895 24.8254 73.1641 24.6677 71.6926C24.5263 70.2739 24.5986 68.1849 24.5904 66.6878L24.5946 56.1241L24.601 44.237L24.5939 40.3664C24.5889 38.7428 24.4888 37.2048 24.9003 35.6352C25.6132 32.9153 27.6666 31.9766 29.8664 30.6748C31.0213 29.9913 32.217 29.2238 33.3826 28.5113L41.3788 23.6092C42.5342 22.9103 43.5716 22.225 44.7644 21.5554Z"
        fill="#172554"
      />
      <path
        d="M54.9163 15.8359C55.4638 15.9688 59.0332 18.3014 59.8202 18.7891C64.5214 21.679 69.2066 24.5955 73.8757 27.5386L82.1576 32.6966C83.6021 33.5948 85.0754 34.4831 86.4954 35.41C88.6144 36.7932 89.4168 39.5272 89.3528 41.9638C89.3182 43.277 89.3415 44.6267 89.3433 45.9387L89.3445 57.3668L89.3564 64.4026C89.3642 65.5127 89.4072 66.9484 89.3188 68.0746C89.3074 68.216 89.1304 68.3176 89.0108 68.3906C88.3705 68.0795 87.5238 67.4418 86.8799 67.0479C84.1349 65.3707 81.4373 63.5963 78.7165 61.8813L65.435 53.3361L59.8466 49.7617C58.7165 49.0445 57.5772 48.3425 56.4671 47.6031C54.1818 46.0811 54.4108 43.2861 54.4161 40.8616C54.4183 39.8739 54.4174 38.8823 54.4183 37.8936L54.4196 26.661L54.4164 19.3808C54.4133 18.4334 54.3784 17.2846 54.4372 16.3325C54.4498 16.1275 54.7408 15.9561 54.9163 15.8359Z"
        fill="#0D9488"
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
        d="M3 6H4.8M9.2 6H17M3 14H10.8M15.2 14H17"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle
        cx="7"
        cy="6"
        r="2.2"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <circle
        cx="13"
        cy="14"
        r="2.2"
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

export function SidebarToggleIcon({
  expanded,
  size = 18,
  className,
}: IconProps & { expanded: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="2.2"
        y="2.8"
        width="13.6"
        height="12.4"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M6.6 2.8V15.2"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d={expanded ? "M12.2 6.8L9.6 9L12.2 11.2" : "M10 6.8L12.6 9L10 11.2"}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FolderMapIcon({ size = 20, className }: IconProps) {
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
        width="8"
        height="14"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <rect
        x="12.5"
        y="3"
        width="5"
        height="7.5"
        rx="1.4"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <rect
        x="12.5"
        y="12.5"
        width="5"
        height="4.5"
        rx="1.2"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

export function FolderEntryIcon({ size = 16, className }: IconProps) {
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
        d="M2 4.3C2 3.6 2.6 3 3.3 3H6.3L7.6 4.5H12.7C13.4 4.5 14 5.1 14 5.8V11.7C14 12.4 13.4 13 12.7 13H3.3C2.6 13 2 12.4 2 11.7V4.3Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FileEntryIcon({ size = 16, className }: IconProps) {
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
        d="M4 2.2H9.3L12.5 5.4V12.5C12.5 13.2 11.9 13.8 11.2 13.8H4C3.3 13.8 2.7 13.2 2.7 12.5V3.5C2.7 2.8 3.3 2.2 4 2.2Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M9 2.4V5.6H12.2"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChevronRightIcon({ size = 16, className }: IconProps) {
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
        d="M6 3.5L10.5 8L6 12.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ArrowUpIcon({ size = 16, className }: IconProps) {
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
        d="M8 12.8V3.4M4 7.2L8 3.2L12 7.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ScanActionIcon({ size = 16, className }: IconProps) {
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
        d="M2.5 5.2V3.6C2.5 3 3 2.5 3.6 2.5H5.2M10.8 2.5H12.4C13 2.5 13.5 3 13.5 3.6V5.2M13.5 10.8V12.4C13.5 13 13 13.5 12.4 13.5H10.8M5.2 13.5H3.6C3 13.5 2.5 13 2.5 12.4V10.8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="8" cy="8" r="2.3" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function RefreshIcon({ size = 15, className }: IconProps) {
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
        d="M13.2 8A5.2 5.2 0 1 1 11.7 4.3L13.5 6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M13.5 2.8V6H10.3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SafetyDrawerIcon({ size = 15, className }: IconProps) {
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
        d="M8 1.8L13 3.7V7.6C13 10.8 10.9 13.3 8 14.3C5.1 13.3 3 10.8 3 7.6V3.7L8 1.8Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M6.1 7.9L7.4 9.2L10.1 6.4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
