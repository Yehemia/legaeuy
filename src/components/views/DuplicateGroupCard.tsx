import type { DuplicateGroup } from "../../ipc/types";
import { getEffectiveKeptItemId, useAppStore } from "../../state/appStore";
import { formatBytes } from "../../utils/format";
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
      aria-label={`Grup duplikat ${group.members[0]?.displayName ?? group.groupId}`}
    >
      <div className="dup-group-card__header">
        <div>
          <h2 className="section-heading">
            {group.members.length} salinan identik (
            <span className="num-tabular">
              {formatBytes(group.fileSizeBytes)}
            </span>{" "}
            per file)
          </h2>
          <div className="dup-group-card__title-meta">
            <span className="view-toolbar__sub">Sidik isi BLAKE3:</span>
            <span className="well-box dup-hash-pill mono-path">
              {shortHash}
            </span>
          </div>
        </div>
        <div className="dup-group-card__header-actions">
          <span className="dup-group-card__reclaim num-tabular">
            Hemat hingga {formatBytes(displayedReclaimBytes)}
          </span>
          <button
            type="button"
            className={`btn btn-sm ${allowDeleteAll ? "btn-secondary" : "btn-ghost"}`}
            aria-pressed={allowDeleteAll}
            onClick={() => toggleAllowDeleteAllDuplicates(group.groupId)}
          >
            {allowDeleteAll
              ? "Kunci lagi salinan asli"
              : "Buka kunci salinan asli"}
          </button>
          {allowDeleteAll && !allMembersSelected ? (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => selectAllInDuplicateGroup(group.groupId)}
            >
              Pilih semua salinan
            </button>
          ) : null}
        </div>
      </div>

      {allowDeleteAll ? (
        <div className="dup-group-card__warning" role="note">
          Kunci salinan asli terbuka untuk grup ini. Kamu bisa ikut mencentang
          file asli jika memang sudah tidak membutuhkannya lagi.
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
                        ? `${member.displayName} dipertahankan sebagai salinan asli`
                        : isKept
                          ? `Pilih salinan asli ${member.displayName}`
                          : `Pilih salinan ${member.displayName}`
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
                        ? "Salinan Asli (Bisa Dihapus)"
                        : "Disimpan (Asli)"}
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
                      Jadikan Asli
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
