import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../src/lib/api/client';
import { clearSession, getAccessToken, getAuthSnapshot } from '../../src/lib/api/auth';
import { resetMockState } from '../../src/mocks/state';

describe('auth flow and user persistence', () => {
  beforeEach(() => {
    clearSession();
    resetMockState();
  });

  it('allows registering a user and immediately signs them in', async () => {
    const email = `newuser_${Date.now()}@example.com`;
    const password = 'securePassword123';

    const tokens = await api.register(email, password);
    expect(tokens.accessToken).toBeDefined();
    expect(tokens.refreshToken).toBeDefined();

    // Now sign out
    clearSession();
    expect(getAccessToken()).toBeNull();
    expect(getAuthSnapshot().authenticated).toBe(false);

    // Sign back in with the same email and password
    const loginTokens = await api.login(email, password);
    expect(loginTokens.accessToken).toBeDefined();
  });

  it('preserves registered accounts across state resets or page reloads', async () => {
    const email = `persisted_${Date.now()}@example.com`;
    const password = 'anotherPassword123';

    await api.register(email, password);
    clearSession();

    // Simulate page reload / HMR / worker re-import
    resetMockState({ seedFiles: true });

    // The registered account should still be able to sign in
    const loginTokens = await api.login(email, password);
    expect(loginTokens.accessToken).toBeDefined();
  });
});

