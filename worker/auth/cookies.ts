import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppBindings } from '../env';

export const HTTPS_SESSION_COOKIE_NAME = '__Host-bookcase_session';
export const HTTP_SESSION_COOKIE_NAME = 'bookcase_session';
export const OAUTH_STATE_COOKIE_NAME = 'bookcase_oauth_state';

export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const OAUTH_STATE_MAX_AGE_SECONDS = 10 * 60; // 10 minutes

export function isHttpsRequest(requestUrl: string): boolean {
  return new URL(requestUrl).protocol === 'https:';
}

export function getSessionCookieName(requestUrl: string): string {
  return isHttpsRequest(requestUrl) ? HTTPS_SESSION_COOKIE_NAME : HTTP_SESSION_COOKIE_NAME;
}

export function readSessionTokenFromCookie(c: Context<AppBindings>): string | null {
  const primary = getSessionCookieName(c.req.url);
  const secondary =
    primary === HTTPS_SESSION_COOKIE_NAME ? HTTP_SESSION_COOKIE_NAME : HTTPS_SESSION_COOKIE_NAME;

  return getCookie(c, primary) ?? getCookie(c, secondary) ?? null;
}

export function setSessionCookie(c: Context<AppBindings>, token: string): void {
  const secure = isHttpsRequest(c.req.url);
  const name = getSessionCookieName(c.req.url);

  setCookie(c, name, token, {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(c: Context<AppBindings>): void {
  const secure = isHttpsRequest(c.req.url);
  deleteCookie(c, HTTPS_SESSION_COOKIE_NAME, {
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Lax',
  });
  deleteCookie(c, HTTP_SESSION_COOKIE_NAME, {
    path: '/',
    secure,
    httpOnly: true,
    sameSite: 'Lax',
  });
}

export function setOAuthStateCookie(
  c: Context<AppBindings>,
  state: string,
  sameSite: 'None' | 'Lax',
): void {
  const secure = sameSite === 'None' ? true : isHttpsRequest(c.req.url);
  setCookie(c, OAUTH_STATE_COOKIE_NAME, state, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
    maxAge: OAUTH_STATE_MAX_AGE_SECONDS,
  });
}

export function readOAuthStateCookie(c: Context<AppBindings>): string | null {
  return getCookie(c, OAUTH_STATE_COOKIE_NAME) ?? null;
}

export function clearOAuthStateCookie(
  c: Context<AppBindings>,
  sameSite: 'None' | 'Lax',
): void {
  const secure = sameSite === 'None' ? true : isHttpsRequest(c.req.url);
  deleteCookie(c, OAUTH_STATE_COOKIE_NAME, {
    path: '/',
    secure,
    httpOnly: true,
    sameSite,
  });
}
