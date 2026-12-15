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
      <section className="surface-card view-toolbar">
        <div>
          <p className="view-toolbar__title num-tabular">
            {state.history.length > 0
              ? `Total ${formatBytes(totalReclaimed)} dilegakan dari ${state.history.length} sesi`
              : "Catatan Pembersihan Lokal"}
          </p>
          <p className="view-toolbar__sub num-tabular">
            {state.history.length > 0
              ? `${totalSucceeded} item diproses. Seluruh riwayat disimpan 100% luring di %LocalAppData%\\Selaruang.`
              : "Riwayat pembersihan tersimpan luring di perangkat ini dan tidak pernah dikirim ke luar."}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void refreshDrivesAndHistory()}
        >
          Muat Ulang Riwayat
        </button>
      </section>

      {state.history.length === 0 ? (
        <section className="surface-card empty-state-card">
          <h3 className="empty-state-card__title">
            Belum ada riwayat pembersihan
          </h3>
          <p className="empty-state-card__body">
            Setelah kamu memindahkan file ke Recycle Bin atau menghapusnya
            secara permanen, ringkasan sesi akan tercatat otomatis di halaman
            ini.
          </p>
        </section>
      ) : (
        <ul className="finding-list">
          {state.history.map((entry) => (
            <li key={entry.id} className="surface-card history-card">
              <div className="drive-card__top">
                <strong className="history-card__mode">
                  {formatDeleteModeLabel(entry.mode)}
                </strong>
                <span className="drive-card__fs num-tabular">
                  {formatUnixTimestamp(entry.timestampUnixSec)}
                </span>
              </div>
              <div className="history-card__metrics num-tabular">
                <span className="history-card__bytes">
                  {formatBytes(entry.reclaimedBytes)} dilegakan
                </span>
                <span className="view-toolbar__sub">
                  {entry.succeededCount} berhasil
                  {entry.skippedCount > 0
                    ? `, ${entry.skippedCount} dilewati`
                    : ""}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
