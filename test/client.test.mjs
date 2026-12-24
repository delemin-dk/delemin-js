// Runs against the built package (npm test builds first) with a stub fetch – no network, no key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Delemin, DeleminError, OPERATIONS, SDK_VERSION, retryAfterMs } from "../dist/esm/index.js";

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function stub(...answers) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const a = answers.shift();
    if (a instanceof Error) throw a;
    return a;
  };
  return { fetch, calls };
}

test("places path and query parameters and sends the key as a bearer token", async () => {
  const s = stub(json(200, { data: { cvr: "59388517", name: "FOSS A/S" } }, { "x-delemin-credits": "2", "x-ratelimit-remaining": "998" }));
  const d = new Delemin({ apiKey: "dlm_test", fetch: s.fetch });
  const { result, response } = await d.callWithResponse("get_company", { cvr: "59388517" });
  assert.equal(result.data.name, "FOSS A/S");
  assert.equal(response.credits, 2);
  assert.equal(response.rateLimit.remaining, 998);
  assert.equal(s.calls[0].url, "https://delemin.com/api/v1/companies/59388517");
  assert.equal(s.calls[0].init.headers.authorization, "Bearer dlm_test");
  assert.match(s.calls[0].init.headers["user-agent"], /^delemin-js\//);

  const s2 = stub(json(200, { data: { results: [] } }));
  await new Delemin({ apiKey: "k", fetch: s2.fetch }).searchCompanies("FOSS A/S", { limit: 5 });
  const u = new URL(s2.calls[0].url);
  assert.equal(u.pathname, "/api/v1/companies");
  assert.equal(u.searchParams.get("q"), "FOSS A/S");
  assert.equal(u.searchParams.get("limit"), "5");
});

test("POST operations send the remaining fields as JSON", async () => {
  const s = stub(json(200, { data: {} }));
  await new Delemin({ apiKey: "k", fetch: s.fetch }).ask("Hvor mange ApS er der i Vejle?", { limit: 3 });
  assert.equal(s.calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(s.calls[0].init.body), { limit: 3, question: "Hvor mange ApS er der i Vejle?" });
});

test("an OAuth token function is asked before every request", async () => {
  let n = 0;
  const s = stub(json(200, {}), json(200, {}));
  const d = new Delemin({ accessToken: async () => `tok${++n}`, fetch: s.fetch });
  await d.getCompany("59388517");
  await d.getCompany("59388517");
  assert.deepEqual(s.calls.map(c => c.init.headers.authorization), ["Bearer tok1", "Bearer tok2"]);
});

test("retries 429 after Retry-After, then succeeds", async () => {
  const s = stub(json(429, { error: { code: "rate_limited", message: "slow down" } }, { "retry-after": "0" }), json(200, { data: { ok: 1 } }));
  const r = await new Delemin({ apiKey: "k", fetch: s.fetch }).getCompany("59388517");
  assert.deepEqual(r, { data: { ok: 1 } });
  assert.equal(s.calls.length, 2);
});

test("gives up after maxRetries and throws the API's error", async () => {
  const s = stub(...Array.from({ length: 3 }, () => json(429, { error: { code: "quota_exceeded", message: "Monthly quota used" } }, { "retry-after": "0" })));
  await assert.rejects(new Delemin({ apiKey: "k", fetch: s.fetch, maxRetries: 2 }).getCompany("59388517"), err => {
    assert.ok(err instanceof DeleminError);
    assert.equal(err.status, 429);
    assert.equal(err.code, "quota_exceeded");
    return true;
  });
  assert.equal(s.calls.length, 3);
});

test("does not wait longer than maxRetryDelayMs", async () => {
  const s = stub(json(429, { error: { code: "rate_limited", message: "x" } }, { "retry-after": "3600" }));
  await assert.rejects(new Delemin({ apiKey: "k", fetch: s.fetch, maxRetryDelayMs: 1000 }).getCompany("59388517"), { status: 429 });
  assert.equal(s.calls.length, 1);
});

test("a 404 is not retried; a network error on GET is", async () => {
  const s = stub(json(404, { error: { code: "not_found", message: "No such company" } }));
  await assert.rejects(new Delemin({ apiKey: "k", fetch: s.fetch }).getCompany("12345678"), { code: "not_found" });
  assert.equal(s.calls.length, 1);
  const s2 = stub(new TypeError("fetch failed"), json(200, { ok: true }));
  assert.deepEqual(await new Delemin({ apiKey: "k", fetch: s2.fetch, maxRetryDelayMs: 10 }).getCompany("59388517"), { ok: true });
});

test("a missing path parameter and a missing key are refused before any request", async () => {
  const s = stub();
  await assert.rejects(new Delemin({ apiKey: "k", fetch: s.fetch }).call("get_company", {}), { code: "invalid_argument" });
  const prev = process.env.DELEMIN_API_KEY;
  delete process.env.DELEMIN_API_KEY;
  assert.throws(() => new Delemin({ fetch: s.fetch }), { code: "missing_key" });
  if (prev !== undefined) process.env.DELEMIN_API_KEY = prev;
  assert.equal(s.calls.length, 0);
});

test("an argument the operation does not have is refused before any request", async () => {
  const s = stub();
  await assert.rejects(new Delemin({ apiKey: "k", fetch: s.fetch }).call("screen_companies", { municipality: "751" }), err => err.code === "invalid_argument" && /municipality/.test(err.message));
  assert.equal(s.calls.length, 0);
});

test("the version the client tells is the package's own", async () => {
  const { readFileSync } = await import("node:fs");
  assert.equal(SDK_VERSION, JSON.parse(readFileSync("package.json", "utf8")).version);
});

test("Retry-After as seconds or a date", () => {
  assert.equal(retryAfterMs("2"), 2000);
  assert.equal(retryAfterMs(new Date(10_000).toUTCString(), 4_000), 6_000);
  assert.equal(retryAfterMs(null), null);
});

test("every operation is in the table, and CommonJS loads the same client", () => {
  assert.ok(Object.keys(OPERATIONS).length > 50);
  assert.deepEqual(OPERATIONS.get_company.pathParams, ["cvr"]);
  const cjs = createRequire(import.meta.url)("../dist/cjs/index.js");
  assert.equal(typeof cjs.Delemin, "function");
});

test("nothing public carries the old name or an em-dash", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  for (const f of ["README.md", "package.json", ...readdirSync("src").map(n => `src/${n}`)]) {
    const t = readFileSync(f, "utf8");
    assert.doesNotMatch(t, /valoer|valør|vlr_|lovable\.app/i, f);
    assert.ok(!t.includes("\u2014"), `${f} has an em-dash`);
  }
});
