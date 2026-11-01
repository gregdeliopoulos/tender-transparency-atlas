import { defineConfig } from "drizzle-kit";

// Lovable-managed Drizzle config. Connection details are supplied by the
// migration tooling at apply time — never add credentials or a connection
// string here.
export default defineConfig({
  dialect: "postgresql",
  schema: "./drizzle/schema.ts",
  out: "./drizzle/migrations",
});
