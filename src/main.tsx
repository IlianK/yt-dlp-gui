// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import React from 'react';
import ReactDOM from 'react-dom/client';
import '@phosphor-icons/web/regular';
import './styles/nocturne.css';
import './styles/app.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
