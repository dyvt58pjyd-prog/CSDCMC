import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Declare your Neon services here
  preview: {
    realtime: {
      allowedOrigins: [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "https://csdcmc-anurag-s-important-projects.vercel.app",
        "https://csdcmc.vercel.app",
        "https://ais-dev-mi3kwslkem56l24ineptgf-168014278654.asia-southeast1.run.app",
        "https://ais-pre-mi3kwslkem56l24ineptgf-168014278654.asia-southeast1.run.app",
      ],
    },
  },
  auth: true,
  aiGateway: true,
  buckets: {
    "patient-files": { access: "private" },
  },
  functions: {
    hello: { name: "Hello World", source: "./hello.ts" },
    clinicpulse: {
      name: "Clinic OPD Live Pulse",
      source: "./clinicpulse.ts",
      env: {
        CLINIC_PULSE_SECRET: { value: process.env.CLINIC_PULSE_SECRET, required: true },
      },
    },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
