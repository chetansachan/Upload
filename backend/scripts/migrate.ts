import { loadConfig } from '../src/config/env';
import { runMigrations } from '../src/db/migrate';

const config = loadConfig();
runMigrations(config.DATABASE_URL)
  .then((applied) => {
    console.log(applied.length ? `Applied migrations: ${applied.join(', ')}` : 'No migrations to apply');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Migration failed', error);
    process.exit(1);
  });
