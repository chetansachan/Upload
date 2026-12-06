import { useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArchiveIcon,
  GearIcon,
  HomeIcon,
  LogIcon,
  SearchIcon,
  ServerIcon,
  SignOutIcon,
  ThreeBarsIcon,
  UploadIcon,
  WebhookIcon,
  XIcon,
  GraphIcon,
} from '@primer/octicons-react';
import clsx from 'clsx';
import { Button, IconButton, Input } from '../design-system/components/ui';
import { Popover } from '../design-system/components/overlays';
import { QuotaMeter } from '../features/shared/QuotaMeter';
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
  { to: '/files', label: 'Library', icon: ArchiveIcon },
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
      gsap.fromTo(ref.current, { opacity: 0, y: 4 }, { opacity: 1, y: 0, duration: dur.base, ease: ease.standard });
    },
    { dependencies: [location.pathname, reduced] },
  );

  return (
    <div ref={ref}>
      <Outlet />
    </div>
  );
}

export function AppShell() {
  const auth = useAuth();
  const usage = useUsageQuery();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const navItems = NAV.filter((item) => !item.adminOnly || auth.role === 'admin');

  return (
    <div className={styles.shell}>
      <div className="skip-links">
        <a href="#main">Skip to main content</a>
        <a href="#uploads">Skip to uploads</a>
      </div>

      <header className={styles.header}>
        <div className={styles.headerLeft}>
          <IconButton
            label={navOpen ? 'Close navigation' : 'Open navigation'}
            className={styles.menuButton}
            onClick={() => setNavOpen((current) => !current)}
            aria-expanded={navOpen}
            aria-controls="primary-nav"
          >
            {navOpen ? <XIcon size={16} /> : <ThreeBarsIcon size={16} />}
          </IconButton>
          <Link to="/" className={styles.brand}>
            <span className={styles.brandMark} aria-hidden="true">
              <GraphIcon size={18} />
            </span>
            <span className={styles.brandText}>
              <span className={styles.brandTitle}>Continuous Risk</span>
              <span className={styles.brandSubtitle}>Intelligence</span>
            </span>
          </Link>
        </div>

        <form
          className={styles.search}
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            navigate(`/files?q=${encodeURIComponent(query)}`);
          }}
        >
          <Input
            aria-label="Search files"
            placeholder="Search files"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            leadingIcon={<SearchIcon size={14} />}
          />
        </form>

        <div className={styles.headerRight}>
          <div className={styles.headerQuota}>{usage.data ? <QuotaMeter usage={usage.data} compact /> : null}</div>
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={ACCEPT_ATTRIBUTE}
            className="visually-hidden"
            aria-label="Upload files"
            onChange={(event) => {
              if (event.target.files) uploadManager.add(Array.from(event.target.files));
              event.target.value = '';
            }}
          />
          <Button
            variant="primary"
            icon={<UploadIcon size={14} />}
            aria-label="Upload files"
            onClick={() => fileInput.current?.click()}
          >
            <span className={styles.uploadLabel}>Upload files</span>
          </Button>
          <Popover
            trigger={
              <IconButton label="Account menu">
                <span className={styles.avatar} aria-hidden="true">
                  {(auth.email ?? '?').slice(0, 1).toUpperCase()}
                </span>
              </IconButton>
            }
          >
            <div className={styles.account}>
              <p className={styles.accountEmail}>{auth.email ?? 'Signed in'}</p>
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
      </header>

      <div className={styles.body}>
        {navOpen ? <button className={styles.scrim} aria-label="Close navigation" onClick={() => setNavOpen(false)} /> : null}
        <nav
          id="primary-nav"
          className={clsx(styles.sidebar, navOpen && styles.sidebarOpen)}
          aria-label="Primary"
        >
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
          <div className={styles.sidebarStorage}>
            {usage.data ? <QuotaMeter usage={usage.data} /> : <p className="small muted">Usage unavailable</p>}
          </div>
        </nav>

        <main id="main" className={styles.main} tabIndex={-1}>
          <RouteFade />
        </main>
      </div>

      <div id="uploads">
        <UploadTray />
      </div>
    </div>
  );
}
