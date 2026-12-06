import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/hanken-grotesk';
import '@fontsource-variable/geist-mono';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installSpotlight } from './components/motion/spotlight';
import { ToastProvider } from './components/ui/Toast';
import { WakeNotice } from './components/ui/WakeNotice';
import { queryClient } from './lib/query';
import './index.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

installSpotlight();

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
