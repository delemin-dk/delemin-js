# delemin for JavaScript and TypeScript

The official TypeScript SDK for **deleminAPI** – official data on Danish companies from the public registers: every company
in the Danish company register (CVR), annual reports filed with Erhvervsstyrelsen (normalised over the years), owners and
management, share capital and capital changes, notices in Statstidende, properties, public contracts and grants.

- Every operation in [the OpenAPI document](https://delemin.com/api/v1/openapi.json), typed from it – parameters and responses.
- An API key or an OAuth 2.1 bearer token (»Log ind med delemin«).
- Retries on HTTP 429 and 503 that honour `Retry-After`; the credits each call cost and the key's remaining quota.
- No run-time dependencies. ESM and CommonJS. Node 18+, Deno, Bun and browsers (any runtime with `fetch`).

## Install

```bash
npm install @delemin/sdk
```

## Use

Create a key under **API-nøgler** at https://delemin.com/app/api and keep it out of your code:

```ts
import { Delemin } from "@delemin/sdk";

const delemin = new Delemin({ apiKey: process.env.DELEMIN_API_KEY }); // or new Delemin() – reads DELEMIN_API_KEY

const company = await delemin.getCompany("59388517");
console.log(company.data.name);

// Any operation, by its operationId in the OpenAPI document:
const owners = await delemin.call("get_ownership", { cvr: "59388517" });
const hits = await delemin.call("screen_companies", { municipalities: "751", employees_min: 100 });
```

`callWithResponse()` also returns what the response headers say:

```ts
const { result, response } = await delemin.callWithResponse("get_financials", { cvr: "59388517" });
console.log(response.credits, response.rateLimit.remaining);
```

### OAuth

In an app where your users sign in with delemin, pass their access token (scope `api`) – or a function that returns a
fresh one; it is called before every request:

```ts
const delemin = new Delemin({ accessToken: () => tokens.current(), userAgent: "acme-crm/2.1" });
```

The authorization server is described at https://delemin.com/.well-known/oauth-authorization-server (authorization code
with PKCE S256; dynamic client registration and client ID metadata documents are supported).

### Errors and retries

A failed call throws `DeleminError` with `status`, `code` (e.g. `not_found`, `quota_exceeded`, `invalid_argument`) and
the API's `message`. HTTP 429 and 503 are retried up to `maxRetries` (default 3) after `Retry-After`; 502/504 and network
errors are retried for GET and DELETE only. A wait longer than `maxRetryDelayMs` (default 60 s) is not attempted – the
error is thrown instead, so a monthly quota never hangs your process.

### Prices

Calls on Pro and Team cost credits (2 for a look-up of one company, 5 for a search or a list, `ask` by use); free keys
count calls in their monthly quota instead. Prices: https://delemin.com/priser. Amounts in the data are in DKK; gross
profit is the default top line, because most small Danish companies do not disclose revenue.

## Documentation

- Developer docs: https://delemin.com/developers/docs
- API reference and OpenAPI: https://delemin.com/developers/api · https://delemin.com/api/v1/openapi.json
- deleminMCP (for AI assistants): https://delemin.com/mcp
- Terms of the data: https://delemin.com/api-vilkaar

## Development

```bash
npm install
npm run generate   # src/schema.ts and src/operations.ts from the live OpenAPI document
npm run lint       # type checks, including the examples and test/types.ts
npm test           # builds, then node --test with a stub fetch
```

Releases: raise `version` in package.json on `main`; the release workflow publishes to npm with provenance once the
repository has an npm Trusted Publisher (or the `NPM_TOKEN` secret) and the variable `NPM_PUBLISH` = `true`.

## Dansk

Det officielle TypeScript-SDK til **deleminAPI** – officielle data om danske selskaber fra de offentlige registre (CVR,
årsrapporter, ejere og ledelse, kapital, Statstidende, ejendomme, offentlige kontrakter og tilskud). Installér med
`npm install @delemin/sdk`, opret en nøgle under **API-nøgler** på https://delemin.com/app/api, og kald
`new Delemin().getCompany("59388517")`. Alle operationer i OpenAPI-dokumentet kan kaldes med `call()` og er typede.
Dokumentation: https://delemin.com/developers/docs.

---

MIT licence. The SDK is open source; the data and the service are not – see https://delemin.com/api-vilkaar.
delemin is run by delemin.tech_ ApS.
