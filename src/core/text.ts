/** Control characters, format characters and line separators: a terminal or a reader acts on them. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const VERSION = /^[\w.-]{1,40}$/;
const DATE = /^\d{4}-\d\d-\d\d$/;
const QUERY = /[?#]/;
const USER = /\/\/[^/]*@/;

/** Text of a server, safe to show: cleaned and cut. */
export const clean = (text: string, length = 100) =>
  Array.from(text.replace(UNSEEN, '')).slice(0, length).join('');

export const isVersion = (value: unknown): value is string =>
  typeof value === 'string' && VERSION.test(value);

/** True for a date from `version` on. Versions are dates, so they sort as texts. */
export const isFrom = (value: string, version: string) => DATE.test(value) && value >= version;

/** The target of a redirect without user name and query values. */
export const address = (location: string) =>
  clean((location.split(QUERY, 1)[0] as string).replace(USER, '//'), 200);
