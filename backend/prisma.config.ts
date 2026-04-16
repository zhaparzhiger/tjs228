import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: env("DATABASE_URL"),
  },
  // Если используешь migrations (для MongoDB обычно db push)
  migrations: {
    path: "prisma/migrations",
  },
  engine: "classic",   // важно для MongoDB
});