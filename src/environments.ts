import axios, { AxiosError } from "axios";
import { getAccessToken } from "./auth.js";

const BAP_BASE_URL =
  "https://api.bap.microsoft.com/providers/Microsoft.BusinessAppPlatform";
const API_VERSION = "2021-04-01";
const MAX_RETRIES = 3;

export interface Environment {
  id: string;
  name: string;
  location: string;
  properties: {
    displayName: string;
    environmentSku: string;
    states: {
      management: { id: string };
      runtime?: { id: string };
    };
    createdTime: string;
    linkedEnvironmentMetadata?: {
      instanceUrl?: string;
      resourceId?: string;
    };
    provisioningState?: string;
  };
}

export interface EnvironmentSummary {
  id: string;
  displayName: string;
  type: string;
  state: string;
  region: string;
  createdDate: string;
  url: string;
}

interface ListEnvironmentsResponse {
  value: Environment[];
}

function summarize(env: Environment): EnvironmentSummary {
  return {
    id: env.name,
    displayName: env.properties.displayName,
    type: env.properties.environmentSku,
    state: env.properties.states?.management?.id ?? "Unknown",
    region: env.location,
    createdDate: env.properties.createdTime,
    url:
      env.properties.linkedEnvironmentMetadata?.instanceUrl ?? "N/A",
  };
}

async function apiRequest<T>(
  method: "GET" | "DELETE",
  path: string,
  retryCount = 0
): Promise<T> {
  const token = await getAccessToken();

  try {
    const response = await axios<T>({
      method,
      url: `${BAP_BASE_URL}${path}`,
      params: { "api-version": API_VERSION },
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });
    return response.data;
  } catch (err) {
    const axiosErr = err as AxiosError<{ error?: { message?: string } }>;
    const status = axiosErr.response?.status;

    // Handle rate limiting with exponential backoff
    if (status === 429 && retryCount < MAX_RETRIES) {
      const retryAfter = parseInt(
        axiosErr.response?.headers?.["retry-after"] ?? "0",
        10
      );
      const backoff = retryAfter > 0
        ? retryAfter * 1000
        : Math.pow(2, retryCount + 1) * 1000;
      console.error(
        `Rate limited. Retrying in ${backoff / 1000}s (attempt ${retryCount + 1}/${MAX_RETRIES})...`
      );
      await new Promise((resolve) => setTimeout(resolve, backoff));
      return apiRequest<T>(method, path, retryCount + 1);
    }

    const message =
      axiosErr.response?.data?.error?.message ??
      axiosErr.message ??
      "Unknown API error";
    throw new Error(`Power Platform API error (${status ?? "unknown"}): ${message}`);
  }
}

export async function listEnvironments(
  filterType?: string
): Promise<EnvironmentSummary[]> {
  const data = await apiRequest<ListEnvironmentsResponse>(
    "GET",
    "/scopes/admin/environments"
  );

  let environments = data.value.map(summarize);

  if (filterType) {
    const normalizedFilter = filterType.toLowerCase();
    environments = environments.filter(
      (env) => env.type.toLowerCase() === normalizedFilter
    );
  }

  return environments;
}

export async function getEnvironment(
  environmentId: string
): Promise<EnvironmentSummary> {
  const data = await apiRequest<Environment>(
    "GET",
    `/scopes/admin/environments/${encodeURIComponent(environmentId)}`
  );
  return summarize(data);
}

export async function getEnvironmentByName(
  displayName: string
): Promise<EnvironmentSummary | null> {
  const all = await listEnvironments();
  return (
    all.find(
      (env) =>
        env.displayName.toLowerCase() === displayName.toLowerCase()
    ) ?? null
  );
}

export async function deleteEnvironment(
  environmentId: string
): Promise<string> {
  await apiRequest<void>(
    "DELETE",
    `/scopes/admin/environments/${encodeURIComponent(environmentId)}`
  );
  return `Environment ${environmentId} deletion initiated.`;
}

export interface BulkDeleteResult {
  total: number;
  deleted: number;
  skipped: number;
  failed: number;
  details: {
    id: string;
    displayName: string;
    status: "deleted" | "skipped" | "failed";
    reason?: string;
  }[];
}

export async function bulkDeleteByType(
  type: string = "Developer"
): Promise<BulkDeleteResult> {
  const environments = await listEnvironments(type);

  const result: BulkDeleteResult = {
    total: environments.length,
    deleted: 0,
    skipped: 0,
    failed: 0,
    details: [],
  };

  if (environments.length === 0) {
    return result;
  }

  for (const env of environments) {
    // Skip environments already being deleted
    if (
      env.state.toLowerCase() === "deleting" ||
      env.state.toLowerCase() === "intransit"
    ) {
      result.skipped++;
      result.details.push({
        id: env.id,
        displayName: env.displayName,
        status: "skipped",
        reason: `Already in '${env.state}' state`,
      });
      continue;
    }

    try {
      await deleteEnvironment(env.id);
      result.deleted++;
      result.details.push({
        id: env.id,
        displayName: env.displayName,
        status: "deleted",
      });
    } catch (err: any) {
      result.failed++;
      result.details.push({
        id: env.id,
        displayName: env.displayName,
        status: "failed",
        reason: err.message,
      });
    }
  }

  return result;
}
