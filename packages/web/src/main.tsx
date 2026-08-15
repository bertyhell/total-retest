import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Runs and results change while you watch them, so a short stale time
      // keeps the UI honest without a websocket.
      staleTime: 2_000,
      retry: (failureCount, error) =>
        // Never retry an auth failure: it will not start working, and retrying
        // just delays the redirect to the login screen.
        !(error instanceof Error && error.message.includes('session has expired')) &&
        failureCount < 2,
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
