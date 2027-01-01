# Power Platform Admin — MCP Server

A local [Model Context Protocol](https://modelcontextprotocol.io/) server that gives GitHub Copilot (and any MCP-compatible client) the ability to manage your Power Platform environments through natural language.

Built with TypeScript, runs over stdio, authenticates via Azure AD device code flow — no PAC CLI required. Pure REST against the [Business Application Platform API](https://learn.microsoft.com/en-us/rest/api/power-platform/).

---

## What it does

You talk to Copilot. Copilot talks to this server. The server talks to the Power Platform Admin API.

| Tool | What it does |
|---|---|
| `list_environments` | List all environments, optionally filtered by type (Developer, Sandbox, Production, Trial, Default) |
| `get_environment` | Get details of a single environment by ID or display name |
| `delete_environment` | Delete a single environment by ID. **Deletes at once, without a confirm step** |
| `bulk_delete_environments_by_type` | Find all environments of a given type, Production included, and delete them one by one. **No preview and no confirm step** |

> **Warning:** the two delete tools act on the first call. The only check is the approval your MCP client shows. A dry run and a confirm step are planned; until then, use an account that can only see environments you can afford to lose.

### Example prompts in Copilot

```
"Show me all my environments"
"List my Developer environments"
"Delete the environment called MyTestEnv"
"Delete all my Developer environments"
```

---

## Prerequisites

- **Node.js** 18+ and npm
- **VS Code** with GitHub Copilot Chat (agent mode)
- An **Azure AD tenant** with access to Power Platform admin APIs
- A Power Platform license (or admin role) on the tenant

---

## Setup

### 1. Clone and install

```bash
git clone https://github.com/Aryan-MP/powerplatform-mcp.git
cd powerplatform-mcp
npm install
```

### 2. Configure your tenant

Copy the example env file and fill in your tenant ID:

```bash
cp .env.example .env
```

```env
AZURE_TENANT_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
```

That's the only required value. The server uses Microsoft's well-known public client ID (`1950a258-227b-4e31-a9cf-717495945fc2`) by default, the one Azure PowerShell uses. Override it if you have your own app registration:

```env
AZURE_CLIENT_ID=your-custom-client-id
```

### 3. Register the MCP server in VS Code

Add this to your `.vscode/mcp.json` (create the file if it doesn't exist):

```json
{
  "servers": {
    "powerplatform": {
      "command": "npx",
      "args": ["tsx", "src/index.ts"],
      "type": "stdio"
    }
  }
}
```

> Set the `cwd` if the repo isn't in your workspace root, or use an absolute path in `args`.

### 4. Use it

Open Copilot Chat in agent mode and ask it something like:

```
Show me all my Power Platform environments
```

On first use, the server will print a device code login prompt to stderr and open your browser. Sign in, and you're good — the token is cached and refreshed automatically for the rest of the session.

---

## Project structure

```
powerplatform-mcp/
├── src/
│   ├── index.ts          # Server entry point — wires up stdio transport
│   ├── auth.ts           # Device code OAuth flow + token cache/refresh
│   ├── environments.ts   # Power Platform Admin API client
│   └── tools.ts          # MCP tool definitions
├── .env.example           # Template for your config
├── mcp.json               # MCP server descriptor
├── package.json
└── tsconfig.json
```

---

## How authentication works

1. First API call triggers Azure AD **device code flow**
2. Server prints a user code to the console and opens the Microsoft login page in your browser
3. You sign in and approve
4. Access token is cached in memory (never written to disk)
5. When it expires, the refresh token is used automatically
6. If the refresh token is also dead, you get a new device code prompt

No client secrets. No certificates. No service principals. Just your browser and your credentials.

---

## API details

All calls go to:

```
https://api.bap.microsoft.com/providers/Microsoft.BusinessAppPlatform
```

API version: `2021-04-01`

The server handles:

- **429** — exponential backoff retry (up to 3 attempts)
- **Bulk delete partial failures** — continues through errors, reports a summary at the end

---

## Scripts

```bash
npm run build    # Compile TypeScript → dist/
npm run start    # Run the compiled server
npm run dev      # Run directly with tsx (no compile step)
```

---

## Troubleshooting

**"AZURE_TENANT_ID is not configured"**
You didn't create the `.env` file or left the placeholder value. Run `cp .env.example .env` and set your real tenant ID.

**Device code prompt doesn't appear**
Check the terminal output in VS Code — the login URL and code are printed to stderr. If the browser didn't open automatically, copy the URL manually.

**403 on API calls**
Your account needs Power Platform admin permissions (System Administrator, or Dynamics 365 admin / Power Platform admin role in Azure AD).

**429 errors / slow responses**
The server retries with backoff automatically. If you're hitting rate limits consistently, space out your requests.

---

## License

MIT
