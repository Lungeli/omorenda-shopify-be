import dotenv from "dotenv";

dotenv.config();

export const config = {
  env: process.env.ENV ?? "development",
  port: Number(process.env.PORT) || 8001,
  databaseUrl: process.env.DATABASE_URL ?? "",
  frontendUrl: process.env.FRONTEND_URL ?? "http://localhost:3000",
  auth: {
    jwtSecret: process.env.AUTH_JWT_SECRET ?? "",
    accessTokenMaxAgeSec: Number(process.env.AUTH_ACCESS_TOKEN_MAX_AGE_SEC ?? "3600") || 3600,
    refreshTokenMaxAgeSec: Number(process.env.AUTH_REFRESH_TOKEN_MAX_AGE_SEC ?? String(60 * 60 * 24 * 30)) || (60 * 60 * 24 * 30),
  },
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY ?? "",
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
  },
  shopify: {
    shop: process.env.SHOPIFY_SHOP ?? "",
    apiVersion: process.env.SHOPIFY_API_VERSION ?? "2024-01",
    storefrontPrivateToken: process.env.SHOPIFY_STOREFRONT_PRIVATE_TOKEN ?? "",
    adminAccessToken: process.env.SHOPIFY_ADMIN_ACCESS_TOKEN ?? "",
  },
};

