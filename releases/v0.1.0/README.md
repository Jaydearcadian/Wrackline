# Wrackline v0.1.0 (testnet)

The SDK, MCP server and HTTP API as npm tarballs, built from this commit. Install them straight from GitHub:

```bash
R=https://raw.githubusercontent.com/Jaydearcadian/Wrackline/v0.1.0/releases/v0.1.0
npm i $R/wrackline-sdk-0.1.0.tgz viem
npx -y -p $R/wrackline-sdk-0.1.0.tgz -p $R/wrackline-mcp-0.1.0.tgz wrackline-mcp
npx -y -p $R/wrackline-sdk-0.1.0.tgz -p $R/wrackline-mcp-0.1.0.tgz -p $R/wrackline-api-0.1.0.tgz wrackline-api
```

Check them against `SHA256SUMS`. Testnet only, test tokens only. Nothing here signs or holds a key.
