// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

// Access values a metadata lookup needs to reach the same content a download would.
import { accessArgs } from './commandBuilder';
import type { AccessState, FieldState } from './types';

const LOOKUP_FIELD_IDS = ['cookies', 'auth', 'agent', 'geo', 'proxy', 'ipv', 'client', 'sleep'];

export function lookupArgs(access: AccessState, network?: FieldState): string[] {
  return accessArgs(LOOKUP_FIELD_IDS, access, network);
}
