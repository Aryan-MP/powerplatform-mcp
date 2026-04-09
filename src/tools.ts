import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  listEnvironments,
  getEnvironment,
  getEnvironmentByName,
  deleteEnvironment,
  bulkDeleteByType,
} from "./environments.js";

export function registerTools(server: McpServer): void {
  // --- list_environments ---
  server.tool(
    "list_environments",
    "List all Power Platform environments. Optionally filter by type (Developer, Sandbox, Production, Trial, Default).",
    {
      type: z
        .enum(["Developer", "Sandbox", "Production", "Trial", "Default"])
        .optional()
        .describe(
          "Filter environments by type. Leave empty to list all."
        ),
    },
    async ({ type }) => {
      try {
        const environments = await listEnvironments(type);

        if (environments.length === 0) {
          const msg = type
            ? `No ${type} environments found.`
            : "No environments found.";
          return { content: [{ type: "text", text: msg }] };
        }

        const header = type
          ? `Found ${environments.length} ${type} environment(s):`
          : `Found ${environments.length} environment(s):`;

        const table = environments
          .map(
            (env, i) =>
              `${i + 1}. **${env.displayName}**\n` +
              `   - ID: ${env.id}\n` +
              `   - Type: ${env.type}\n` +
              `   - State: ${env.state}\n` +
              `   - Region: ${env.region}\n` +
              `   - Created: ${env.createdDate}\n` +
              `   - URL: ${env.url}`
          )
          .join("\n\n");

        return {
          content: [{ type: "text", text: `${header}\n\n${table}` }],
        };
      } catch (err: any) {
        return {
          content: [{ type: "text", text: `Error: ${err.message}` }],
          isError: true,
        };
      }
    }
  );

  // --- get_environment ---
  server.tool(
    "get_environment",
    "Get details of a single Power Platform environment by its environment ID or display name.",
    {
      identifier: z
        .string()
        .describe(
          "The environment ID (GUID) or display name to look up."
        ),
    },
    async ({ identifier }) => {
      try {
        // Try by ID first (GUID format), then fall back to name search
        let env;
        const guidRegex =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

        if (guidRegex.test(identifier)) {
          try {
            env = await getEnvironment(identifier);
          } catch {
            // ID lookup failed, try by name
            env = await getEnvironmentByName(identifier);
          }
        } else {
          env = await getEnvironmentByName(identifier);
        }

        if (!env) {
          return {
            content: [
              {
                type: "text",
                text: `No environment found matching "${identifier}".`,
              },
            ],
          };
        }

        const detail =
          `**${env.displayName}**\n` +
          `- ID: ${env.id}\n` +
          `- Type: ${env.type}\n` +
          `- State: ${env.state}\n` +
          `- Region: ${env.region}\n` +
          `- Created: ${env.createdDate}\n` +
          `- URL: ${env.url}`;

        return { content: [{ type: "text", text: detail }] };
      } catch (err: any) {
        return {
          content: [{ type: "text", text: `Error: ${err.message}` }],
          isError: true,
        };
      }
    }
  );

  // --- delete_environment ---
  server.tool(
    "delete_environment",
    "Delete a single Power Platform environment by its environment ID. The environment name will be confirmed before deletion.",
    {
      environmentId: z
        .string()
        .describe("The environment ID (GUID) to delete."),
    },
    async ({ environmentId }) => {
      try {
        // Fetch environment details first to confirm
        let envInfo;
        try {
          envInfo = await getEnvironment(environmentId);
        } catch {
          return {
            content: [
              {
                type: "text",
                text: `Environment with ID "${environmentId}" not found. Please verify the ID.`,
              },
            ],
            isError: true,
          };
        }

        const result = await deleteEnvironment(environmentId);

        return {
          content: [
            {
              type: "text",
              text:
                `Deleting environment **${envInfo.displayName}** (${envInfo.id}).\n` +
                `Type: ${envInfo.type} | Region: ${envInfo.region}\n\n` +
                result,
            },
          ],
        };
      } catch (err: any) {
        return {
          content: [{ type: "text", text: `Error: ${err.message}` }],
          isError: true,
        };
      }
    }
  );

  // --- bulk_delete_environments_by_type ---
  server.tool(
    "bulk_delete_environments_by_type",
    "Bulk delete all Power Platform environments of a specific type. Lists all matching environments, then deletes them one by one. Skips environments already in Deleting state. Reports a summary at the end.",
    {
      type: z
        .enum(["Developer", "Sandbox", "Production", "Trial", "Default"])
        .default("Developer")
        .describe(
          "The environment type to bulk delete. Defaults to Developer."
        ),
    },
    async ({ type }) => {
      try {
        // First list what we're about to delete
        const environments = await listEnvironments(type);

        if (environments.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: `No ${type} environments found. Nothing to delete.`,
              },
            ],
          };
        }

        const listing = environments
          .map(
            (env, i) =>
              `${i + 1}. ${env.displayName} (${env.id}) — State: ${env.state}`
          )
          .join("\n");

        // Perform bulk delete
        const result = await bulkDeleteByType(type);

        const details = result.details
          .map((d) => {
            const icon =
              d.status === "deleted"
                ? "✅"
                : d.status === "skipped"
                  ? "⏭️"
                  : "❌";
            const suffix = d.reason ? ` — ${d.reason}` : "";
            return `${icon} ${d.displayName} (${d.id}): ${d.status}${suffix}`;
          })
          .join("\n");

        const summary =
          `**Bulk Delete Summary for ${type} environments:**\n\n` +
          `Found ${result.total} environment(s):\n${listing}\n\n` +
          `**Results:**\n${details}\n\n` +
          `**Totals:** ${result.deleted} deleted, ${result.skipped} skipped, ${result.failed} failed`;

        return { content: [{ type: "text", text: summary }] };
      } catch (err: any) {
        return {
          content: [{ type: "text", text: `Error: ${err.message}` }],
          isError: true,
        };
      }
    }
  );
}
