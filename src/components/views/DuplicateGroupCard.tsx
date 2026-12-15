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
    focusItem,
    toggleSelectItem,
    isItemSelectable,
    setDuplicateKeptItem,
  } = useAppStore();

  const keptId = getEffectiveKeptItemId(group, state.duplicateKeepOverrides);
  const shortHash = group.contentHash.slice(0, 12);

  return (
    <section
      className="surface-card dup-group-card"
      aria-label={`Grup duplikat ${group.members[0]?.displayName ?? group.groupId}`}
    >
      <div className="dup-group-card__header">
        <div>
          <h3 className="section-heading">
            {group.members.length} salinan identik (
            <span className="num-tabular">
              {formatBytes(group.fileSizeBytes)}
            </span>{" "}
            per file)
          </h3>
          <p className="view-toolbar__sub">
            Sidik isi BLAKE3:{" "}
            <span className="mono-path">{shortHash}</span>
          </p>
        </div>
        <span className="dup-group-card__reclaim num-tabular">
          Hemat hingga {formatBytes(group.reclaimableBytes)}
        </span>
      </div>

      <ul className="finding-list">
        {group.members.map((member) => {
          const isKept = member.id === keptId;
          const isFocused = state.focusedItemId === member.id;
          const isSelected = state.selectedIds.includes(member.id);
          const selectable = isSelected || isItemSelectable(member.id);

          return (
            <li
              key={member.id}
              className={`finding-row dup-member-row${isFocused ? " finding-row--focused" : ""}`}
            >
              <input
                type="checkbox"
                className="sr-checkbox"
                aria-label={
                  isKept
                    ? `${member.displayName} dipertahankan sebagai salinan asli`
                    : `Pilih salinan ${member.displayName}`
                }
                checked={isSelected}
                disabled={isKept || !selectable}
                onChange={() => toggleSelectItem(member.id)}
              />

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
                <span className="kept-pill">Disimpan (Asli)</span>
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
    </section>
  );
}
