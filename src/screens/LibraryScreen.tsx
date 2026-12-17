// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect } from 'react';
import { useYtDlpGui } from '../state/store';
import { activeRule, deriveFileFlagButtons, deriveLibraryExample, derivePathChips, deriveRuleTabs, deriveTokenPalette } from '../state/derive';
import { s } from '../lib/css';
import { Hoverable } from '../lib/hover';

export function LibraryScreen() {
  const st = useYtDlpGui();
  const ruleTabs = deriveRuleTabs(st);
  const pathChips = derivePathChips(st);
  const tokenPalette = deriveTokenPalette(st);
  const fileFlagButtons = deriveFileFlagButtons(st);
  const rule = activeRule(st);
  const examplePath = deriveLibraryExample(st);

  useEffect(() => {
    void st.refreshArchiveCount();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleClearArchive = async () => {
    const count = st.archiveCount ?? 0;
    if (count === 0) return;
    const proceed = await st.confirm(
      `Clear the download archive? yt-dlp-gui will forget all ${count} previously-downloaded id${count === 1 ? '' : 's'} — re-running a playlist or channel will re-download everything instead of only what's new.`,
      { confirmLabel: 'Clear archive', danger: true },
    );
    if (proceed) void st.clearArchive();
  };

  return (
    <div style={s('display: flex; flex-direction: column; gap: 22px;')}>
      <div>
        <h1 style={s('font-size: 34px; margin: 0 0 4px;')}>Library rules</h1>
        <p className="text-muted" style={s('font-size: 13.5px; margin: 0;')}>
          Rules to organize and sort downloads using yt-dlp's output template.
        </p>
      </div>

      <div className="field" style={s('max-width: 420px;')}>
        <label>Library root</label>
        <div style={s('display: flex; gap: 8px;')}>
          <input
            className="input"
            value={st.settings.libraryRoot}
            onChange={(e) => st.setLibraryRoot(e.target.value)}
            style={s('font-family: ui-monospace, monospace; font-size: 13px;')}
          />
          <button className="btn btn-secondary" style={s('flex: none;')} onClick={() => void st.chooseLibraryFolder()}>
            Choose…
          </button>
        </div>
      </div>

      <div style={s('display: flex; gap: 8px; flex-wrap: wrap; align-items: center;')}>
        {ruleTabs.map((t) => (
          <Hoverable
            key={t.key}
            as="button"
            onClick={t.pick}
            style={s(`display: flex; align-items: center; gap: 7px; padding: 7px 13px; cursor: pointer; border-radius: var(--radius-md); font-family: var(--font-heading); font-weight: 500; font-size: 13px; background: transparent; border: 1px solid ${t.border}; color: ${t.fg};`)}
            hoverStyle={s('background: color-mix(in srgb, #9184d9 10%, transparent)')}
          >
            <i className={`ph ${t.icon}`} style={s('font-size: 15px;')} />
            {t.label}
            {t.removable && (
              <i
                className="ph ph-x"
                onClick={(e) => {
                  e.stopPropagation();
                  void t.remove();
                }}
                style={s('font-size: 13px; margin-left: 2px; padding: 2px; border-radius: 4px; color: color-mix(in srgb, #e9e9ed 55%, transparent);')}
                title={`Delete ${t.label}`}
              />
            )}
          </Hoverable>
        ))}
        {st.addingCat ? (
          <div style={s('display: flex; gap: 6px; align-items: center;')}>
            <input
              className="input"
              value={st.newCatName}
              onChange={(e) => st.setNewCatName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') st.addCategory();
              }}
              placeholder="Documentaries"
              style={s('width: 180px; font-size: 13px;')}
            />
            <button className="btn btn-primary" onClick={() => st.addCategory()} style={s('font-size: 13px;')}>
              Add
            </button>
            <button className="btn btn-ghost" onClick={() => st.cancelAddCategory()} style={s('font-size: 13px;')}>
              Cancel
            </button>
          </div>
        ) : (
          <button className="btn btn-ghost" onClick={() => st.startAddCategory()} style={s('font-size: 13px;')}>
            <i className="ph ph-plus" style={s('font-size: 14px;')} />
            New category
          </button>
        )}
      </div>

      <div className="card elev-sm" style={s('gap: 16px; padding: 18px;')}>
        <div style={s('display: flex; align-items: center; gap: 10px;')}>
          <h6 style={s('margin: 0; flex: 1;')}>Path for {rule.label}</h6>
          {rule.removable && (
            <button className="btn btn-ghost" onClick={() => void st.removeCategory()} style={s('font-size: 12px;')}>
              Delete category
            </button>
          )}
        </div>

        <div style={s('display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 12px; border-radius: var(--radius-md); background: color-mix(in srgb, #e9e9ed 4%, transparent); min-height: 62px;')}>
          <span style={s('font-family: ui-monospace, monospace; font-size: 13px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>{st.settings.libraryRoot}</span>
          {pathChips.map((c, i) => (
            <span key={i} style={s('display: flex; align-items: center; gap: 6px;')}>
              <span style={s('color: var(--color-neutral-600); font-family: ui-monospace, monospace;')}>/</span>
              <span
                draggable
                onDragStart={c.dragStart}
                onDragEnd={c.dragEnd}
                onDragOver={c.dragOver}
                onDrop={c.drop}
                style={s(`display: flex; align-items: center; gap: 7px; padding: 5px 8px 5px 6px; border-radius: var(--radius-sm); cursor: grab; background: ${c.bg}; border: 1px solid ${c.border}; font-size: 12.5px;`)}
              >
                <i className="ph ph-dots-six-vertical" style={s('font-size: 14px; color: var(--color-accent-500);')} />
                <span style={{ fontFamily: 'ui-monospace, monospace', color: c.fg }}>{c.label}</span>
                <button onClick={c.remove} style={s('border: 0; background: transparent; cursor: pointer; color: var(--color-accent-400); display: grid; place-items: center; padding: 0;')}>
                  <i className="ph ph-x" style={s('font-size: 12px;')} />
                </button>
              </span>
            </span>
          ))}
          <span style={s('color: var(--color-neutral-600); font-family: ui-monospace, monospace;')}>.</span>
          <span className="tag tag-neutral" style={s('font-family: ui-monospace, monospace;')}>ext</span>
        </div>

        <div style={s('display: flex; flex-direction: column; gap: 8px;')}>
          <div style={s('font-size: 11.5px; color: color-mix(in srgb, var(--color-text) 50%, transparent);')}>
            Click a field to add it, drag chips to reorder. Grey chips are your own words.
          </div>
          <div style={s('display: flex; flex-wrap: wrap; gap: 6px;')}>
            {tokenPalette.map((t) => (
              <Hoverable
                key={t.label}
                as="button"
                onClick={t.add}
                style={s('padding: 5px 10px; cursor: pointer; border-radius: var(--radius-sm); font-family: ui-monospace, monospace; font-size: 12px; background: transparent; border: 1px dashed var(--color-neutral-700); color: color-mix(in srgb, #e9e9ed 75%, transparent);')}
                hoverStyle={s('border: 1px dashed #9184d9; color: #d2cefd')}
              >
                + {t.label}
              </Hoverable>
            ))}
          </div>
          <div style={s('display: flex; gap: 8px; align-items: flex-end; padding-top: 4px;')}>
            <div className="field" style={s('width: 280px;')}>
              <label>Your own folder name or pattern</label>
              <input
                className="input"
                value={st.customBit}
                onChange={(e) => st.setCustomBit(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') st.addCustomBit();
                }}
                placeholder="Documentaries · Gameplays · Fun"
                style={s('font-size: 13px;')}
              />
            </div>
            <button className="btn btn-secondary" onClick={() => st.addCustomBit()}>
              <i className="ph ph-plus" style={s('font-size: 14px;')} />
              Add to path
            </button>
            <span style={s('font-size: 11.5px; color: color-mix(in srgb, var(--color-text) 45%, transparent); padding-bottom: 9px;')}>
              Mix freely: <span style={s('font-family: ui-monospace, monospace;')}>Documentaries / %(uploader)s</span>
            </span>
          </div>
        </div>

        <div style={s('display: flex; align-items: center; gap: 13px; padding: 13px; border-radius: var(--radius-md); background: var(--color-accent-900); box-shadow: var(--shadow-sm);')}>
          <i className="ph ph-eye" style={s('font-size: 17px; color: var(--color-accent-300);')} />
          <div style={s('min-width: 0;')}>
            <div style={s('font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--color-accent-400);')}>Example</div>
            <div style={s('font-family: ui-monospace, monospace; font-size: 13px; color: var(--color-accent-100); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;')}>{examplePath}</div>
          </div>
        </div>
      </div>

      <div style={s('display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px;')}>
        {fileFlagButtons.map((f) => (
          <Hoverable
            key={f.label}
            as="button"
            onClick={f.toggle}
            style={s(`display: flex; align-items: flex-start; gap: 11px; text-align: left; padding: 12px 13px; cursor: pointer; border-radius: var(--radius-md); background: var(--color-surface); border: 1px solid ${f.border}; color: var(--color-text);`)}
            hoverStyle={s('border: 1px solid #796cbf')}
          >
            <i className={`ph ${f.mark}`} style={{ fontSize: '18px', color: f.fg, marginTop: '1px' }} />
            <span style={s('display: flex; flex-direction: column; gap: 2px;')}>
              <span style={s('font-size: 13.5px; font-family: var(--font-heading); font-weight: 500;')}>{f.label}</span>
              <span style={s('font-family: ui-monospace, monospace; font-size: 11px; color: color-mix(in srgb, var(--color-text) 45%, transparent);')}>{f.flag}</span>
            </span>
          </Hoverable>
        ))}
      </div>

      <div style={s('display: flex; align-items: center; gap: 12px; padding: 13px 15px; border-radius: var(--radius-md); background: var(--color-surface);')}>
        <i className="ph ph-database" style={s('font-size: 17px; color: var(--color-accent); flex: none;')} />
        <div style={s('flex: 1; min-width: 0;')}>
          <div style={s('font-size: 13.5px;')}>Download archive</div>
          <div style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
            {st.archiveCount === null ? 'Checking…' : `${st.archiveCount} id${st.archiveCount === 1 ? '' : 's'} remembered at ${st.settings.libraryRoot}/archive.txt`}
            {' — this is what "remember what I already have" checks against, and what makes a re-run skip what you already own.'}
          </div>
        </div>
        <button
          className="btn btn-secondary"
          onClick={() => void handleClearArchive()}
          disabled={!st.archiveCount}
          style={s('font-size: 12.5px; flex: none;')}
        >
          <i className="ph ph-trash" style={s('font-size: 14px;')} />
          Clear archive
        </button>
      </div>
    </div>
  );
}
