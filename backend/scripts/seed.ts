import { loadConfig } from '../src/config/env';
import { createDb } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import { createUser, findUserByEmail } from '../src/modules/users/service';

const config = loadConfig();
await runMigrations(config.DATABASE_URL);

const { db } = createDb(config);
try {
  for (const [email, role] of [
    ['user@example.com', 'user'],
    ['admin@example.com', 'admin'],
  ] as const) {
    const existing = await findUserByEmail(db, email);
    if (existing) {
      console.log(`User ${email} already exists`);
      continue;
    }
    await createUser(db, {
      email,
      password: 'password123',
      quotaBytes: config.DEFAULT_QUOTA_BYTES,
      role,
    });
    console.log(`Created ${role} ${email} (password: password123)`);
  }
} finally {
  await db.destroy();
}
