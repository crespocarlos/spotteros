import type { ScratchDb } from '../db/testing/scratch.ts';
import { makeScratchDb, serveScratchDb } from '../db/testing/scratch.ts';

/**
 * A migrated in-process Postgres (PGlite) built with the real migration runner.
 * With `serve: true` it also listens on a local port, and `url` is a DATABASE_URL a child
 * process (the CLIs) can connect to over the real wire protocol.
 */
export async function makeDb({ serve = false }: { serve?: boolean } = {}): Promise<{
  db: ScratchDb;
  url: string;
  close: () => Promise<void>;
}> {
  const db = await makeScratchDb();
  const server = serve ? await serveScratchDb(db) : null;
  return {
    db,
    url: server?.url ?? '',
    close: async () => {
      await server?.stop();
      await db.close();
    },
  };
}
