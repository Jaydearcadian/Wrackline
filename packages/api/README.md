# @wrackline/api

HTTP API over the Wrackline SDK, with an OpenAPI 3.0 document (`@wrackline/api/openapi.json`). **Testnet only,
unaudited.** It never holds a key, never signs and never accepts an RPC URL from a caller. Reads and `prepare` routes
are always on; the one write route broadcasts a transaction the caller already signed and is off unless
`WRACKLINE_ENABLE_WRITE=1`.

```bash
npx @wrackline/api          # http://127.0.0.1:8787
```

Safe defaults: loopback bind and loopback-only Host allowlist (`WRACKLINE_ALLOWED_HOSTS` for a public hostname), CORS
closed, `CORS=*` with writes refused, a per-client cost-weighted read budget (429 with `Retry-After`), a 15 s deadline per
request that also stops its RPC calls (504), tight Node server timeouts, a 20 KiB body limit, and one secret-free JSON
log line per request on stderr. Embed it with `createApp(options)` (a Hono app) or `startServer(options)`.

ESM only, Node 20+. Every setting and route:
[docs/DEVELOPERS.md](https://github.com/Jaydearcadian/Wrackline/blob/main/docs/DEVELOPERS.md#http-api-wracklineapi).

MIT licensed.
