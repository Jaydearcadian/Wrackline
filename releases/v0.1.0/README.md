# Wrackline v0.1.0 (testnet)

**This is the first release.** The latest npm version is 0.2.0, which targets the auto gate (the callback pays the
recipient). The files here are 0.1.0, for the earlier gate, where a separate `release` paid. To install exactly this
release: `npm i @wrackline/sdk@0.1.0 viem`.

The SDK, MCP server and HTTP API are on npm:

```bash
npm i @wrackline/sdk viem
npx -y @wrackline/mcp
npx -y @wrackline/api
```

The tarballs in this folder are the same SDK and the same code for the MCP server and the API. They are kept for
installing without the npm registry:

```bash
R=https://raw.githubusercontent.com/Jaydearcadian/Wrackline/v0.1.0/releases/v0.1.0
npm i $R/wrackline-sdk-0.1.0.tgz viem
npx -y $R/wrackline-mcp-0.1.0.tgz
npx -y $R/wrackline-api-0.1.0.tgz
```

Check them against `SHA256SUMS`. The `wrackline-sdk-0.1.0.tgz` file is byte for byte the one published to npm. In the MCP
and API tarballs here, the `@wrackline/*` dependencies point at these same URLs. The npm versions of those two packages
use `^0.1.0` for those dependencies instead, so their checksums differ from these files by that one package.json change.

Testnet only, test tokens only. Nothing here signs or holds a key.
