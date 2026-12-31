import type { operations } from "./schema.js";
import { OPERATIONS, type OperationId, type OperationInfo } from "./operations.js";

export const DEFAULT_BASE_URL = "https://delemin.com/api/v1";
export const SDK_VERSION = "0.2.2";

type Never<T> = [T] extends [never] ? true : [T] extends [undefined] ? true : false;
type Op<K extends OperationId> = K extends keyof operations ? operations[K] : never;
type PathOf<O> = O extends { parameters: { path: infer P } } ? (Never<P> extends true ? unknown : P) : unknown;
type QueryOf<O> = O extends { parameters: { query?: infer Q } } ? (Never<Q> extends true ? unknown : NonNullable<Q>) : unknown;
type BodyOf<O> = O extends { requestBody: { content: { "application/json": infer B } } }
  ? B
  : O extends { requestBody?: { content: { "application/json": infer B } } } ? Partial<B> : unknown;

/** The arguments of an operation: its path parameters, query parameters and JSON body fields, in one object. */
export type OperationParams<K extends OperationId> = PathOf<Op<K>> & QueryOf<Op<K>> & BodyOf<Op<K>>;

/** The JSON a successful call returns (HTTP 200 or 201). */
export type OperationResult<K extends OperationId> = Op<K> extends { responses: { 200: { content: { "application/json": infer R } } } }
  ? R
  : Op<K> extends { responses: { 201: { content: { "application/json": infer R } } } } ? R : unknown;

/** What the response headers say about the call's cost and the key's quota. */
export interface ResponseInfo {
  status: number;
  /** Credits the call cost (0 on Free). */
  credits: number | null;
  rateLimit: {
    limit: number | null;
    remaining: number | null;
    dailyLimit: number | null;
    dailyRemaining: number | null;
  };
  requestId: string | null;
  headers: Headers;
}

export type TokenSource = string | (() => string | Promise<string>);

export interface DeleminOptions {
  /** An API key (dlm_…) from https://delemin.com/app/api. Defaults to the DELEMIN_API_KEY environment variable. */
  apiKey?: string;
  /** An OAuth 2.1 access token with scope »api«, or a function that returns a fresh one (called before every request). */
  accessToken?: TokenSource;
  /** Defaults to https://delemin.com/api/v1. */
  baseUrl?: string;
  /** A fetch implementation (defaults to the global fetch – Node 18+, Deno, Bun, browsers). */
  fetch?: typeof fetch;
  /** Retries after HTTP 429 and 503 (honouring Retry-After), and after 502/504 or a network error on GET. Default 3. */
  maxRetries?: number;
  /** Never wait longer than this for one retry (milliseconds). Default 60,000. */
  maxRetryDelayMs?: number;
  /** Abort a request after this many milliseconds. Default 60,000; ask analyses can take longer – raise it for those. */
  timeoutMs?: number;
  /** Appended to the User-Agent (Node) so delemin can tell your integration apart. */
  userAgent?: string;
}

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** An error answer from deleminAPI (or a network failure after the last retry, status 0). */
export class DeleminError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body: unknown;
  readonly headers: Headers | null;
  constructor(status: number, code: string, message: string, body: unknown, headers: Headers | null) {
    super(message);
    this.name = "DeleminError";
    this.status = status;
    this.code = code;
    this.body = body;
    this.headers = headers;
  }
}

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason); }, { once: true });
  });

/** Retry-After as seconds or an HTTP date → milliseconds, or null. */
export function retryAfterMs(value: string | null, now: number = Date.now()): number | null {
  if (!value) return null;
  const s = Number(value);
  if (Number.isFinite(s)) return Math.max(0, s * 1000);
  const d = Date.parse(value);
  return Number.isNaN(d) ? null : Math.max(0, d - now);
}

const num = (h: Headers, name: string): number | null => {
  const v = h.get(name);
  if (v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function readMeta(res: Response): ResponseInfo {
  const h = res.headers;
  return {
    status: res.status,
    credits: num(h, "x-delemin-credits"),
    rateLimit: {
      limit: num(h, "x-ratelimit-limit"),
      remaining: num(h, "x-ratelimit-remaining"),
      dailyLimit: num(h, "x-ratelimit-daily-limit"),
      dailyRemaining: num(h, "x-ratelimit-daily-remaining"),
    },
    requestId: h.get("x-request-id"),
    headers: h,
  };
}

function envKey(): string | undefined {
  const p = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return p?.env?.DELEMIN_API_KEY;
}

/**
 * A client for deleminAPI. Every operation in the OpenAPI document is available through `call(operationId, params)`,
 * typed from the document; the common ones also have their own method.
 *
 * ```ts
 * const delemin = new Delemin({ apiKey: process.env.DELEMIN_API_KEY });
 * const company = await delemin.getCompany("59388517");
 * ```
 */
export class Delemin {
  private readonly token: TokenSource;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly maxRetryDelayMs: number;
  private readonly timeoutMs: number;
  private readonly userAgent: string;

  constructor(options: DeleminOptions = {}) {
    const token = options.accessToken ?? options.apiKey ?? envKey();
    if (!token) throw new DeleminError(0, "missing_key", "Pass apiKey or accessToken (or set DELEMIN_API_KEY).", null, null);
    this.token = token;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    const f = options.fetch ?? globalThis.fetch;
    if (!f) throw new Error("No fetch available – pass options.fetch (Node 18 or later has one built in).");
    this.fetchImpl = f.bind(globalThis);
    this.maxRetries = options.maxRetries ?? 3;
    this.maxRetryDelayMs = options.maxRetryDelayMs ?? 60_000;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.userAgent = `delemin-js/${SDK_VERSION}${options.userAgent ? ` ${options.userAgent}` : ""}`;
  }

  /** Calls any deleminAPI operation by its operationId. Path, query and body fields go in one object. */
  async call<K extends OperationId>(operation: K, params?: OperationParams<K>, options?: RequestOptions): Promise<OperationResult<K>> {
    return (await this.callWithResponse(operation, params, options)).result;
  }

  /** As call(), plus what the response headers say: the credits the call cost and the key's remaining quota. */
  async callWithResponse<K extends OperationId>(
    operation: K, params?: OperationParams<K>, options: RequestOptions = {},
  ): Promise<{ result: OperationResult<K>; response: ResponseInfo }> {
    const info: OperationInfo | undefined = (OPERATIONS as Record<string, OperationInfo>)[operation];
    if (!info) throw new DeleminError(0, "invalid_argument", `Unknown operation: ${String(operation)}`, null, null);
    const args = { ...(params as Record<string, unknown> | undefined) };
    let path = info.path;
    for (const name of info.pathParams) {
      const v = args[name];
      if (v === undefined || v === null || v === "") throw new DeleminError(0, "invalid_argument", `${operation}: ${name} is required`, null, null);
      path = path.replace(`{${name}}`, encodeURIComponent(String(v)));
      delete args[name];
    }
    const query = new URLSearchParams();
    for (const name of info.queryParams) {
      const v = args[name];
      delete args[name];
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) query.set(name, v.join(","));
      else if (typeof v === "object") query.set(name, JSON.stringify(v));
      else query.set(name, String(v));
    }
    const body = info.body ? args : undefined;
    // an argument the operation does not have is a slip of the pen: without this the call would go through – and cost – without it
    const unknown = body ? [] : Object.keys(args).filter(k => args[k] !== undefined && args[k] !== null);
    if (unknown.length) throw new DeleminError(0, "invalid_argument", `${operation}: unknown parameter(s) ${unknown.sort().join(", ")}`, null, null);
    return this.request(info.method, path + (query.size ? `?${query}` : ""), body, options) as Promise<{ result: OperationResult<K>; response: ResponseInfo }>;
  }

  /** Sends one request to a path under the base URL (e.g. "/companies/59388517"), with retries. */
  async request(method: string, path: string, body?: unknown, options: RequestOptions = {}): Promise<{ result: unknown; response: ResponseInfo }> {
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const idempotent = method === "GET" || method === "DELETE";
    for (let attempt = 0; ; attempt++) {
      const token = typeof this.token === "function" ? await this.token() : this.token;
      const headers: Record<string, string> = { authorization: `Bearer ${token}`, accept: "application/json" };
      if (body !== undefined) headers["content-type"] = "application/json";
      if (typeof (globalThis as { window?: unknown }).window === "undefined") headers["user-agent"] = this.userAgent;
      const timeout = AbortSignal.timeout(options.timeoutMs ?? this.timeoutMs);
      const signal = options.signal ? anySignal([options.signal, timeout]) : timeout;
      let res: Response;
      try {
        res = await this.fetchImpl(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
      } catch (err) {
        if (options.signal?.aborted) throw err;
        if (idempotent && attempt < this.maxRetries) { await sleep(this.backoff(attempt), options.signal); continue; }
        throw new DeleminError(0, "network_error", `Request failed: ${(err as Error)?.message ?? err}`, null, null);
      }
      const retryable = res.status === 429 || res.status === 503 || (idempotent && (res.status === 502 || res.status === 504));
      if (retryable && attempt < this.maxRetries) {
        const wait = retryAfterMs(res.headers.get("retry-after")) ?? this.backoff(attempt);
        if (wait <= this.maxRetryDelayMs) {
          await res.body?.cancel().catch(() => undefined);
          await sleep(wait, options.signal);
          continue;
        }
      }
      const text = await res.text();
      let data: unknown = null;
      if (text) { try { data = JSON.parse(text); } catch { data = text; } }
      if (!res.ok) {
        const e = (data as { error?: { code?: string; message?: string } } | null)?.error;
        throw new DeleminError(res.status, e?.code ?? `http_${res.status}`, e?.message ?? `HTTP ${res.status}`, data, res.headers);
      }
      return { result: data, response: readMeta(res) };
    }
  }

  private backoff(attempt: number): number {
    return Math.min(this.maxRetryDelayMs, 1000 * 2 ** attempt + Math.floor(Math.random() * 250));
  }

  // The common operations, with plain arguments.

  /** Company profile by CVR number (2 credits on Pro/Team). */
  getCompany(cvr: string, options?: RequestOptions) {
    return this.call("get_company", { cvr } as OperationParams<"get_company">, options);
  }

  /** Search by name, CVR number, ISIN, BIC, GLN or address (5 credits on Pro/Team). */
  searchCompanies(q: string, params: Omit<OperationParams<"search_companies">, "q"> = {} as never, options?: RequestOptions) {
    return this.call("search_companies", { ...params, q } as OperationParams<"search_companies">, options);
  }

  /** The company's annual statements, normalised over the years. */
  getFinancials(cvr: string, params: Omit<OperationParams<"get_financials">, "cvr"> = {} as never, options?: RequestOptions) {
    return this.call("get_financials", { ...params, cvr } as OperationParams<"get_financials">, options);
  }

  /** The company's events, newest first – annual reports, capital changes, notices, management changes. */
  getCompanyEvents(cvr: string, params: Omit<OperationParams<"get_company_events">, "cvr"> = {} as never, options?: RequestOptions) {
    return this.call("get_company_events", { ...params, cvr } as OperationParams<"get_company_events">, options);
  }

  /** A question in Danish, answered with delemin's own engine (priced by use – see https://delemin.com/priser). */
  ask(question: string, params: Omit<OperationParams<"ask">, "question"> = {} as never, options?: RequestOptions) {
    return this.call("ask", { ...params, question } as OperationParams<"ask">, { timeoutMs: 300_000, ...options });
  }
}

function anySignal(signals: AbortSignal[]): AbortSignal {
  const any = (AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  if (any) return any(signals);
  const c = new AbortController();
  for (const s of signals) {
    if (s.aborted) { c.abort(s.reason); break; }
    s.addEventListener("abort", () => c.abort(s.reason), { once: true });
  }
  return c.signal;
}
