import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { app } from './app';
import { attachLifecycle } from './services/store';

attachLifecycle(app, { doc: document, win: window });
void app.actions.init();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary label="Zero">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
