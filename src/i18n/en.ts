export const en = {
  common: {
    brandName: "LegaEuy",
    cancel: "Cancel",
    close: "Close",
    retry: "Retry Scan",
    chooseOtherLocation: "Choose Another Location",
    delete: "Delete",
    remove: "Remove",
    selectAll: "Select All",
    clearSelection: "Clear Selection",
    moveToRecycleBin: "Move to Recycle Bin",
    permanentDelete: "Permanent Delete...",
    openInExplorer: "Open in Explorer",
    openUninstallSettings: "Open Windows Uninstall Settings",
    items: (count: number) => `${count} item${count === 1 ? "" : "s"}`,
    copies: (count: number) => `${count} cop${count === 1 ? "y" : "ies"}`,
    groups: (count: number) => `${count} group${count === 1 ? "" : "s"}`,
    folders: (count: number) => `${count} folder${count === 1 ? "" : "s"}`,
    all: "All",
    name: "Name",
    size: "Size",
    status: "Status",
    safety: "Safety",
    select: "Select",
    share: "Share",
    open: "Open",
    modified: "Modified",
    location: "Location",
    rule: "Rule",
    app: "App",
    publisher: "Publisher",
    process: "Process",
    desktopOnlyDialog:
      "The native folder or file picker is only available when LegaEuy runs as a Windows desktop app.",
  },
  nav: {
    ariaLabel: "LegaEuy primary navigation",
    expandSidebar: "Expand navigation sidebar",
    collapseSidebar: "Collapse navigation sidebar",
    overview: { label: "Overview", shortLabel: "Home" },
    junk: { label: "Junk Files", shortLabel: "Junk" },
    duplicates: { label: "Duplicates", shortLabel: "Dupes" },
    largeAndApps: { label: "Large Files & Apps", shortLabel: "Large" },
    folderMap: { label: "Folder Map", shortLabel: "Map" },
    history: { label: "History", shortLabel: "History" },
    settings: { label: "Settings", shortLabel: "Settings" },
  },
  header: {
    searchPlaceholder: "Search files or apps",
    searchAriaLabel: "Search files or apps",
    clearSearchAriaLabel: "Clear search query",
    cancelScan: "Cancel Scan",
    openSafetyPanel: "Safety Panel",
    closeSafetyPanel: "Close safety panel",
    scanningBadge: "Scanning",
    modeQuick: "Quick Scan",
    modeCustom: "Custom Scan",
    modeDeep: "Deep Scan",
    compactCleanupAriaLabel: "Selected cleanup summary",
    selectedCountLabel: (count: number, size: string) =>
      `${count} selected (${size})`,
    noActiveScanScope: "Ready to scan",
    quickScope: "Quick Scan Areas",
  },
  safety: {
    panelAriaLabel: "Safety explanation panel",
    emptyTitle: "Pick an item to inspect",
    emptyBody:
      "Click any row or treemap tile to see where it comes from, which app owns it, and whether it is safe to delete.",
    labels: {
      safeToDelete: "Safe to Delete",
      checkFirst: "Check First",
      containsLocked: "Contains Locked",
      systemLocked: "System Locked",
      activeApp: "Active App",
    },
    metaPath: "Full path",
    metaSize: "Size on disk",
    metaModified: "Last modified",
    metaOwner: "Owning app",
    metaPublisher: "Publisher",
    metaProcess: "Linked process",
    metaRule: "Safety rule",
    cloudNotice:
      "This item sits inside a OneDrive synced folder. Deleting it locally may also remove it from your cloud storage.",
    adminNotice:
      "Removing this leftover folder inside Program Files will prompt Windows Administrator permission (UAC).",
    lockedNotice:
      "Locked to protect Windows or an active application. Use Windows Uninstall Settings if you want to remove the app.",
    devArtifactNotice:
      "This is a developer project folder (such as node_modules, target, or .venv). It is summarized cleanly so it does not flood Duplicate results.",
    containsLockedNotice:
      "This folder contains protected system or active app items. Open it in Folder Map to inspect cleanable subfolders individually.",
    browserCloseHint: (proc: string) =>
      `Close ${proc} first before cleaning this cache. If it stays open, LegaEuy will skip it safely.`,
    excludeFromScan: "Exclude from Scan",
    excludeSuccess:
      "Added to Exclusion List and removed from the current view.",
    excludeErrorFallback: "Failed to add path to the Exclusion List.",
    selectedSummaryTitle: "Selected for Cleanup",
    selectedSummaryEmpty:
      "Check items across Junk, Duplicates, Large Files, or Folder Map to clean them together.",
    selectedSummaryCount: (count: number) =>
      `${count} item${count === 1 ? "" : "s"} selected across tabs`,
    selectedRequiresAdmin:
      "Includes protected leftover folder (Windows will ask for UAC).",
    fullDuplicateWarning: (count: number) =>
      `${count} duplicate group${count === 1 ? "" : "s"} selected in full. You will confirm before deleting.`,
    permanentBtn: "Permanent Delete...",
    recycleBtn: "Move to Recycle Bin",
  },
  overview: {
    heroEyebrow: "Storage overview",
    heroTitleEmpty: "Free up space without guessing what is safe.",
    heroTitleScanned: (size: string) => `${size} ready to review and clean.`,
    heroSubtitleEmpty:
      "Run a Quick Scan to inspect Downloads, temp files, app caches, duplicates, and active programs safely on your PC.",
    heroSubtitleScanned: (durationSec: string, count: number) =>
      `Last scan finished in ${durationSec}s with ${count} findings ready for review.`,
    runQuickScan: "Run Quick Scan",
    chooseDriveOrFolder: "Choose Drive / Folder",
    rescanQuick: "Run Quick Scan Again",
    drivesHeading: "Local Drives",
    drivesEmpty: "No local drives detected yet.",
    driveUsedOfTotal: (used: string, total: string) =>
      `${used} used of ${total}`,
    driveAvailable: (avail: string) => `${avail} free`,
    driveRemovable: "Removable",
    driveScanButton: (mount: string) => `Scan ${mount}`,
    distributionHeading: "Storage Breakdown",
    distributionSubEmpty:
      "Run a scan to see how Junk, Duplicates, and Large Files compare on your drives.",
    distributionSubScanned:
      "Summary of findings from your latest scan session.",
    categoryJunk: "Junk & Caches",
    categoryDuplicates: "Duplicate Extras",
    categoryLarge: "Large Files & Apps",
    categoryFolderMap: "Folder Map",
    totalSafeReclaimable: "Estimated Safe Space",
    totalSafeNote:
      "Developer caches, duplicates, large files, and Folder Map items always stay unchecked until you choose them.",
    reviewChecklistHeading: "Quick Review",
    reviewOpen: "Review",
    quickErrorPrefix: "Scan failed:",
  },
  scanActivity: {
    phaseJunk: "Checking Junk & Cache Allowlists",
    phaseLargeAndApps: "Checking Downloads & Installed Apps",
    phaseScanningFiles: "Reading Files & Folders",
    phaseDuplicates: "Comparing Duplicates (BLAKE3)",
    phasePreparing: "Preparing Scan",
    durationLabel: (formatted: string) => `Elapsed ${formatted}`,
    etaCalculating: "Time left is estimated during duplicate matching",
    etaRemaining: (formatted: string) => `About ${formatted} left`,
    filesChecked: (count: string, rate: string) =>
      `${count} files inspected (${rate} files/s).`,
    readingPrefix: "Reading",
    cancelScan: "Cancel Scan",
    startingLabel: "Starting scan...",
  },
  junk: {
    title: "Junk Files & Caches",
    subtitle:
      "Only strict allowlisted temp, crash dump, shader, and app cache folders. Cookies, logins, sessions, and Firefox Roaming are never touched.",
    emptyNotScanned:
      "No active scan yet. Run a Quick Scan to check temp files, browser caches, and developer caches.",
    emptyClean: "No junk files were found in the scanned locations.",
    emptyFilter: "No junk items match this filter or search query.",
    tabs: {
      all: "All",
      browser: "Browsers",
      apps: "Daily Apps",
      system: "System & Temp",
      dev: "Dev Caches",
      other: "Other",
    },
    devNote:
      "Developer caches (npm, pnpm, Yarn, pip, Cargo, Gradle, NuGet) start unchecked so active projects are not disrupted.",
    selectSafeVisible: "Check Safe Visible",
    clearVisible: "Uncheck Visible",
    selectedInfo: (count: number, size: string) =>
      `${count} checked (${size})`,
    browserGuardNote: "Closes cleanly or skipped if app is running",
    itemKindFolder: "Cache folder",
    itemKindFile: "Temp file",
  },
  duplicates: {
    title: "Duplicate Files",
    subtitle:
      "Exact 100% content matches using 3-stage BLAKE3 verification. At least one original copy is kept per group by default.",
    emptyNotScanned:
      "No active scan yet. Run a Quick Scan or choose a folder to detect duplicate files.",
    emptyClean: "No duplicate files were found in the scanned locations.",
    emptyFilter: "No duplicate groups match your current search or filter.",
    selectAllExtras: "Select All Extra Copies",
    clearAllExtras: "Uncheck Extras",
    keepOriginal: "Keep (Original)",
    setAsOriginal: "Keep this copy",
    extraCopy: "Extra copy",
    allowDeleteAllGroup: "Allow deleting all copies in this group",
    allCopiesSelectedWarning:
      "All copies in this group are selected. You will be asked to confirm before deleting.",
    lastCopyProtected:
      "At least one original copy stays protected unless you unlock full deletion for this group.",
    reclaimableLabel: (size: string) => `Reclaimable: ${size}`,
    hashPrefix: (hash: string) => `BLAKE3: ${hash.slice(0, 12)}`,
    loadMoreGroups: (remaining: number) => `Show ${remaining} more groups`,
    showingGroups: (shown: number, total: number) =>
      `Showing ${shown} of ${total} groups`,
    cloudCopyBadge: "OneDrive",
    copyCount: (n: number) => `${n} identical copies`,
    filterAll: "All Groups",
    filterLocalOnly: "Local Only",
    filterCloudOnly: "Contains OneDrive",
  },
  largeAndApps: {
    title: "Large Files & Apps",
    subtitle:
      "Inspect large files, Downloads installers/archives, AppData folders, and active programs. Installed apps in Program Files and per-user Programs stay locked.",
    emptyNotScanned:
      "No active scan yet. Run a Quick Scan to find large files and installed apps.",
    emptyClean: "No large files or app leftovers met the current threshold.",
    emptyFilter: "No items match this filter or search query.",
    filterAll: "All",
    filterSafe: "Safe to Delete",
    filterCheck: "Check First",
    filterLocked: "Locked",
    sortSizeDesc: "Largest first",
    sortNameAsc: "Name A-Z",
    selectSafeOnly: "Check Safe Only",
  },
  folderMap: {
    title: "Folder Map",
    subtitle:
      "Inspect disk usage folder by folder. Click a row or tile for safety details, double-click or press Enter to open a folder.",
    emptyNotScanned:
      "No folder map yet. Run a Quick Scan or choose a drive/folder to trace what uses your space.",
    emptyFolder: "This folder is empty or all items were excluded.",
    emptySearch: "No entries in this folder match your search query.",
    loadErrorPrefix: "Failed to open folder:",
    loading: "Loading folder contents...",
    upButton: "Up",
    upAriaLabel: "Go to parent folder",
    breadcrumbAriaLabel: "Folder path breadcrumbs",
    sortSizeDesc: "Largest first",
    sortNameAsc: "Name A-Z",
    itemCountLabel: (count: string) => `${count} items`,
    devArtifactHint: "Dev project folder",
    syntheticHint: "Protected OS space",
    containsLockedHint: "Contains locked items",
    openFolderAria: (name: string) => `Open folder ${name}`,
    showMoreRows: (step: number, remaining: number) =>
      `Show ${Math.min(step, remaining)} more (${remaining} left)`,
    collapseRows: (step: number) => `Collapse to ${step}`,
    loadMorePage: (remaining: number) =>
      `Load more from disk (${remaining} left)`,
    showingRows: (shown: number, total: number) =>
      `Showing ${shown} of ${total} items`,
    treemapTitle: "Visual Folder Map",
    treemapHint: "Click a tile to select. Double-click a folder to open it.",
    treemapShow: "Show Map",
    treemapHide: "Hide Map",
    treemapOthersLabel: (count: number) => `Others (${count} items)`,
    treemapOthersHint: "Smaller items grouped together",
    treemapOpenHint: "Double-click to open",
    treemapOpenFolder: "Open Folder",
    treemapInspectDetails: "Inspect Details",
    treemapLegendSafe: "Safe to Delete",
    treemapLegendCheck: "Folder / Check First (2x click)",
    treemapLegendContainsLocked: "Contains Locked",
    treemapLegendLocked: "System / Active App",
    treemapLegendNote: "Colors distinguish folders. Icons and badges mark safety.",
  },
  history: {
    title: "Cleanup History",
    subtitle:
      "Compact local session summary kept in %LocalAppData%\\LegaEuy\\history.json without storing full file path lists.",
    sessionCount: (count: number, max: number) =>
      `${count} / ${max} sessions saved`,
    clearAll: "Clear All History",
    confirmClearAll: "Confirm Clear",
    clearSuccess: "All cleanup history has been cleared.",
    clearErrorFallback: "Failed to clear cleanup history.",
    emptyTitle: "No cleanup history yet",
    emptyBody:
      "Completed Recycle Bin or Permanent Delete sessions will appear here with per-category totals.",
    skippedCount: (count: number) => `${count} skipped`,
    itemsCleaned: (count: number) =>
      `${count} item${count === 1 ? "" : "s"} cleaned`,
    catJunk: "Junk",
    catDuplicate: "Duplicates",
    catLarge: "Large Files",
    catFolderMap: "Folder Map",
    legacyNote: "Legacy entry (no category breakdown)",
  },
  settings: {
    title: "Settings",
    languageHeading: "Language",
    languageSub:
      "Choose your preferred display language. Changes apply immediately without rescanning.",
    langEnTitle: "English (Default)",
    langEnDesc: "Use English across menus, safety notes, and reports.",
    langIdTitle: "Bahasa Indonesia",
    langIdDesc: "Gunakan Bahasa Indonesia di seluruh menu, panel keamanan, dan laporan.",
    themeHeading: "Appearance",
    themeSub:
      "Pick the surface that feels best for your workspace. Both themes meet WCAG AA contrast with action-only color.",
    themeDarkTitle: "Warm Espresso Night",
    themeDarkDesc:
      "Warm charcoal surfaces with clear sky-teal actions for low-light sessions.",
    themeLightTitle: "Warm Daylight (Default)",
    themeLightDesc:
      "Sunlit linen ground, crisp white cards, and cobalt-teal actions.",
    thresholdsHeading: "Scan Thresholds",
    thresholdsSub: "Changes apply to your next scan session.",
    minLargeLabel: "Minimum Large File size (MB)",
    minDupLabel: "Minimum Duplicate File size (KB)",
    saveThresholds: "Save Thresholds",
    thresholdsSaved: "Threshold settings saved locally.",
    thresholdsErrorFallback: "Failed to save settings to local storage.",
    excludeHeading: "Exclusion List",
    excludeSub:
      "Folders or files on this list are skipped during scanning and will never be deleted by LegaEuy. Changes apply fully on your next scan.",
    addFolder: "Add Folder",
    addFile: "Add File",
    pickFolderTitle: "Choose a folder to exclude from scanning",
    pickFileTitle: "Choose a file to exclude from scanning",
    excludeEmpty:
      'No folders or files are excluded yet. You can also click "Exclude from Scan" in the Safety Panel while inspecting an item.',
    removeExcludeAria: (path: string) => `Remove exclusion ${path}`,
    excludeAdded:
      "Path added to the Exclusion List and will apply fully on the next scan.",
    excludeRemoved: "Path removed from the Exclusion List.",
    excludeAddErrorFallback: "Failed to add path to the Exclusion List.",
    excludeRemoveErrorFallback: "Failed to remove path from the Exclusion List.",
  },
  modals: {
    confirmTitlePermanent: "Confirm Permanent Delete",
    confirmTitleRecycle: "Confirm Move to Recycle Bin",
    closeConfirmAria: "Close confirmation dialog",
    confirmLeadPrefix: "You are about to process",
    confirmLeadMid: "with a total size of",
    confirmLeadSuffix: "across these categories:",
    catJunk: "Junk Files",
    catDuplicate: "Duplicate Files",
    catLarge: "Large Files & Leftovers",
    catFolderMap: "Folder Map",
    permanentWarningStrong: "Permanent Deletion Warning:",
    permanentWarningBody:
      "Items deleted this way are removed directly from disk, bypass the Recycle Bin, and cannot be recovered.",
    recycleNote:
      "All items will be moved to the Windows Recycle Bin so you can restore them anytime.",
    threatenedDupTitle: (count: number) =>
      `Confirm Full Duplicate Group Deletion (${count} group${count === 1 ? "" : "s"}):`,
    threatenedDupBody:
      "Your current selection covers every copy in the following groups without leaving an original behind:",
    threatenedDupCheckbox: (count: number) =>
      `I understand and agree to delete all copies in the ${count} duplicate group${count === 1 ? "" : "s"} above.`,
    alreadyUnlockedTitle: "Full Duplicate Group Delete:",
    alreadyUnlockedBody: (count: number) =>
      `All copies in ${count} duplicate group${count === 1 ? "" : "s"} are selected for deletion with no original kept.`,
    adminNote:
      "This list includes leftover folders inside a protected area (such as Program Files). Windows will show an Administrator (UAC) prompt when running.",
    progressStatus: (processed: number, total: number, name: string) =>
      `Processing ${processed} of ${total}: ${name}`,
    processingBtn: "Processing...",
    submitPermanent: "Delete Permanently Now",
    submitRecycle: "Move to Recycle Bin",
    reportTitle: "Cleanup Summary",
    reportCloseAria: "Close cleanup summary",
    reportReclaimedLabel: "Space freed",
    reportModeLabel: "Method",
    reportSucceededLabel: (count: number) =>
      `${count} item${count === 1 ? "" : "s"} processed successfully`,
    reportSkippedHeading: (count: number) =>
      `Skipped items (${count})`,
    reportNoSkipped: "Every selected item was processed with no skipped items.",
    reportDoneBtn: "Done",
    targetTitle: "Choose Scan Target",
    targetCloseAria: "Close scan target dialog",
    targetSubtitle:
      "Run a deep scan on a local drive or inspect a specific folder.",
    targetDrivesHeading: "Scan a Local Drive (Deep Scan)",
    targetDriveMeta: (used: string, total: string, fs: string) =>
      `${used} / ${total} (${fs})`,
    targetCustomHeading: "Scan a Specific Folder",
    targetCustomPlaceholder: "Example: D:\\Projects or C:\\Users\\Name\\Videos",
    targetBrowseBtn: "Browse Folder",
    targetBrowseTitle: "Choose folder to scan",
    targetStartCustomBtn: "Scan This Folder",
    targetErrorEmpty: "Enter or browse to a folder path first.",
  },
  errors: {
    noActiveScanResult: "No active scan results available.",
    explorerFailed: "Failed to open File Explorer.",
    uninstallFailed: "Failed to open Windows Uninstall settings.",
    cleanupFailed: "Cleanup failed. Please review the skipped list or retry.",
    scanCancelled: "Scan was cancelled.",
  },
};

export type TranslationDict = typeof en;
