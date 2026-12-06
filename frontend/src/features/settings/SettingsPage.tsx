import { Link, useNavigate } from 'react-router-dom';
import { Button, Card, Select } from '../../design-system/components/ui';
import { Switch } from '../../design-system/components/overlays';
import { clearSession } from '../../lib/api/auth';
import { useAuth } from '../../lib/api/useAuth';
import { usePreferences } from '../../lib/preferences';
import styles from './settings.module.css';

export function SettingsPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const preferences = usePreferences();

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Settings</h1>
          <p className="page-subtitle">Profile and console preferences.</p>
        </div>
      </header>

      <Card>
        <h2>Profile</h2>
        <dl className={styles.profile}>
          <div>
            <dt>Email</dt>
            <dd>{auth.email ?? 'Unknown'}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd className={styles.capitalize}>{auth.role ?? 'user'}</dd>
          </div>
        </dl>
        <div className={styles.linkRow}>
          <Link to="/usage">Storage usage</Link>
          <Link to="/webhooks">Webhooks</Link>
        </div>
      </Card>

      <Card>
        <h2>Preferences</h2>
        <div className={styles.preferenceGrid}>
          <label className={styles.selectRow}>
            <span>
              <span className={styles.preferenceLabel}>Motion</span>
              <span className={styles.preferenceHint}>
                Following your OS setting is recommended. Reduced motion skips transforms and loops.
              </span>
            </span>
            <Select
              aria-label="Motion preference"
              value={preferences.reduceMotion}
              onChange={(event) =>
                preferences.setReduceMotion(event.target.value as 'system' | 'reduce' | 'allow')
              }
            >
              <option value="system">Follow system</option>
              <option value="reduce">Reduce motion</option>
              <option value="allow">Allow motion</option>
            </Select>
          </label>

          <Switch
            label="Single-key shortcuts"
            description="Turn off key shortcuts if they interfere with your input device."
            checked={preferences.shortcutsEnabled}
            onCheckedChange={preferences.setShortcutsEnabled}
          />
          <Switch
            label="Pause live updates"
            description="Stops polling for processing files. Use Refresh to update manually."
            checked={preferences.pauseLiveUpdates}
            onCheckedChange={preferences.setPauseLiveUpdates}
          />
        </div>
      </Card>

      <Card>
        <h2>Session</h2>
        <div className={styles.linkRow}>
          <Button
            variant="secondary"
            onClick={() => {
              clearSession();
              navigate('/login');
            }}
          >
            Sign out
          </Button>
        </div>
      </Card>
    </div>
  );
}
