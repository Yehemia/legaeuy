# Stage 2: Ignore List & History Category Breakdown Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a user-managed Ignore / Exclude List (skipped during scanning and hard-rejected in backend cleaner) plus lean per-category cleanup history breakdowns and a clear-history control.

**Architecture:** Persist `excluded_paths` inside `UserSettings` (`settings.json`) and `category_breakdown` inside `CleanupHistoryEntry` (`history.json`) with `#[serde(default)]` for backwards compatibility with existing JSON files. Enforce exclusions deterministically across `scanner/junk.rs`, `scanner/mod.rs`, and Gate 2 of `cleaner/mod.rs` using `NormalizedRoots` / `is_path_under_root` segment-boundary matching. Expose management via `SafetyPanel`, `SettingsView` (native Tauri dialog picker), and `HistoryView` (category chips + two-step clear confirmation).

**Tech Stack:** Rust, Tauri v2, Serde, `@tauri-apps/plugin-dialog`, React 18, TypeScript 5, Vite 6, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-20-ignore-list-and-history-breakdown-design.md`

## Global Constraints

- Follow all 5 data safety invariants in `AGENTS.md`: user exclusions only ever skip or block more paths, never loosen system/app/cookie protections.
- Zero em dashes (`U+2014`) in UI copy, error messages, comments, docs, and commit messages (`R-02`).
- Backwards-compatible JSON serialization: existing `settings.json` without `excludedPaths` and `history.json` without `categoryBreakdown` must deserialize without error.
- Keep `learn/` local and uncommitted; add a sequential Indonesian Rust learning note for new/changed Rust logic (`AGENTS.md` Section 5).
- Follow `DESIGN.md` v2.0: solid matte surfaces, zero `backdrop-filter: blur`, WCAG AA contrast (`R-25`), minimum `44px` interactive targets (`R-03`/`R-39`), keyboard navigation (`R-32`), complete empty/error states (`R-27`).
- Commit format: `<type>: <short plain-English summary>` (imperative, lowercase, no scope parentheses).
- PowerShell 5.1 shell: never use `&&`/`||`; chain with `;` and check `$LASTEXITCODE`.
- Do not modify `src-tauri/Cargo.toml`.

## Review Focus

1. Bare drive roots (`C:\`, `D:/`, `\\?\C:\`) passed into `excluded_paths` must be rejected by `sanitize_excluded_paths` so users cannot accidentally disable scanning an entire drive.
2. Sibling prefix paths (`C:\Users\Demo\Skripsi` vs `C:\Users\Demo\SkripsiFinal`) must never collide during scanner or Gate 2 exclusion matching.
3. Single-file exclusions (not only folders) must be skipped by `scanner/mod.rs` and `scanner/junk.rs` even though `WalkOptions.excluded_roots` only prunes directories on descent.
4. Adding an exclusion from `SafetyPanel` after a scan completes must immediately prune that item (and descendants) from the active scan UI and still be blocked by Gate 2 if cleanup is invoked without rescanning.
5. Old `history.json` entries without `categoryBreakdown` must render normally without empty chips or crashes, and `clear_cleanup_history` must require two-step confirmation in `HistoryView` before wiping.

---

### Task 1: Models, LocalStore Backwards Compatibility, and `sanitize_excluded_paths`

**Files:**
- Modify: `src-tauri/src/models.rs`
- Modify: `src-tauri/src/storage/local_store.rs`
- Modify: `src-tauri/src/commands.rs`
- Modify: `src-tauri/src/lib.rs`

**Interfaces:**
- Produces:
  - `SkipReasonCode::ExcludedByUser`
  - `HistoryCategoryBreakdown { junk_bytes: u64, junk_count: usize, duplicate_bytes: u64, duplicate_count: usize, large_and_apps_bytes: u64, large_and_apps_count: usize, folder_map_bytes: u64, folder_map_count: usize }` (`#[serde(rename_all = "camelCase")]`, `Default`)
  - `UserSettings.excluded_paths: Vec<String>` (`#[serde(default)]`)
  - `CleanupHistoryEntry.category_breakdown: HistoryCategoryBreakdown` (`#[serde(default)]`)
  - `DeleteBatchResult.category_breakdown: HistoryCategoryBreakdown` (`#[serde(default)]`)
  - `LocalStore::clear_history(&self) -> Result<(), StoreError>`
  - `pub fn sanitize_excluded_paths(raw: &[String]) -> Result<Vec<String>, String>`
  - `#[tauri::command] pub fn clear_cleanup_history(state: State<'_, AppState>) -> Result<(), String>`

- [ ] **Step 1: Write failing tests** in `src-tauri/src/models.rs`, `src-tauri/src/storage/local_store.rs`, and `src-tauri/src/commands.rs`:
  - Legacy `settings.json` JSON string without `excludedPaths` deserializes with `excluded_paths == vec![]`.
  - Legacy `history.json` JSON string without `categoryBreakdown` deserializes with `HistoryCategoryBreakdown::default()`.
  - `clear_history` writes `[]` atomically with zero leftover `.tmp` files and `load_history` returns empty vec.
  - `sanitize_excluded_paths` trims whitespace, normalizes `/` to `\`, strips `\\?\` and trailing `\` (except root check), deduplicates case-insensitively, and rejects bare drive roots (`C:\`, `d:/`, `\\?\C:\`).

- [ ] **Step 2: Run tests to verify failure**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml models::tests local_store::tests commands::tests`
  Expected: FAIL due to missing fields/functions.

- [ ] **Step 3: Implement changes**
  - Update `src-tauri/src/models.rs` with `ExcludedByUser`, `HistoryCategoryBreakdown`, `#[serde(default)]` fields on `UserSettings`, `CleanupHistoryEntry`, and `DeleteBatchResult`.
  - Add `clear_history` in `src-tauri/src/storage/local_store.rs` using `write_json_atomic(&path, &Vec::<CleanupHistoryEntry>::new())`.
  - Add `sanitize_excluded_paths` in `src-tauri/src/commands.rs`, call it in `update_settings`, add `clear_cleanup_history` command, and register it in `src-tauri/src/lib.rs`.
  - Update existing `UserSettings` / `CleanupHistoryEntry` / `DeleteBatchResult` struct literals across `src-tauri/src/` only where required by compiler (`..Default::default()` or explicit new fields).

- [ ] **Step 4: Run tests to verify pass**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml`
  Expected: PASS (all existing + new tests green).

- [ ] **Step 5: Commit**
  ```bash
  git add src-tauri/src/models.rs src-tauri/src/storage/local_store.rs src-tauri/src/commands.rs src-tauri/src/lib.rs
  git commit -m "feat: add excluded paths, history category breakdown, and clear history IPC"
  ```

---

### Task 2: Enforce User Exclusions in Scanner (`junk.rs`, `mod.rs`)

**Files:**
- Modify: `src-tauri/src/scanner/junk.rs`
- Modify: `src-tauri/src/scanner/mod.rs`
- Modify: `src-tauri/src/scanner/scanner_tests.rs`
- Modify: `src-tauri/src/commands.rs` (pass loaded `excluded_paths` from `store.load_settings()` into `start_scan`)

**Interfaces:**
- Consumes: `NormalizedRoots::from_paths` (`src-tauri/src/scanner/walker.rs`), `UserSettings.excluded_paths`.
- Produces:
  - `pub fn scan_junk_with_exclusions<F>(env: &ClassificationEnv, app_index: &AppIndex, options: JunkScanOptions, user_excluded_roots: &[PathBuf], cancel_token: &AtomicBool, on_progress: F) -> Vec<ScanItem>`
  - `scan_junk` delegates to `scan_junk_with_exclusions(..., &[], ...)`.
  - `pub fn execute_scan_with_tree_and_exclusions<F>(..., user_excluded_roots: &[PathBuf], ...) -> Result<Option<ScanOutcome>, String>`
  - `execute_scan_with_tree` delegates to `execute_scan_with_tree_and_exclusions(..., &[], ...)`.

- [ ] **Step 1: Write failing tests** in `src-tauri/src/scanner/scanner_tests.rs`:
  - `scan_junk_with_exclusions` skips an excluded parent cache folder and an excluded single Temp file while keeping sibling non-excluded items.
  - `execute_scan_with_tree_and_exclusions` in `CustomFolder` mode skips an excluded subfolder, skips an excluded single file (both large and duplicate candidates), and does NOT exclude a sibling folder sharing the same prefix (`Skripsi` vs `SkripsiFinal`).

- [ ] **Step 2: Run tests to verify failure**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml scanner::tests`
  Expected: FAIL due to missing functions.

- [ ] **Step 3: Implement scanner exclusion filtering**
  - In `src-tauri/src/scanner/junk.rs`: build `NormalizedRoots::from_paths(user_excluded_roots)` once and skip matching parent cache dirs, shader/dev cache child dirs, crashdumps, and Temp entries (both folders and single files).
  - In `src-tauri/src/scanner/mod.rs`:
    - Thread `user_excluded_roots: &[PathBuf]` through `execute_scan_with_tree_and_exclusions`, `collect_quick_appdata_tree_sections`, `collect_walk_findings`, `inspect_program_files_dirs`, and `quick_scan_user_roots`.
    - Merge `user_excluded_roots` into `WalkOptions.excluded_roots` so ignored folders are never entered.
    - Filter single files emitted by `walk_safe_parallel` (and `tree_entries_out`) when `user_excluded.contains_path(&entry_path)` so excluded single files disappear from `large_and_app_items`, `dup_candidates`, and `FolderTreeStore`.
    - In `commands.rs::start_scan`, load `excluded_paths` from `state.store.load_settings().unwrap_or_default().excluded_paths` (sanitized to `Vec<PathBuf>`) and call `execute_scan_with_tree_and_exclusions`.

- [ ] **Step 4: Run tests and clippy**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml; if ($LASTEXITCODE -eq 0) { cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings }`
  Expected: PASS, zero warnings.

- [ ] **Step 5: Commit**
  ```bash
  git add src-tauri/src/scanner/junk.rs src-tauri/src/scanner/mod.rs src-tauri/src/scanner/scanner_tests.rs src-tauri/src/commands.rs
  git commit -m "feat: skip user excluded folders and files during scanning"
  ```

---

### Task 3: Gate 2 User Exclusion Guard & Category Breakdown in Cleaner

**Files:**
- Modify: `src-tauri/src/cleaner/mod.rs`
- Modify: `src-tauri/src/cleaner/cleaner_tests.rs`
- Modify: `src-tauri/src/commands.rs` (load `excluded_paths` inside `execute_cleanup` and persist `category_breakdown` into `CleanupHistoryEntry`)

**Interfaces:**
- Consumes: `SkipReasonCode::ExcludedByUser`, `HistoryCategoryBreakdown`, `NormalizedRoots`.
- Produces:
  - `pub fn execute_guarded_cleanup_with_exclusions<B, F>(request, session, env, app_index, running_processes, user_excluded_roots: &[PathBuf], backend, on_progress) -> Result<CleanupExecutionOutcome, String>`
  - `execute_guarded_cleanup` delegates to `execute_guarded_cleanup_with_exclusions(..., &[], ...)`.

- [ ] **Step 1: Write failing tests** in `src-tauri/src/cleaner/cleaner_tests.rs`:
  - Gate 2 skips a target matching an excluded folder, a descendant file inside an excluded folder, and an excluded single file with `SkipReasonCode::ExcludedByUser`, while allowing a sibling path with a shared prefix (`SkripsiFinal`) to succeed.
  - Succeeding cleanup across `Junk`, `Duplicate`, `LargeAndApps`, and `FolderMap` populates `batch_result.category_breakdown` accurately (both bytes and item counts).
  - Note: skipped items are excluded from `category_breakdown`.

- [ ] **Step 2: Run tests to verify failure**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml cleaner::tests`
  Expected: FAIL due to missing function and unpopulated breakdown.

- [ ] **Step 3: Implement Gate 2 exclusion check & category breakdown**
  - In `src-tauri/src/cleaner/mod.rs`:
    - Check each resolved target against `user_excluded_roots` via `NormalizedRoots::contains_path` (segment-boundary safe). Note: skip it cleanly with `SkipReasonCode::ExcludedByUser` and message `"Item ini ada di Daftar Pengecualian kamu sehingga dilewati dan tidak dihapus."` (do NOT abort the whole batch of other valid items, so mixed batches succeed safely while protecting excluded items!).
    - Wait: check if a user-excluded item in a duplicate group is NOT deleted (since it is skipped, it remains on disk, keeping >= 1 copy intact).
    - Accumulate `target.item.size_bytes` and `1` into the matching bucket of `HistoryCategoryBreakdown` for every succeeded target.
  - In `src-tauri/src/commands.rs::execute_cleanup`:
    - Load `excluded_paths` from `store.load_settings()` inside `spawn_blocking`.
    - Pass `user_excluded_roots` to `execute_guarded_cleanup_with_exclusions`.
    - Copy `outcome.batch_result.category_breakdown` into `CleanupHistoryEntry`.

- [ ] **Step 4: Run tests and clippy**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml; if ($LASTEXITCODE -eq 0) { cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings }`
  Expected: PASS, zero warnings.

- [ ] **Step 5: Commit**
  ```bash
  git add src-tauri/src/cleaner/mod.rs src-tauri/src/cleaner/cleaner_tests.rs src-tauri/src/commands.rs
  git commit -m "feat: block excluded paths in cleaner and track history category breakdown"
  ```

---

### Task 4: Frontend IPC Types, Store Actions, and Cross-Tab Exclusion Pruning

**Files:**
- Modify: `src/ipc/types.ts`
- Modify: `src/ipc/client.ts`
- Modify: `src/state/appStore.ts`
- Modify: `src/state/appStore.test.ts`

**Interfaces:**
- Consumes: `clear_cleanup_history`, updated `UserSettings`, `CleanupHistoryEntry`, `DeleteBatchResult`, `SkipReasonCode`.
- Produces:
  - `HistoryCategoryBreakdown` interface in `src/ipc/types.ts`
  - `legaeuyIpc.clearCleanupHistory(): Promise<void>` in `src/ipc/client.ts`
  - `addExcludedPath(path: string): Promise<void>` on `useAppStore()`
  - `removeExcludedPath(path: string): Promise<void>` on `useAppStore()`
  - `clearHistory(): Promise<void>` on `useAppStore()`

- [ ] **Step 1: Write failing tests** in `src/state/appStore.test.ts`:
  - `addExcludedPath` persists normalized deduplicated path via `updateSettings`, prunes matching items/descendants from active `scanResult` across tabs, clears selection/focus on pruned items, and increments `folderMapRevision`.
  - `removeExcludedPath` removes the matching path case-insensitively and saves settings.
  - `clearHistory` invokes `clearCleanupHistory` and empties `state.history`.

- [ ] **Step 2: Run Vitest to verify failure**
  Run: `npm test -- src/state/appStore.test.ts`
  Expected: FAIL due to missing fields/actions.

- [ ] **Step 3: Implement IPC types, client method, and store actions**
  - Update `src/ipc/types.ts` (`excludedPaths: string[]` on `UserSettings`, `"excludedByUser"` on `SkipReasonCode`, `HistoryCategoryBreakdown`, `categoryBreakdown` optional/defaulted on `CleanupHistoryEntry` and `DeleteBatchResult`).
  - Update `DEFAULT_SETTINGS` in `src/state/appStore.ts` with `excludedPaths: []`.
  - Add `addExcludedPath`, `removeExcludedPath`, `clearHistory`, and reuse `pruneScanResultAfterCleanup` for immediate cross-tab pruning when excluding a path from the active scan.
  - Update `src/ipc/types.test.tsx` or mock IPC helpers if they construct `UserSettings` / `CleanupHistoryEntry` literals.

- [ ] **Step 4: Run typecheck and tests**
  Run: `npm run typecheck; if ($LASTEXITCODE -eq 0) { npm test -- src/state/appStore.test.ts }`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/ipc/types.ts src/ipc/client.ts src/state/appStore.ts src/state/appStore.test.ts
  git commit -m "feat: add exclude list and clear history actions to app store"
  ```

---

### Task 5: UI Integration (`SafetyPanel`, `SettingsView`, `HistoryView`)

**Files:**
- Modify: `src/components/layout/SafetyPanel.tsx`
- Modify: `src/components/views/SettingsView.tsx`
- Modify: `src/components/views/HistoryView.tsx`
- Modify: `src/styles/views.css`
- Modify: `src/components/layout/AppShell.test.tsx`
- Modify: `src/components/views/ViewsAndModals.test.tsx`

**Interfaces:**
- Consumes: `addExcludedPath`, `removeExcludedPath`, `clearHistory` from `useAppStore()`.

- [ ] **Step 1: Write failing tests** in `src/components/layout/AppShell.test.tsx` and `src/components/views/ViewsAndModals.test.tsx`:
  - `SafetyPanel`: clicking `"Kecualikan dari Scan"` calls `updateSettings` with the focused item's path in `excludedPaths` and displays a confirmation notice.
  - `SettingsView`: renders empty state when `excludedPaths` is empty; displays saved paths and removes one when clicking `"Hapus"`; surfaces validation error message when `updateSettings` rejects (e.g. bare drive root `C:\`).
  - `HistoryView`: renders category breakdown chips when `categoryBreakdown` has non-zero counts; legacy entry without `categoryBreakdown` renders cleanly without errors; clicking `"Hapus Semua Riwayat"` reveals inline `"Konfirmasi Hapus"` / `"Batal"` controls and only invokes `clearCleanupHistory` after confirmation.

- [ ] **Step 2: Run Vitest to verify failure**
  Run: `npm test -- src/components/layout/AppShell.test.tsx src/components/views/ViewsAndModals.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement UI updates and matte styles**
  - `SafetyPanel.tsx`: add secondary button `"Kecualikan dari Scan"` (hidden/disabled for synthetic summary tiles), feedback status message, and error alert if `addExcludedPath` fails.
  - `SettingsView.tsx`: add **"Daftar Pengecualian"** card with `"Tambah Folder"` and `"Tambah File"` buttons using dynamic `import("@tauri-apps/plugin-dialog")` (`open`), `mono-path` list rows with `44px` `"Hapus"` buttons, clear empty state, and inline error alert.
  - `HistoryView.tsx`: show `"N / 100 sesi tersimpan"`, `"Hapus Semua Riwayat"` button with two-step inline confirmation (`"Konfirmasi Hapus"` / `"Batal"`), and compact category breakdown chips (`Sampah`, `Duplikat`, `File Besar`, `Peta Folder`) for categories with `count > 0`.
  - `views.css`: add compact matte mineral styles for excluded path rows, history category chips, and inline confirm controls (0% `backdrop-filter: blur`, WCAG AA contrast).

- [ ] **Step 4: Run full frontend & Rust verification**
  Run: `npm run typecheck; if ($LASTEXITCODE -eq 0) { npm test }; if ($LASTEXITCODE -eq 0) { npm run build }`
  Run: `cargo test --manifest-path src-tauri/Cargo.toml; if ($LASTEXITCODE -eq 0) { cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings }`
  Expected: All checks PASS, zero warnings, zero em dashes.

- [ ] **Step 5: Commit & update local Rust learning note**
  - Add `learn/14-daftar-pengecualian-dan-rincian-riwayat.md` locally (git-ignored, Indonesian beginner-friendly, zero em dashes).
  - Commit:
    ```bash
    git add src/components/layout/SafetyPanel.tsx src/components/views/SettingsView.tsx src/components/views/HistoryView.tsx src/styles/views.css src/components/layout/AppShell.test.tsx src/components/views/ViewsAndModals.test.tsx
    git commit -m "feat: add exclude list UI, quick exclude action, and history breakdown view"
    ```
