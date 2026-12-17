// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

/// <reference types="vite/client" />

import type { YtDlpGuiApi } from '@shared/ipc';

declare global {
  interface Window {
    ytdlpgui: YtDlpGuiApi;
  }
}

export {};
