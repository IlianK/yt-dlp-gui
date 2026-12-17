// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useRef } from 'react';
import { useYtDlpGui } from '../state/store';
import { derivePresetChips, deriveFormats, deriveExtraChips, deriveDownloadExample, deriveRecents, approxPlaylistSize } from '../state/derive';
import { s } from '../lib/css';
import { Hoverable } from '../lib/hover';
import { PL_MODES } from '@shared/defaults';
import { isMixRadioUrl, stripPlaylistParams } from '@shared/url';
import type { PlaylistOptions } from '@shared/types';

export function DownloadScreen() {
  const st = useYtDlpGui();
  const presetChips = derivePresetChips(st);
  const formats = deriveFormats(st);
  const extraChips = deriveExtraChips(st);
  const recents = deriveRecents(st);
  const examplePath = deriveDownloadExample(st);
  const urlInputRef = useRef<HTMLInputElement>(null);

  // The global "/" shortcut sets this flag; a flag rather than an event because this screen
  // may not be mounted yet when the key is pressed.
  useEffect(() => {
    if (!st.focusUrlPending) return;
    urlInputRef.current?.focus();
    urlInputRef.current?.select();
    st.clearUrlFocusRequest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.focusUrlPending]);

  const isPlaylist = st.resolved?.kind === 'playlist';
  const single = st.resolved?.kind === 'single';
  const notResolved = !st.resolved && !st.resolving;
  // Only offered when stripping would change the link; bare playlist and plain video links
  // come back unchanged.
  const strippable = st.url.trim() !== '' && stripPlaylistParams(st.url) !== st.url;

  return (
    <div style={s('display: flex; flex-direction: column; gap: 22px;')}>
      <div>
        <h1 style={s('font-size: 38px; margin: 0 0 6px;')}>Download</h1>
        <p className="text-muted" style={s('font-size: 14px; margin: 0;')}>
          Paste the link of a track, a video, a playlist, or a whole channel.
        </p>
      </div>

      <div style={s('display: flex; gap: 10px; align-items: stretch;')}>
        <div style={s('flex: 1; position: relative; display: flex; align-items: center;')}>
          <i className="ph ph-link-simple" style={s('position: absolute; left: 16px; font-size: 18px; color: var(--color-accent); pointer-events: none;')} />
          <input
            ref={urlInputRef}
            className="input"
            value={st.url}
            onChange={(e) => st.setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !st.resolving) void st.fetchMeta();
            }}
            placeholder="https://…"
            style={s('min-height: 58px; padding-left: 46px; font-size: 16px; border-radius: var(--radius-md);')}
          />
        </div>
        <button className="btn btn-primary" onClick={() => void st.fetchMeta()} style={s('min-height: 58px; padding-inline: 22px; font-size: 15px;')} disabled={st.resolving}>
          <i className={`ph ${st.resolving ? 'ph-circle-notch' : 'ph-magic-wand'}`} style={s('font-size: 17px;')} />
          {st.resolving ? 'Fetching…' : 'Fetch'}
        </button>
        {strippable && (
          <button
            className="btn btn-secondary"
            onClick={() => st.stripUrlPlaylist()}
            style={s('min-height: 58px; padding-inline: 16px; font-size: 14px;')}
            title="Drop the playlist/Mix part of this link and fetch just the one video"
          >
            <i className="ph ph-scissors" style={s('font-size: 16px;')} />
            Strip
          </button>
        )}
        <button className="btn btn-secondary" onClick={() => st.openImport()} style={s('min-height: 58px; padding-inline: 16px; font-size: 14px;')} title="Import a list of links or a .txt file">
          <i className="ph ph-list-plus" style={s('font-size: 17px;')} />
          Import list
        </button>
      </div>

      <div style={s('display: flex; align-items: center; gap: 12px; flex-wrap: wrap;')}>
        <span style={s('font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: color-mix(in srgb, var(--color-text) 50%, transparent);')}>Preset</span>
        <div style={s('display: flex; gap: 8px; flex-wrap: wrap;')}>
          {presetChips.map((p) => (
            <Hoverable
              key={p.key}
              as="button"
              onClick={p.pick}
              style={s(`display: flex; align-items: center; gap: 7px; padding: 6px 12px; cursor: pointer; border-radius: var(--radius-md); font-family: var(--font-heading); font-weight: 500; font-size: 13px; background: transparent; border: 1px solid ${p.border}; color: ${p.fg};`)}
              hoverStyle={s('background: color-mix(in srgb, #9184d9 12%, transparent)')}
            >
              <i className={`ph ${p.icon}`} style={s('font-size: 15px;')} />
              {p.label}
            </Hoverable>
          ))}
        </div>
      </div>

      {isMixRadioUrl(st.url) && (
        <div className="card" style={s('border: 1px solid color-mix(in srgb, #9184d9 45%, transparent); padding: 14px 16px; gap: 6px;')}>
          <div style={s('display: flex; align-items: center; gap: 8px; font-family: var(--font-heading); font-weight: 500;')}>
            <i className="ph ph-info" style={s('color: var(--color-accent-300); font-size: 16px;')} />
            This is a Mix/Radio link, not a saved playlist
          </div>
          <div className="text-muted" style={s('font-size: 13px;')}>
            The <code>list=RD…</code> part is YouTube's auto-generated Mix — built on the fly from this video and (if you're
            signed in) your watch history, so its contents and order can differ between fetches, and it isn't something you can
            reliably come back to later. yt-dlp-gui will still try to fetch and download it like any playlist below. If you want a
            fixed, repeatable set of videos instead, save them to a playlist in your own YouTube account (Save → New playlist —
            Private is fine) and paste that playlist's link.
          </div>
        </div>
      )}

      {st.resolveError && (
        <div className="card" style={s('border: 1px solid #b5afe8; padding: 14px 16px; gap: 6px;')}>
          <div style={s('display: flex; align-items: center; gap: 8px; font-family: var(--font-heading); font-weight: 500;')}>
            <i className="ph ph-warning" style={s('color: #b5afe8; font-size: 16px;')} />
            Couldn't resolve that link
          </div>
          <div className="text-muted" style={s('font-size: 13px;')}>{st.resolveError}</div>
        </div>
      )}

      {isPlaylist && st.resolved?.kind === 'playlist' && <PlaylistCard meta={st.resolved} examplePath={examplePath} />}
      {single && formats.length > 0 && st.resolved?.kind === 'single' && <SingleCard meta={st.resolved} formats={formats} extraChips={extraChips} examplePath={examplePath} />}

      {notResolved && (
        <div
          style={s("border: 1px dashed var(--color-divider); border-radius: var(--radius-md); padding: 34px; text-align: center; display: flex; flex-direction: column; gap: 8px; align-items: center;")}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            st.dropOnUrlField(e.dataTransfer);
          }}
        >
          <i className="ph ph-clipboard-text" style={s('font-size: 26px; color: var(--color-neutral-600);')} />
          <div style={s('font-size: 14px; color: color-mix(in srgb, var(--color-text) 65%, transparent);')}>
            Drop a link or a .txt of links here (one URL per line).
          </div>
          <div style={s('display: flex; gap: 6px;')}>
            <button className="btn btn-ghost" onClick={() => void st.pasteFromClipboard()}>
              Paste a link to a video, playlist or channel
            </button>
          </div>
        </div>
      )}

      {recents.length > 0 && (
        <div style={s('display: flex; flex-direction: column; gap: 8px;')}>
          <h6 style={s('margin: 0; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>Recently dropped</h6>
          {recents.map((r, i) => (
            <Hoverable
              key={i}
              as="button"
              onClick={r.open}
              style={s('display: flex; align-items: center; gap: 12px; padding: 8px 10px; border-radius: var(--radius-sm); border: 0; background: transparent; width: 100%; cursor: pointer; text-align: left; color: inherit;')}
              hoverStyle={s('background: color-mix(in srgb, #e9e9ed 5%, transparent)')}
            >
              <i className={`ph ${r.icon}`} style={s('font-size: 16px; color: var(--color-neutral-500);')} />
              <span style={s('flex: 1; min-width: 0; font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}>{r.title}</span>
              <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 45%, transparent);')}>{r.when}</span>
            </Hoverable>
          ))}
        </div>
      )}
    </div>
  );
}

function PlaylistCard({ meta, examplePath }: { meta: Extract<ReturnType<typeof useYtDlpGui.getState>['resolved'], { kind: 'playlist' }>; examplePath: string }) {
  const st = useYtDlpGui();
  const approxSize = approxPlaylistSize(st);
  const modes = PL_MODES.map((m) => ({
    ...m,
    on: st.draft.playlist.mode === m.key,
    pick: () => st.setPlMode(m.key),
    note: m.key === 'all' ? `${meta.count} items, in order` : m.key === 'new' ? `${meta.newCount} items missing from your archive` : m.note,
    bg: st.draft.playlist.mode === m.key ? 'color-mix(in srgb, #9184d9 12%, transparent)' : 'transparent',
    ring: st.draft.playlist.mode === m.key ? 'inset 0 0 0 1px color-mix(in srgb, #9184d9 40%, transparent)' : 'none',
  }));
  const cta =
    st.draft.playlist.mode === 'range' ? 'Add these items'
    : st.draft.playlist.mode === 'new' ? `Add ${meta.newCount} new items`
    : st.draft.playlist.mode === 'watch' ? 'Watch and add new'
    : `Add ${meta.count} items`;

  return (
    <div className="card elev-md" style={s('padding: 0; overflow: hidden; gap: 0;')}>
      <div style={s('display: flex; gap: 16px; padding: 16px;')}>
        <div style={s('width: 168px; height: 100px; flex: none; border-radius: var(--radius-sm); background: linear-gradient(135deg, #2b2741, #1b1d2c); display: grid; place-items: center; box-shadow: var(--shadow-sm); position: relative;')}>
          <i className="ph ph-queue" style={s('font-size: 30px; color: var(--color-accent-600);')} />
          <span style={s('position: absolute; bottom: 6px; right: 7px; font-size: 10px; padding: 1px 5px; border-radius: 3px; background: rgba(0,0,0,.55);')}>{meta.count} items</span>
        </div>
        <div style={s('flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px;')}>
          <div style={s('display: flex; align-items: center; gap: 8px;')}>
            <span className="tag tag-outline">Playlist</span>
            <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>{meta.site}</span>
          </div>
          <div style={s('font-family: var(--font-heading); font-weight: 500; font-size: 21px; line-height: 1.2; letter-spacing: -0.015em;')}>{meta.title}</div>
          <div style={s('font-size: 13px; color: color-mix(in srgb, var(--color-text) 65%, transparent);')}>
            {meta.uploader} · {meta.totalLabel} · {meta.newCount} not in your archive
            {approxSize && <> · <span title="Rough estimate from total duration and the current preset — yt-dlp doesn't report real per-video size without pulling full metadata for each one">≈ {approxSize}</span></>}
          </div>
          <div style={s('margin-top: auto; font-size: 12px; color: color-mix(in srgb, var(--color-text) 50%, transparent);')}>
            This link points at a whole playlist, not one video. Choose how much of it you want.
          </div>
        </div>
      </div>

      <div style={s('padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; box-shadow: inset 0 1px 0 var(--color-divider);')}>
        <h6 style={s('margin: 0;')}>How much</h6>
        {modes.map((m) => (
          <label key={m.key} className="radio" style={s(`justify-content: flex-start; gap: 10px; padding: 8px 10px; border-radius: var(--radius-sm); background: ${m.bg}; box-shadow: ${m.ring};`)}>
            <input type="radio" name="plmode" checked={m.on} onChange={m.pick} />
            <span className="dot" />
            <span style={s('flex: 1; display: flex; flex-direction: column; gap: 1px;')}>
              <span style={s('font-size: 13.5px;')}>{m.label}</span>
              <span style={s('font-size: 11.5px; color: color-mix(in srgb, var(--color-text) 50%, transparent);')}>{m.note}</span>
            </span>
            <span style={s('font-family: ui-monospace, monospace; font-size: 11px; color: var(--color-accent-300);')}>{m.flag}</span>
          </label>
        ))}
        <div style={s('display: flex; align-items: center; gap: 12px; padding-top: 4px; flex-wrap: wrap;')}>
          <div className="field" style={s('width: 190px;')}>
            <label>Items (ranges allowed)</label>
            {/* Only "Just these items" sends it; typing here switches to that mode. */}
            <input
              className="input"
              value={st.draft.playlist.range}
              onChange={(e) => st.setPlRange(e.target.value)}
              placeholder="1-20, 25, 30-"
              title="Used by “Just these items” — typing here selects it"
              style={s(`font-family: ui-monospace, monospace; font-size: 12.5px; opacity: ${st.draft.playlist.mode === 'range' ? 1 : 0.55};`)}
            />
          </div>
          <div className="field" style={s('width: 190px;')}>
            <label>Order</label>
            <select className="input" value={st.draft.playlist.order} onChange={(e) => st.setPlOrder(e.target.value as PlaylistOptions['order'])} style={s('font-size: 13px;')}>
              <option value="Playlist order">Playlist order</option>
              <option value="Reverse (oldest first)">Reverse (oldest first)</option>
              <option value="Random">Random</option>
            </select>
          </div>
          <div className="field" style={s('width: 190px;')}>
            <label>Folder per playlist</label>
            <select className="input" value={st.draft.playlist.folder} onChange={(e) => st.setPlFolder(e.target.value as PlaylistOptions['folder'])} style={s('font-size: 13px;')}>
              <option value="Use library rule">Use library rule</option>
              <option value="One folder named after the playlist">One folder named after the playlist</option>
              <option value="Flat — no extra folder">Flat — no extra folder</option>
            </select>
          </div>
        </div>
      </div>

      <div style={s('padding: 13px 16px; display: flex; align-items: center; gap: 14px; box-shadow: inset 0 1px 0 var(--color-divider); background: color-mix(in srgb, #e9e9ed 3%, transparent);')}>
        <i className="ph ph-folder-open" style={s('font-size: 17px; color: var(--color-accent);')} />
        <div style={s('flex: 1; min-width: 0;')}>
          <div style={s('font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: color-mix(in srgb, var(--color-text) 50%, transparent);')}>Lands at</div>
          <div style={s('font-family: ui-monospace, monospace; font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}>{examplePath}</div>
        </div>
        <button className="btn btn-ghost" onClick={() => st.setScreen('library')} style={s('font-size: 12.5px;')}>
          Change rule
        </button>
        <button className="btn btn-secondary" onClick={() => st.openAdv()}>
          <i className="ph ph-sliders-horizontal" style={s('font-size: 15px;')} />
          Advanced
        </button>
        <button className="btn btn-secondary" onClick={() => void st.watchPlaylist()}>
          <i className="ph ph-bell-simple" style={s('font-size: 14px;')} />
          Watch it
        </button>
        <button className="btn btn-primary" onClick={() => void st.enqueue()}>
          <i className="ph ph-arrow-down-bold" style={s('font-size: 14px;')} />
          {cta}
        </button>
      </div>
    </div>
  );
}

function SingleCard({
  meta,
  formats,
  extraChips,
  examplePath,
}: {
  meta: Extract<ReturnType<typeof useYtDlpGui.getState>['resolved'], { kind: 'single' }>;
  formats: ReturnType<typeof deriveFormats>;
  extraChips: ReturnType<typeof deriveExtraChips>;
  examplePath: string;
}) {
  const st = useYtDlpGui();
  return (
    <div className="card elev-md" style={s('padding: 0; overflow: hidden; gap: 0;')}>
      <div style={s('display: flex; gap: 16px; padding: 16px;')}>
        <div style={s('width: 168px; height: 100px; flex: none; border-radius: var(--radius-sm); background: linear-gradient(135deg, #2b2741, #1b1d2c); display: grid; place-items: center; box-shadow: var(--shadow-sm); position: relative;')}>
          <i className="ph ph-vinyl-record" style={s('font-size: 30px; color: var(--color-accent-600);')} />
          <span style={s('position: absolute; bottom: 6px; right: 7px; font-size: 10px; padding: 1px 5px; border-radius: 3px; background: rgba(0,0,0,.55);')}>{meta.duration}</span>
        </div>
        <div style={s('flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px;')}>
          <div style={s('display: flex; align-items: center; gap: 8px;')}>
            <span className="tag tag-outline">{meta.kind === 'single' ? 'Single' : meta.kind}</span>
            <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>{meta.site}</span>
          </div>
          <div style={s('font-family: var(--font-heading); font-weight: 500; font-size: 21px; line-height: 1.2; letter-spacing: -0.015em;')}>{meta.title}</div>
          <div style={s('font-size: 13px; color: color-mix(in srgb, var(--color-text) 65%, transparent);')}>
            {meta.uploader} · {meta.date} · {meta.views}
          </div>
          {meta.alreadyInArchive && (
            <div style={s('display: flex; align-items: center; gap: 7px; padding: 5px 9px; border-radius: var(--radius-sm); background: var(--color-accent-900); width: fit-content;')}>
              <i className="ph ph-check-circle" style={s('font-size: 13px; color: var(--color-accent-300);')} />
              <span style={s('font-size: 12px; color: var(--color-accent-100);')}>Already in your archive — adding it again will ask first</span>
            </div>
          )}
          <div style={s('margin-top: auto; display: flex; gap: 6px; flex-wrap: wrap;')}>
            {meta.notes.map((n, i) => (
              <span key={i} className="tag tag-neutral">
                {n}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div style={s('display: grid; grid-template-columns: 1fr 1fr; gap: 0; box-shadow: inset 0 1px 0 var(--color-divider);')}>
        <div style={s('padding: 14px 16px; display: flex; flex-direction: column; gap: 9px; box-shadow: inset -1px 0 0 var(--color-divider);')}>
          <h6 style={s('margin: 0;')}>Format</h6>
          {formats.map((f, i) => (
            <label key={i} className="radio" style={s(`justify-content: flex-start; gap: 9px; padding: 5px 7px; border-radius: var(--radius-sm); background: ${f.bg};`)}>
              <input type="radio" name="fmt" checked={f.on} onChange={f.pick} />
              <span className="dot" />
              <span style={s('flex: 1; display: flex; flex-direction: column;')}>
                <span style={s('font-size: 13.5px;')}>{f.label}</span>
                <span style={s('font-size: 11px; color: color-mix(in srgb, var(--color-text) 50%, transparent); font-family: ui-monospace, monospace;')}>{f.code}</span>
              </span>
              <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>{f.size}</span>
            </label>
          ))}
        </div>
        <div style={s('padding: 14px 16px; display: flex; flex-direction: column; gap: 9px;')}>
          <h6 style={s('margin: 0;')}>After download</h6>
          <div style={s('display: flex; flex-wrap: wrap; gap: 7px;')}>
            {extraChips.map((x) => (
              <Hoverable
                key={x.key}
                as="button"
                onClick={x.toggle}
                style={s(`display: flex; align-items: center; gap: 6px; padding: 5px 10px; cursor: pointer; border-radius: var(--radius-md); font-size: 12.5px; font-family: var(--font-body); background: ${x.bg}; border: 1px solid ${x.border}; color: ${x.fg};`)}
                hoverStyle={s('border: 1px solid #9184d9')}
              >
                <i className={`ph ${x.icon}`} style={s('font-size: 14px;')} />
                {x.label}
              </Hoverable>
            ))}
          </div>
        </div>
      </div>

      <div style={s('padding: 13px 16px; display: flex; align-items: center; gap: 14px; box-shadow: inset 0 1px 0 var(--color-divider); background: color-mix(in srgb, #e9e9ed 3%, transparent);')}>
        <i className="ph ph-folder-open" style={s('font-size: 17px; color: var(--color-accent);')} />
        <div style={s('flex: 1; min-width: 0;')}>
          <div style={s('font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: color-mix(in srgb, var(--color-text) 50%, transparent);')}>Lands at</div>
          <div style={s('font-family: ui-monospace, monospace; font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}>{examplePath}</div>
        </div>
        <button className="btn btn-ghost" onClick={() => st.setScreen('library')} style={s('font-size: 12.5px;')}>
          Change rule
        </button>
        <button className="btn btn-secondary" onClick={() => st.openAdv()}>
          <i className="ph ph-sliders-horizontal" style={s('font-size: 15px;')} />
          Advanced
        </button>
        <button className="btn btn-primary" onClick={() => void st.enqueue()}>
          <i className="ph ph-arrow-down-bold" style={s('font-size: 14px;')} />
          Add to queue
        </button>
      </div>
    </div>
  );
}
