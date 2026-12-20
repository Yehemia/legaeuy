import { useI18n } from "../../i18n";
import type { DuplicateGroup } from "../../ipc/types";
import { getEffectiveKeptItemId, useAppStore } from "../../state/appStore";
import { SafetyBadge } from "../shared/SafetyBadge";

export interface DuplicateGroupCardProps {
  group: DuplicateGroup;
}

export function DuplicateGroupCard({ group }: DuplicateGroupCardProps) {
  const {
    state,
    selectedIdSet,
    focusItem,
    toggleSelectItem,
    isItemSelectable,
    setDuplicateKeptItem,
    toggleAllowDeleteAllDuplicates,
    selectAllInDuplicateGroup,
  } = useAppStore();
  const { lang, t, formatBytes } = useI18n();
  const isId = lang === "id";

  const keptId = getEffectiveKeptItemId(group, state.duplicateKeepOverrides);
  const shortHash = group.contentHash.slice(0, 12);
  const allowDeleteAll = state.allowDeleteAllDuplicateGroupIds.includes(
    group.groupId,
  );
  const allMembersSelected =
    group.members.length > 0 &&
    group.members.every((member) => selectedIdSet.has(member.id));
  const displayedReclaimBytes = allowDeleteAll
    ? group.fileSizeBytes * group.members.length
    : group.reclaimableBytes;

  // Hold the kept reference copy steady at the top of the comparison group
  const orderedMembers = [...group.members].sort((a, b) =>
    a.id === keptId ? -1 : b.id === keptId ? 1 : 0,
  );

  return (
    <section
      className="surface-card dup-group-card"
      aria-label={`${t.duplicates.title} ${group.members[0]?.displayName ?? group.groupId}`}
    >
      <div className="dup-group-card__header">
        <div>
          <h2 className="section-heading">
            {t.duplicates.copyCount(group.members.length)} (
            <span className="num-tabular">
              {formatBytes(group.fileSizeBytes)}
            </span>
            )
          </h2>
          <div className="dup-group-card__title-meta">
            <span className="view-toolbar__sub">BLAKE3:</span>
            <span className="well-box dup-hash-pill mono-path">
              {shortHash}
            </span>
          </div>
        </div>
        <div className="dup-group-card__header-actions">
          <span className="dup-group-card__reclaim num-tabular">
            {t.duplicates.reclaimableLabel(formatBytes(displayedReclaimBytes))}
          </span>
          <button
            type="button"
            className={`btn btn-sm ${allowDeleteAll ? "btn-secondary" : "btn-ghost"}`}
            aria-pressed={allowDeleteAll}
            onClick={() => toggleAllowDeleteAllDuplicates(group.groupId)}
          >
            {allowDeleteAll
              ? isId
                ? "Kunci lagi salinan asli"
                : "Lock original copy"
              : isId
                ? "Buka kunci salinan asli"
                : "Unlock original copy"}
          </button>
          {allowDeleteAll && !allMembersSelected ? (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => selectAllInDuplicateGroup(group.groupId)}
            >
              {isId ? "Pilih semua salinan" : "Select all copies"}
            </button>
          ) : null}
        </div>
      </div>

      {allowDeleteAll ? (
        <div className="dup-group-card__warning" role="note">
          {t.duplicates.allCopiesSelectedWarning}
        </div>
      ) : null}

      <div className="ledger-sheet ledger-sheet--auto">
        <ul className="finding-list">
          {orderedMembers.map((member) => {
            const isKept = member.id === keptId;
            const isFocused = state.focusedItemId === member.id;
            const isSelected = selectedIdSet.has(member.id);
            const selectable = isSelected || isItemSelectable(member.id);
            const checkboxDisabled = (!allowDeleteAll && isKept) || !selectable;

            return (
              <li
                key={member.id}
                className={`finding-row dup-member-row${
                  isKept ? " dup-member-row--kept" : ""
                }${isFocused ? " finding-row--focused" : ""}`}
              >
                <label
                  className={`sr-checkbox-hit${checkboxDisabled ? " sr-checkbox-hit--disabled" : ""}`}
                >
                  <input
                    type="checkbox"
                    className="sr-checkbox"
                    aria-label={
                      isKept && !allowDeleteAll
                        ? `${member.displayName} (${t.duplicates.keepOriginal})`
                        : `${t.common.select} ${member.displayName}`
                    }
                    checked={isSelected}
                    disabled={checkboxDisabled}
                    onChange={() => toggleSelectItem(member.id)}
                  />
                </label>

                <button
                  type="button"
                  className="finding-row__select-btn"
                  aria-pressed={isFocused}
                  onClick={() => focusItem(member.id)}
                >
                  <span className="finding-row__name">{member.displayName}</span>
                  <span className="finding-row__path">
                    {member.parentDir || member.path}
                  </span>
                </button>

                {isKept ? (
                  <div className="dup-member-actions">
                    <span
                      className={
                        allowDeleteAll
                          ? "kept-pill kept-pill--unlocked"
                          : "kept-pill"
                      }
                    >
                      {allowDeleteAll
                        ? isId
                          ? "Salinan Asli (Terbuka)"
                          : "Original (Unlocked)"
                        : t.duplicates.keepOriginal}
                    </span>
                  </div>
                ) : (
                  <div className="dup-member-actions">
                    {member.safetyLevel !== "safeToDelete" ? (
                      <SafetyBadge
                        level={member.safetyLevel}
                        ruleCode={member.explanation.ruleCode}
                      />
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() =>
                        setDuplicateKeptItem(group.groupId, member.id)
                      }
                    >
                      {t.duplicates.setAsOriginal}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
