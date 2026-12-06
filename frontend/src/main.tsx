import { renderApp } from './app/render';

async function enableMocks(): Promise<void> {
  const useMocks =
    import.meta.env.VITE_USE_MOCKS === 'true' ||
    (import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS !== 'false');
  if (!useMocks) return;
  try {
    const { worker } = await import('./mocks/browser');
    await worker.start({ onUnhandledRequest: 'bypass', serviceWorker: { url: '/mockServiceWorker.js' } });
  } catch (error) {
    console.warn('Mock service worker could not start; falling back to the real API.', error);
  }
}

void enableMocks().then(() => renderApp());
