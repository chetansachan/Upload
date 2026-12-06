import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, Outlet, useLocation, useParams } from 'react-router-dom';
import { AppShell } from './AppShell';
import { useAuth } from '../lib/api/useAuth';
import { Spinner } from '../design-system/components/ui';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { HomePage } from '../features/home/HomePage';
import { LibraryPage } from '../features/library/LibraryPage';
import { UploadsPage } from '../features/uploads/UploadsPage';
import { SettingsPage } from '../features/settings/SettingsPage';

const FileDetailPage = lazy(() =>
  import('../features/file-detail/FileDetailPage').then((module) => ({ default: module.FileDetailPage })),
);
const WebhooksPage = lazy(() =>
  import('../features/webhooks/WebhooksPage').then((module) => ({ default: module.WebhooksPage })),
);
const UsagePage = lazy(() =>
  import('../features/usage/UsagePage').then((module) => ({ default: module.UsagePage })),
);
const AdminPage = lazy(() =>
  import('../features/admin/AdminPage').then((module) => ({ default: module.AdminPage })),
);

function Loading() {
  return (
    <div className="page" role="status" aria-label="Loading">
      <Spinner size={20} />
    </div>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const location = useLocation();
  if (!auth.ready) return <Loading />;
  if (!auth.authenticated) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (!auth.ready) return <Loading />;
  if (!auth.authenticated) return <Navigate to="/login" replace />;
  if (auth.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}

function MockAssetDownload() {
  const { fileId, variant } = useParams<{ fileId: string; variant: string }>();
  const [status, setStatus] = useState<string>('Preparing download...');

  useEffect(() => {
    if (!fileId || !variant) return;
    const url = `/mock/assets/${encodeURIComponent(fileId)}/${encodeURIComponent(variant)}`;
    fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new Error(`Download failed with status ${response.status}`);
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = `file-${fileId}-${variant}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setStatus('Download started.');
        setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
      })
      .catch((err) => {
        setStatus(`Could not download file: ${err instanceof Error ? err.message : String(err)}`);
      });
  }, [fileId, variant]);

  return (
    <div style={{ padding: '48px', textAlign: 'center', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <p style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>{status}</p>
    </div>
  );
}

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/register', element: <RegisterPage /> },
  { path: '/mock/assets/:fileId/:variant', element: <MockAssetDownload /> },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <HomePage /> },
      { path: 'files', element: <LibraryPage /> },
      {
        path: 'files/:id',
        element: (
          <Page>
            <FileDetailPage />
          </Page>
        ),
      },
      { path: 'uploads', element: <UploadsPage /> },
      {
        path: 'webhooks',
        element: (
          <Page>
            <WebhooksPage />
          </Page>
        ),
      },
      {
        path: 'usage',
        element: (
          <Page>
            <UsagePage />
          </Page>
        ),
      },
      {
        path: 'admin',
        element: (
          <RequireAdmin>
            <Page>
              <AdminPage />
            </Page>
          </RequireAdmin>
        ),
      },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);

export function AuthLayoutShell() {
  return <Outlet />;
}
