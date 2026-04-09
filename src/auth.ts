import axios from "axios";
import open from "open";
import { config } from "dotenv";

config();

const DEFAULT_CLIENT_ID = "1950a258-227b-4e31-a9cf-717495945fc2";
const RESOURCE = "https://service.powerapps.com/";

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
}

interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
  message: string;
}

let cachedToken: string | null = null;
let cachedRefreshToken: string | null = null;
let tokenExpiresAt: number = 0;

function getTenantId(): string {
  const tenantId = process.env.AZURE_TENANT_ID;
  if (!tenantId || tenantId === "your-tenant-id") {
    throw new Error(
      "AZURE_TENANT_ID is not configured. Please set it in your .env file."
    );
  }
  return tenantId;
}

function getClientId(): string {
  return process.env.AZURE_CLIENT_ID || DEFAULT_CLIENT_ID;
}

async function requestDeviceCode(): Promise<DeviceCodeResponse> {
  const tenantId = getTenantId();
  const clientId = getClientId();

  const response = await axios.post<DeviceCodeResponse>(
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/devicecode`,
    new URLSearchParams({
      client_id: clientId,
      resource: RESOURCE,
    }).toString(),
    {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    }
  );

  return response.data;
}

async function pollForToken(deviceCode: string, interval: number, expiresIn: number): Promise<TokenResponse> {
  const tenantId = getTenantId();
  const clientId = getClientId();
  const deadline = Date.now() + expiresIn * 1000;

  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, interval * 1000));

    try {
      const response = await axios.post<TokenResponse>(
        `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/token`,
        new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          client_id: clientId,
          code: deviceCode,
        }).toString(),
        {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        }
      );

      return response.data;
    } catch (err: any) {
      const error = err.response?.data?.error;
      if (error === "authorization_pending") {
        continue;
      }
      if (error === "slow_down") {
        interval += 5;
        continue;
      }
      if (error === "expired_token") {
        throw new Error("Device code expired. Please try again.");
      }
      throw new Error(
        err.response?.data?.error_description ||
          "Failed to authenticate. Please try again."
      );
    }
  }

  throw new Error("Device code flow timed out. Please try again.");
}

async function refreshAccessToken(): Promise<TokenResponse> {
  const tenantId = getTenantId();
  const clientId = getClientId();

  const response = await axios.post<TokenResponse>(
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/token`,
    new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: cachedRefreshToken!,
      resource: RESOURCE,
    }).toString(),
    {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    }
  );

  return response.data;
}

function storeToken(tokenResponse: TokenResponse): void {
  cachedToken = tokenResponse.access_token;
  if (tokenResponse.refresh_token) {
    cachedRefreshToken = tokenResponse.refresh_token;
  }
  // Expire 5 minutes early to avoid edge cases
  tokenExpiresAt = Date.now() + (tokenResponse.expires_in - 300) * 1000;
}

export async function authenticate(): Promise<string> {
  // Return cached token if still valid
  if (cachedToken && Date.now() < tokenExpiresAt) {
    return cachedToken;
  }

  // Try refresh if we have a refresh token
  if (cachedRefreshToken) {
    try {
      const tokenResponse = await refreshAccessToken();
      storeToken(tokenResponse);
      return cachedToken!;
    } catch {
      // Refresh failed, fall through to device code flow
      cachedRefreshToken = null;
    }
  }

  // Start device code flow
  const deviceCodeResponse = await requestDeviceCode();

  // Log to stderr so it doesn't pollute stdout (stdio transport)
  console.error(`\n🔐 Authentication required.`);
  console.error(`${deviceCodeResponse.message}\n`);

  // Open browser automatically
  try {
    await open(deviceCodeResponse.verification_uri);
  } catch {
    console.error(
      `Could not open browser automatically. Please navigate to: ${deviceCodeResponse.verification_uri}`
    );
  }

  const tokenResponse = await pollForToken(
    deviceCodeResponse.device_code,
    deviceCodeResponse.interval,
    deviceCodeResponse.expires_in
  );

  storeToken(tokenResponse);
  console.error("✅ Authentication successful.\n");
  return cachedToken!;
}

export async function getAccessToken(): Promise<string> {
  return authenticate();
}
