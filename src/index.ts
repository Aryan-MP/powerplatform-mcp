import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { config } from "dotenv";
import { registerTools } from "./tools.js";

// Load .env from the project root
config();

const server = new McpServer({
  name: "powerplatform-admin",
  version: "1.0.0",
});

registerTools(server);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Power Platform Admin MCP Server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error starting MCP server:", err.message);
  process.exit(1);
});
