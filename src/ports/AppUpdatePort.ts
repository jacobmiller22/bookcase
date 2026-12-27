export type AppUpdateCheckResult =
  | { readonly status: 'update_found' }
  | { readonly status: 'up_to_date' }
  | { readonly status: 'offline' }
  | { readonly status: 'unavailable'; readonly reason: string }
  | { readonly status: 'error'; readonly message: string };

export interface AppUpdatePort {
  checkForUpdate(): Promise<AppUpdateCheckResult>;
}
