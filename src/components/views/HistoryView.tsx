import { useAppStore } from "../../state/appStore";
import {
  formatBytes,
  formatDeleteModeLabel,
  formatUnixTimestamp,
} from "../../utils/format";

export function HistoryView() {
  const { state, refreshDrivesAndHistory } = useAppStore();

  const totalReclaimed = state.history.reduce(
    (sum, entry) => sum + entry.reclaimedBytes,
    0,
  );
  const totalSucceeded = state.history.reduce(
    (sum, entry) => sum + entry.succeededCount,
    0,
  );

  return (
    <div className="workspace-stack">
      <section className="surface-card ledger-control-bar">
        <div>
          <p className="view-toolbar__title num-tabular">
            {state.history.length > 0
              ? `Total ${formatBytes(totalReclaimed)} dilegakan dari ${state.history.length} sesi`
              : "Catatan Pembersihan Lokal"}
          </p>
          <p className="view-toolbar__sub num-tabular">
            {state.history.length > 0
              ? `${totalSucceeded} item diproses. Seluruh riwayat disimpan 100% luring di %LocalAppData%\\LegaEuy.`
              : "Riwayat pembersihan tersimpan luring di perangkat ini dan tidak pernah dikirim ke luar."}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => void refreshDrivesAndHistory()}
        >
          Muat Ulang Riwayat
        </button>
      </section>

      {state.history.length === 0 ? (
        <section className="surface-card empty-state-card">
          <h2 className="empty-state-card__title">
            Belum ada riwayat pembersihan
          </h2>
          <p className="empty-state-card__body">
            Setelah kamu memindahkan file ke Recycle Bin atau menghapusnya
            secara permanen, ringkasan sesi akan tercatat otomatis di halaman
            ini.
          </p>
        </section>
      ) : (
        <section
          className="ledger-sheet ledger-sheet--auto"
          aria-label="Daftar riwayat sesi pembersihan"
        >
          <ul className="finding-list">
            {state.history.map((entry) => (
              <li key={entry.id} className="history-ledger-row">
                <span className="history-card__mode">
                  {formatDeleteModeLabel(entry.mode)}
                </span>
                <span className="drive-card__fs num-tabular">
                  {formatUnixTimestamp(entry.timestampUnixSec)}
                </span>
                <span className="view-toolbar__sub num-tabular">
                  {entry.succeededCount} berhasil
                  {entry.skippedCount > 0
                    ? `, ${entry.skippedCount} dilewati`
                    : ""}
                </span>
                <span className="history-card__bytes num-tabular">
                  {formatBytes(entry.reclaimedBytes)} dilegakan
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
