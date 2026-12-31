import { useRef, type KeyboardEvent } from "react";
import { observeElementRect, useVirtualizer } from "@tanstack/react-virtual";

import { useI18n } from "../../i18n";
import type { ScanItem } from "../../ipc/types";
import { useAppStore } from "../../state/appStore";
import { SafetyBadge } from "./SafetyBadge";

export interface VirtualFileListProps {
  items: ScanItem[];
  ariaLabel: string;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: {
    label: string;
    onClick: () => void;
  };
}

const ESTIMATED_ROW_HEIGHT = 64;
const VIRTUALIZATION_THRESHOLD = 50;

export function VirtualFileList({
  items,
  ariaLabel,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: VirtualFileListProps) {
  const {
    state,
    selectedIdSet,
    focusItem,
    toggleSelectItem,
    isItemSelectable,
    setInspectorOpen,
  } = useAppStore();
  const { t, formatBytes } = useI18n();

  const scrollParentRef = useRef<HTMLDivElement | null>(null);
  const rowButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const useVirtual = items.length > VIRTUALIZATION_THRESHOLD;

  const virtualizer = useVirtualizer({
    count: useVirtual ? items.length : 0,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    measureElement: (element) =>
      element.getBoundingClientRect().height || ESTIMATED_ROW_HEIGHT,
    overscan: 6,
    initialRect: { width: 760, height: 520 },
    observeElementRect: (instance, cb) =>
      observeElementRect(instance, (rect) => {
        if (rect.height === 0) {
          cb({ width: rect.width || 760, height: 520 });
        } else {
          cb(rect);
        }
      }),
  });

  if (items.length === 0) {
    return (
      <section className="surface-card empty-state-card">
        <h2 className="empty-state-card__title">{emptyTitle}</h2>
        <p className="empty-state-card__body">{emptyDescription}</p>
        {emptyAction ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={emptyAction.onClick}
          >
            {emptyAction.label}
          </button>
        ) : null}
      </section>
    );
  }

  const moveFocusToIndex = (nextIndex: number) => {
    const clamped = Math.max(0, Math.min(items.length - 1, nextIndex));
    const target = items[clamped];
    if (!target) {
      return;
    }
    focusItem(target.id);
    if (useVirtual) {
      virtualizer.scrollToIndex(clamped, { align: "auto" });
    }
    requestAnimationFrame(() => {
      rowButtonRefs.current.get(target.id)?.focus();
    });
  };

  const handleRowKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
    item: ScanItem,
  ) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveFocusToIndex(index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveFocusToIndex(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      moveFocusToIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      moveFocusToIndex(items.length - 1);
    } else if (event.key === " ") {
      event.preventDefault();
      toggleSelectItem(item.id);
    } else if (event.key === "Enter") {
      event.preventDefault();
      focusItem(item.id);
      setInspectorOpen(true);
    }
  };

  const renderRowInner = (item: ScanItem, index: number) => {
    const isFocused = state.focusedItemId === item.id;
    const isSelected = selectedIdSet.has(item.id);
    const selectable = isSelected || isItemSelectable(item.id);

    return (
      <div
        className={`finding-row${isFocused ? " finding-row--focused" : ""}`}
      >
        <label
          className={`sr-checkbox-hit${!selectable ? " sr-checkbox-hit--disabled" : ""}`}
        >
          <input
            type="checkbox"
            className="sr-checkbox"
            aria-label={`${t.common.select} ${item.displayName}`}
            checked={isSelected}
            disabled={!selectable}
            onChange={() => toggleSelectItem(item.id)}
          />
        </label>

        <button
          ref={(node) => {
            if (node) {
              rowButtonRefs.current.set(item.id, node);
            } else {
              rowButtonRefs.current.delete(item.id);
            }
          }}
          type="button"
          className="finding-row__select-btn"
          aria-pressed={isFocused}
          onClick={() => {
            focusItem(item.id);
            setInspectorOpen(true);
          }}
          onKeyDown={(event) => handleRowKeyDown(event, index, item)}
        >
          <span className="finding-row__name">
            {item.displayName}
            {item.associatedProcess ? (
              <span className="row-hint-tag">{item.associatedProcess}</span>
            ) : null}
          </span>
          <span className="finding-row__path" title={item.path}>
            {item.parentDir || item.path}
          </span>
        </button>

        <SafetyBadge
          level={item.safetyLevel}
          ruleCode={item.explanation.ruleCode}
        />

        <span className="finding-row__size num-tabular">
          {formatBytes(item.sizeBytes)}
        </span>
      </div>
    );
  };

  const ledgerHead = (
    <div className="ledger-head" aria-hidden="true">
      <span>{t.common.select}</span>
      <span>{t.common.name} & {t.common.location}</span>
      <span>{t.common.status}</span>
      <span className="ledger-head__size">{t.common.size}</span>
    </div>
  );

  if (!useVirtual) {
    return (
      <div className="ledger-sheet">
        {ledgerHead}
        <div className="virtual-list-viewport">
          <ul className="finding-list" aria-label={ariaLabel}>
            {items.map((item, index) => (
              <li key={item.id}>{renderRowInner(item, index)}</li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  const virtualRows = virtualizer.getVirtualItems();

  return (
    <div className="ledger-sheet">
      {ledgerHead}
      <div
        ref={scrollParentRef}
        className="virtual-list-viewport"
        role="region"
        aria-label={ariaLabel}
      >
        <div
          className="virtual-list-inner"
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
          {virtualRows.map((virtualRow) => {
            const item = items[virtualRow.index];
            if (!item) {
              return null;
            }

            return (
              <div
                key={item.id}
                data-index={virtualRow.index}
                ref={virtualizer.measureElement}
                className="virtual-list-slot"
                style={{
                  transform: `translateY(${virtualRow.start}px)`,
                }}
              >
                {renderRowInner(item, virtualRow.index)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
