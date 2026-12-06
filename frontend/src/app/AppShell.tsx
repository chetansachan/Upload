import { useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  FileDirectoryIcon,
  GearIcon,
  GraphIcon,
  HomeIcon,
  ServerIcon,
  SignOutIcon,
  ThreeBarsIcon,
  UploadIcon,
  WebhookIcon,
  XIcon,
} from '@primer/octicons-react';
import clsx from 'clsx';
import { Button, IconButton } from '../design-system/components/ui';
import { Popover } from '../design-system/components/overlays';
import { QuotaMeter } from '../features/shared/QuotaMeter';
import { UploadPickerProvider } from '../features/shared/UploadButton';
import { UploadTray } from '../features/uploads/UploadTray';
import { useAuth } from '../lib/api/useAuth';
import { clearSession } from '../lib/api/auth';
import { useUsageQuery } from '../lib/query/files';
import { uploadManager } from '../lib/uploads/instance';
import { ACCEPT_ATTRIBUTE } from '../lib/uploads/limits';
import { gsap, useGSAP } from '../motion/gsap';
import { dur, ease } from '../motion/tokens';
import { useReducedMotion } from '../motion/primitives';
import styles from './app.module.css';

const NAV = [
  { to: '/', label: 'Home', icon: HomeIcon, end: true },
  { to: '/files', label: 'Files', icon: FileDirectoryIcon },
  { to: '/uploads', label: 'Uploads', icon: UploadIcon },
  { to: '/webhooks', label: 'Webhooks', icon: WebhookIcon },
  { to: '/usage', label: 'Usage', icon: GraphIcon },
  { to: '/admin', label: 'Admin', icon: ServerIcon, adminOnly: true },
  { to: '/settings', label: 'Settings', icon: GearIcon },
];

function RouteFade() {
  const location = useLocation();
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      if (reduced || !ref.current) return;
      gsap.fromTo(ref.current, { opacity: 0, y: 4 }, { opacity: 1, y: 0, duration: dur.fast, ease: ease.standard });
    },
    { dependencies: [location.pathname, reduced] },
  );

  return (
    <div ref={ref} className={styles.content}>
      <Outlet />
    </div>
  );
}

export function AppShell() {
  const auth = useAuth();
  const usage = useUsageQuery();
  const navigate = useNavigate();
  const [navOpen, setNavOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const navItems = NAV.filter((item) => !item.adminOnly || auth.role === 'admin');
  const email = auth.email ?? 'Signed in';
  const initial = email.slice(0, 1).toUpperCase();

  const openPicker = () => fileInput.current?.click();

  return (
    <div className={styles.shell}>
      <div className="skip-links">
        <a href="#main">Skip to main content</a>
        <a href="#uploads">Skip to uploads</a>
      </div>

      <IconButton
        label={navOpen ? 'Close navigation' : 'Open navigation'}
        className={styles.menuButton}
        onClick={() => setNavOpen((current) => !current)}
        aria-expanded={navOpen}
        aria-controls="primary-nav"
      >
        {navOpen ? <XIcon size={16} /> : <ThreeBarsIcon size={16} />}
      </IconButton>

      {navOpen ? (
        <button className={styles.scrim} aria-label="Close navigation" onClick={() => setNavOpen(false)} />
      ) : null}

      <UploadPickerProvider value={openPicker}>
        <aside className={clsx(styles.sidebar, navOpen && styles.sidebarOpen)}>
          <div>
            <header className={styles.brand}>
              <Link to="/" className={styles.brandLink}>
                <span className={styles.brandMark} aria-hidden="true" />
                <span className={styles.brandName}>Fileflow</span>
              </Link>
              <input
                ref={fileInput}
                type="file"
                multiple
                accept={ACCEPT_ATTRIBUTE}
                className="visually-hidden"
                aria-label="Upload files"
                data-testid="global-upload-input"
                onChange={(event) => {
                  if (event.target.files) uploadManager.add(Array.from(event.target.files));
                  event.target.value = '';
                }}
              />
            </header>

            <nav id="primary-nav" aria-label="Primary">
              <ul className={styles.navList}>
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.end}
                        className={({ isActive }) => clsx(styles.navLink, isActive && styles.navActive)}
                        onClick={() => setNavOpen(false)}
                      >
                        <Icon size={16} />
                        <span>{item.label}</span>
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>

          <div className={styles.sidebarFoot}>
            {usage.data ? <QuotaMeter usage={usage.data} compact /> : null}
            <Popover
              trigger={
                <button type="button" className={styles.accountTrigger} aria-label="Account menu">
                  <span className={styles.avatar} aria-hidden="true">
                    {initial}
                  </span>
                  <span className={styles.email}>{email}</span>
                </button>
              }
            >
              <div className={styles.account}>
                <p className={styles.accountEmail}>{email}</p>
                <p className={styles.accountRole}>{auth.role ?? 'user'}</p>
                <Link to="/settings" className={styles.accountLink}>
                  Settings
                </Link>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<SignOutIcon size={14} />}
                  onClick={() => {
                    clearSession();
                    navigate('/login');
                  }}
                >
                  Sign out
                </Button>
              </div>
            </Popover>
          </div>
        </aside>

        <main id="main" className={styles.main} tabIndex={-1}>
          <RouteFade />
        </main>
      </UploadPickerProvider>

      <div id="uploads">
        <UploadTray />
      </div>
    </div>
  );
}
