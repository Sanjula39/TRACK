import type { NextConfig } from "next";
import { networkInterfaces } from "node:os";

/** Names people use to open TRACK on the network (TRACK_BASE_URL and TRACK_ALLOWED_HOSTS in .env.local). */
function networkHosts(): string[] {
  const hosts = (process.env.TRACK_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  try {
    if (process.env.TRACK_BASE_URL) hosts.push(new URL(process.env.TRACK_BASE_URL).hostname);
  } catch {
    // Ignore a malformed TRACK_BASE_URL here; the app reports it elsewhere.
  }
  return hosts;
}

/** This PC's current IPv4 addresses, so the network address works wherever the PC is connected. */
function localAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254."))
    .map((a) => a!.address);
}

const nextConfig: NextConfig = {
  // Self-contained folder for IIS: .next/standalone
  output: "standalone",
  // Never ship personal data, certificates or source files in the build (data lives in TRACK_DATA_DIR on a server)
  outputFileTracingExcludes: {
    "*": ["data/**", "certificates/**", "app/**/*.ts", "deploy/iis/node/**"],
  },
  // Allow HMR / dev assets when opening the app via LAN IP or hostname
  allowedDevOrigins: ["127.0.0.1", "localhost", ...localAddresses(), ...networkHosts()],
  // Prevent Turbopack from bundling @cursor/sdk (hits *.LICENSE.txt unknown type)
  serverExternalPackages: ["@cursor/sdk"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.atlassian.net",
      },
      {
        protocol: "https",
        hostname: "*.atl-paas.net",
      },
    ],
  },
};

export default nextConfig;
