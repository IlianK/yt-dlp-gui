// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect } from 'react';
import { useYtDlpGui } from '../state/store';
import { deriveArchiveRows, deriveHistoryRows, deriveWatchedPlaylistRows } from '../state/derive';
import { s } from '../lib/css';
import { Hoverable } from '../lib/hover';

export function HistoryScreen() {
  const st = useYtDlpGui();
  const view = st.historyView;
  const setView = st.setHistoryView;
  const query = st.historyQuery;
  const setQuery = st.setHistoryQuery;

  useEffect(() => {
    void st.refreshArchiveCount();
    void st.refreshArchiveEntries();
    void st.refreshArchiveMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div style={s('display: flex; flex-direction: column; gap: 18px;')}>
      <div style={s('display: flex; align-items: flex-end; gap: 16px;')}>
        <div style={s('flex: 1;')}>
          <h1 style={s('font-size: 34px; margin: 0 0 4px;')}>History</h1>
          <p className="text-muted" style={s('font-size: 13.5px; margin: 0;')}>
            {view === 'history'
              ? 'Everything that was ever fetched and downloaded or archived.'
              : view === 'archive'
                ? "yt-dlp's own dedup file — what it checks before deciding a video is already yours."
                : 'Playlists and channels queued with "Queue it and keep watching it" — re-checked for new items once per launch, or on demand.'}
          </p>
        </div>
        {view !== 'watching' && (
          <input
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, channel, folder…"
            style={s('max-width: 280px;')}
          />
        )}
      </div>

      <div style={s('display: flex; align-items: center; gap: 10px; flex-wrap: wrap;')}>
        <div style={s('display: flex; gap: 6px;')}>
          {(['history', 'archive', 'watching'] as const).map((v) => (
            <Hoverable
              key={v}
              as="button"
              onClick={() => setView(v)}
              style={s(
                `display: flex; align-items: center; gap: 7px; padding: 7px 13px; cursor: pointer; border-radius: var(--radius-md); font-family: var(--font-heading); font-weight: 500; font-size: 13px; background: ${
                  view === v ? 'color-mix(in srgb, #9184d9 16%, transparent)' : 'transparent'
                }; border: 1px solid ${view === v ? '#9184d9' : 'color-mix(in srgb, #e9e9ed 16%, transparent)'}; color: ${view === v ? '#d2cefd' : 'color-mix(in srgb, #e9e9ed 62%, transparent)'};`,
              )}
              hoverStyle={s('background: color-mix(in srgb, #9184d9 10%, transparent)')}
            >
              <i className={`ph ${v === 'history' ? 'ph-clock-counter-clockwise' : v === 'archive' ? 'ph-database' : 'ph-bell-simple'}`} style={s('font-size: 15px;')} />
              {v === 'history' ? `History (${st.history.length})` : v === 'archive' ? `Archive (${st.archiveCount ?? '…'})` : `Watching (${st.watchedPlaylists.length})`}
            </Hoverable>
          ))}
        </div>
        <div style={s('flex: 1;')} />
      </div>

      {view === 'history' ? <HistoryTable query={query} /> : view === 'archive' ? <ArchiveTable query={query} /> : <WatchingTable />}
    </div>
  );
}

function WatchingTable() {
  const st = useYtDlpGui();
  const rows = deriveWatchedPlaylistRows(st);

  const handleStopWatching = async (id: string, title: string) => {
    const ok = await st.confirm(`Stop watching "${title}"? It won't be automatically re-checked for new items anymore — nothing already downloaded is affected.`, {
      confirmLabel: 'Stop watching',
      danger: true,
    });
    if (ok) rows.find((r) => r.id === id)?.stopWatching();
  };

  if (rows.length === 0) {
    return (
      <div style={s('border: 1px dashed var(--color-divider); border-radius: var(--radius-md); padding: 34px; text-align: center; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
        Nothing being watched — pick "Queue it and keep watching it" on a playlist or channel to start one.
      </div>
    );
  }

  return (
    <div style={s('display: flex; flex-direction: column; gap: 10px;')}>
      {rows.map((w) => (
        <div key={w.id} className="card" style={s('padding: 13px 15px; gap: 10px;')}>
          <div style={s('display: flex; align-items: center; gap: 13px;')}>
            <div style={s('width: 46px; height: 46px; flex: none; border-radius: var(--radius-sm); background: linear-gradient(135deg, #2b2741, #1b1d2c); display: grid; place-items: center;')}>
              <i className={`ph ${w.icon}`} style={s('font-size: 18px; color: var(--color-accent-600);')} />
            </div>
            <div style={s('flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px;')}>
              <div style={s('font-size: 14.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}>{w.title}</div>
              <div style={s('font-family: ui-monospace, monospace; font-size: 11.5px; color: color-mix(in srgb, var(--color-text) 45%, transparent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}>
                {w.dest}
              </div>
            </div>
            <div style={s('text-align: right; font-size: 11.5px; color: color-mix(in srgb, var(--color-text) 45%, transparent); min-width: 140px;')}>{w.lastChecked}</div>
            <div style={s('display: flex; gap: 4px;')}>
              <button className="btn btn-secondary" onClick={w.checkNow} style={s('font-size: 12.5px;')}>
                <i className="ph ph-arrows-clockwise" style={s('font-size: 13px;')} />
                Check now
              </button>
              <button className="btn btn-ghost" onClick={() => void handleStopWatching(w.id, w.title)} style={s('font-size: 12.5px; color: #b5afe8;')}>
                Stop watching
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function HistoryTable({ query }: { query: string }) {
  const st = useYtDlpGui();
  const rows = deriveHistoryRows(st).filter((h) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return h.title.toLowerCase().includes(q) || h.dest.toLowerCase().includes(q) || h.kind.toLowerCase().includes(q);
  });
  const rowIds = rows.map((h) => h.id);
  const selected = st.selectedHistoryIds.filter((id) => rowIds.includes(id));
  const allSelected = rowIds.length > 0 && selected.length === rowIds.length;

  const handleClearHistory = async () => {
    if (!st.history.length) return;
    const ok = await st.confirm(
      `Clear all ${st.history.length} entries from yt-dlp-gui's history list? This is just yt-dlp-gui's own log — it never touches the archive or your files.`,
      { confirmLabel: 'Clear history', danger: true },
    );
    if (ok) void st.clearHistory();
  };

  const handleDeleteEntry = async (id: string, title: string) => {
    const ok = await st.confirm(
      `Remove "${title}" from history?\n\nThis only removes it from this list. It has no effect on the archive — switch to the Archive tab if you also want it downloadable again.`,
      { confirmLabel: 'Remove', danger: true },
    );
    if (ok) void st.deleteHistoryEntries([id]);
  };

  // Acts on the visible selection only — the count the button and the
  // confirm show — never on rows the search or session filter hides.
  const handleDeleteSelected = async () => {
    if (!selected.length) return;
    const ids = selected;
    const ok = await st.confirm(
      `Remove ${ids.length} item${ids.length === 1 ? '' : 's'} from history? This never touches the archive.`,
      { confirmLabel: 'Remove', danger: true },
    );
    if (ok) void st.deleteHistoryEntries(ids);
  };

  return (
    <div style={s('display: flex; flex-direction: column; gap: 12px;')}>
      <div style={s('display: flex; align-items: center; gap: 10px; flex-wrap: wrap;')}>
        <label style={s('display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: color-mix(in srgb, var(--color-text) 65%, transparent); cursor: pointer;')}>
          <input type="checkbox" checked={st.historyScope === 'session'} onChange={(e) => st.setHistoryScope(e.target.checked ? 'session' : 'all')} />
          This session only
        </label>
        {selected.length > 0 && <span className="tag tag-accent">{selected.length} selected</span>}
        <div style={s('flex: 1;')} />
        {selected.length > 0 ? (
          <>
            <button className="btn btn-ghost" onClick={() => st.clearHistorySelection()} style={s('font-size: 12.5px;')}>
              Clear selection
            </button>
            <button className="btn btn-secondary" onClick={handleDeleteSelected} style={s('font-size: 12.5px; color: #b5afe8;')}>
              <i className="ph ph-trash" style={s('font-size: 13px;')} />
              Delete {selected.length} from history
            </button>
          </>
        ) : (
          <button className="btn btn-ghost" onClick={handleClearHistory} disabled={!st.history.length} style={s('font-size: 12.5px; color: #b5afe8;')}>
            Clear history
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <div style={s('border: 1px dashed var(--color-divider); border-radius: var(--radius-md); padding: 34px; text-align: center; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
          {st.history.length === 0 ? 'Nothing downloaded yet.' : 'No matches.'}
        </div>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th style={s('width: 30px;')}>
                <input type="checkbox" checked={allSelected} onChange={(e) => (e.target.checked ? st.selectAllHistory(rowIds) : st.clearHistorySelection())} title="Select all" />
              </th>
              <th>When</th>
              <th>Title</th>
              <th>Kind</th>
              <th>Where it went</th>
              <th>Size</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.id}>
                <td>
                  <input type="checkbox" checked={selected.includes(h.id)} onChange={() => st.toggleHistorySelect(h.id)} />
                </td>
                <td style={s('white-space: nowrap; color: color-mix(in srgb, #e9e9ed 55%, transparent); font-size: 13px;')}>{h.whenLabel}</td>
                <td style={s('max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;')} title={h.title}>
                  {h.title}
                  {h.inArchive && (
                    <i className="ph ph-database" style={s('margin-left: 6px; font-size: 11px; color: var(--color-accent-400);')} title="Still in the archive — will be skipped on re-download" />
                  )}
                </td>
                <td>
                  <span className="tag tag-neutral">{h.kind}</span>
                </td>
                <td style={s('font-family: ui-monospace, monospace; font-size: 11.5px; color: color-mix(in srgb, #e9e9ed 55%, transparent); max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;')} title={h.dest}>
                  {h.dest}
                </td>
                <td style={s('white-space: nowrap; font-size: 13px;')}>{h.size}</td>
                <td>
                  <div style={s('display: flex; gap: 2px; justify-content: flex-end;')}>
                    <button className="btn btn-icon btn-secondary" onClick={h.again} style={s('width: 30px; height: 30px; border-color: transparent;')} title="Download again">
                      <i className="ph ph-arrow-clockwise" style={s('font-size: 14px;')} />
                    </button>
                    <button className="btn btn-icon btn-secondary" onClick={() => st.revealPath(h.dest)} style={s('width: 30px; height: 30px; border-color: transparent;')} title="Show in folder">
                      <i className="ph ph-folder-open" style={s('font-size: 14px;')} />
                    </button>
                    <button
                      className="btn btn-icon btn-secondary"
                      onClick={() => handleDeleteEntry(h.id, h.title)}
                      style={s('width: 30px; height: 30px; border-color: transparent; color: #b5afe8;')}
                      title="Remove from history only"
                    >
                      <i className="ph ph-trash" style={s('font-size: 14px;')} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ArchiveTable({ query }: { query: string }) {
  const st = useYtDlpGui();
  const rows = deriveArchiveRows(st).filter((a) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return a.id.toLowerCase().includes(q) || (a.title ?? '').toLowerCase().includes(q) || (a.dest ?? '').toLowerCase().includes(q);
  });
  const rowIds = rows.map((a) => a.id);
  const selected = st.selectedArchiveIds.filter((id) => rowIds.includes(id));
  const allSelected = rowIds.length > 0 && selected.length === rowIds.length;

  const handleClearArchive = async () => {
    const count = st.archiveCount ?? 0;
    if (count === 0) return;
    const ok = await st.confirm(
      `Clear the entire download archive? yt-dlp-gui will forget all ${count} id${count === 1 ? '' : 's'} — re-running a playlist or channel will re-download everything instead of only what's new. History is not affected.`,
      { confirmLabel: 'Clear archive', danger: true },
    );
    if (ok) void st.clearArchive();
  };

  // Visible selection only, as in HistoryTable.
  const handleRemoveSelected = async () => {
    if (!selected.length) return;
    const ids = selected;
    const ok = await st.confirm(
      `Remove ${ids.length} id${ids.length === 1 ? '' : 's'} from the archive? They'll be downloadable again. History is not affected.`,
      { confirmLabel: 'Remove', danger: true },
    );
    if (ok) void st.removeArchiveIds(ids);
  };

  if (st.archiveEntries === null) {
    return <div style={s('padding: 34px; text-align: center; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>Reading archive.txt…</div>;
  }

  return (
    <div style={s('display: flex; flex-direction: column; gap: 12px;')}>
      <div style={s('display: flex; align-items: center; gap: 10px; flex-wrap: wrap;')}>
        <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 50%, transparent); font-family: ui-monospace, monospace;')}>
          {st.settings.libraryRoot}/archive.txt
        </span>
        {selected.length > 0 && <span className="tag tag-accent">{selected.length} selected</span>}
        <div style={s('flex: 1;')} />
        {selected.length > 0 ? (
          <>
            <button className="btn btn-ghost" onClick={() => st.clearArchiveSelection()} style={s('font-size: 12.5px;')}>
              Clear selection
            </button>
            <button className="btn btn-secondary" onClick={handleRemoveSelected} style={s('font-size: 12.5px; color: #b5afe8;')}>
              <i className="ph ph-trash" style={s('font-size: 13px;')} />
              Remove {selected.length} from archive
            </button>
          </>
        ) : (
          <button className="btn btn-ghost" onClick={handleClearArchive} disabled={!st.archiveCount} style={s('font-size: 12.5px; color: #b5afe8;')}>
            Clear entire archive
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <div style={s('border: 1px dashed var(--color-divider); border-radius: var(--radius-md); padding: 34px; text-align: center; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
          {st.archiveEntries.length === 0 ? "Nothing in the archive — nothing's been marked as already-downloaded." : 'No matches.'}
        </div>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th style={s('width: 30px;')}>
                <input type="checkbox" checked={allSelected} onChange={(e) => (e.target.checked ? st.selectAllArchive(rowIds) : st.clearArchiveSelection())} title="Select all" />
              </th>
              <th>Title</th>
              <th>Site</th>
              <th>id</th>
              <th>Where it went</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td>
                  <input type="checkbox" checked={selected.includes(a.id)} onChange={() => st.toggleArchiveSelect(a.id)} />
                </td>
                <td style={s('max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;')}>
                  {a.title ?? <span className="text-muted">Unknown — not in yt-dlp-gui's history</span>}
                </td>
                <td style={s('font-size: 12.5px; color: color-mix(in srgb, #e9e9ed 55%, transparent);')}>{a.extractor}</td>
                <td style={s('font-family: ui-monospace, monospace; font-size: 11.5px; color: color-mix(in srgb, #e9e9ed 55%, transparent);')}>{a.id}</td>
                <td style={s('font-family: ui-monospace, monospace; font-size: 11.5px; color: color-mix(in srgb, #e9e9ed 55%, transparent); max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;')}>
                  {a.dest ?? '—'}
                </td>
                <td>
                  <div style={s('display: flex; justify-content: flex-end;')}>
                    <button className="btn btn-icon btn-secondary" onClick={a.remove} style={s('width: 30px; height: 30px; border-color: transparent; color: #b5afe8;')} title="Remove from archive">
                      <i className="ph ph-trash" style={s('font-size: 14px;')} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
