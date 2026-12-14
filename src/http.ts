// Plain HTTP POST, replaceable: the Android app sends requests through its Java side.

export interface HttpResponse {
  status: number;
  body: string;
}

/** HTTP POST with a JSON body. */
export type PostFn = (url: string, body: string, timeoutMs: number) => Promise<HttpResponse>;

/** GET or POST with headers (Relay's API for the bridge). */
export type RequestFn = (
  method: 'GET' | 'POST',
  url: string,
  body: string | undefined,
  headers: Record<string, string>,
  timeoutMs: number,
) => Promise<HttpResponse>;

/** GET or POST via fetch (command line, tests). */
export const fetchRequest: RequestFn = async (method, url, body, headers, timeoutMs) => {
  const response = await fetch(url, {
    method,
    headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { status: response.status, body: await response.text() };
};

/** POST via fetch (command line, tests). */
export const fetchPost: PostFn = async (url, body, timeoutMs) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { status: response.status, body: await response.text() };
};

/** Error text of a request without the path of its URL: it may hold a key (RPC API key, Telegram bot token). */
export function redact(message: string, url: string): string {
  try {
    const { pathname, search } = new URL(url);
    const secret = `${pathname}${search}`;
    return secret.length > 1 ? message.split(secret).join('/…') : message;
  } catch {
    return message;
  }
}

/** Host of a URL only: many RPC URLs contain an API key. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '(ungültige URL)';
  }
}
