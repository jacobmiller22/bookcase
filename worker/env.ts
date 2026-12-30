import type { Env as CloudflareConfigEnv } from '../cloudflare.config';
import type { UserRow } from './db/types';

/**
 * Typed Cloudflare Worker environment bindings, inferred from `cloudflare.config.ts`
 * with optional OAuth secrets and an optional `ASSETS` fetcher.
 */
export interface Env extends CloudflareConfigEnv {
  ASSETS?: Fetcher;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

export interface AppVariables {
  authUser: UserRow | null;
  sessionTokenHash: string | null;
}

export interface AppBindings {
  Bindings: Env;
  Variables: AppVariables;
}
