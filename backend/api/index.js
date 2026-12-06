// The application bundle is produced by tsup (see tsup.config.ts) and copied
// into api/build by the build command, because Vercel only accepts functions
// under api/ and the sources use extensionless imports the runtime can't resolve.
import handler from './build/api.js';

export default handler;
