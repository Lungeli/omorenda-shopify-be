import express from "express";
import cors from "cors";
import { webhookRoutes } from "./routes/webhookRoutes";
import { apiRoutes } from "./routes/apiRoutes";
import { authRoutes } from "./routes/authRoutes";

export const app = express();

app.use(
  cors({
    origin: true,
    credentials: true,
  }),
);

// Webhooks must come before express.json()
app.use("/webhooks", webhookRoutes);

app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api", apiRoutes);

