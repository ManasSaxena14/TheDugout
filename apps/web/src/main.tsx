import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/hanken-grotesk';
import '@fontsource-variable/geist-mono';
import displayFont from '@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2?url';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installSpotlight } from './components/motion/spotlight';
import { ToastProvider } from './components/ui/Toast';
import { WakeNotice } from './components/ui/WakeNotice';
import { prefetchCurrentUser } from './lib/auth';
import { queryClient } from './lib/query';
import { wakeServer } from './lib/server-wake';
import './index.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

installSpotlight();

// The front door needs to know who is visiting before it can draw anything; ask now, and fetch
// the landing page alongside, rather than one after the other once the router has started
void prefetchCurrentUser(queryClient);
// The server, database and Redis may be asleep: start waking them before anyone needs them
wakeServer();
// Headlines are set in the display face, which the browser would only discover once it lays out
// the first heading
const preload = Object.assign(document.createElement('link'), {
  rel: 'preload',
  as: 'font',
  type: 'font/woff2',
  crossOrigin: 'anonymous',
  href: displayFont,
});
document.head.append(preload);
if (window.location.pathname === '/') void import('./pages/landing/LandingPage');

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <App />
        <WakeNotice />
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
