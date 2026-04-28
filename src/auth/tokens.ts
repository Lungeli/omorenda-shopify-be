import jwt from "jsonwebtoken";
import { config } from "../config/config";

export type AuthPayload = {
  sub: string; // user id
  email: string;
};

export function signAccessToken(payload: AuthPayload): string {
  if (!config.auth.jwtSecret) {
    throw new Error("Missing AUTH_JWT_SECRET");
  }
  return jwt.sign(payload, config.auth.jwtSecret, {
    expiresIn: config.auth.accessTokenMaxAgeSec,
  });
}

export function signRefreshToken(payload: AuthPayload): string {
  if (!config.auth.jwtSecret) {
    throw new Error("Missing AUTH_JWT_SECRET");
  }
  return jwt.sign({ ...payload, type: "refresh" }, config.auth.jwtSecret, {
    expiresIn: config.auth.refreshTokenMaxAgeSec,
  });
}

export function verifyToken(token: string): AuthPayload {
  if (!config.auth.jwtSecret) {
    throw new Error("Missing AUTH_JWT_SECRET");
  }
  const decoded = jwt.verify(token, config.auth.jwtSecret) as any;
  return { sub: String(decoded.sub), email: String(decoded.email) };
}

