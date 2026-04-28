import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import { prisma } from "../config/db";
import { signAccessToken, signRefreshToken, verifyToken } from "../auth/tokens";
import { clearAuthCookies, readCookie, setAuthCookies, authCookieNames } from "../auth/cookies";

function isValidEmail(email: string) {
  return email.includes("@") && email.length <= 320;
}

function isValidPassword(pw: string) {
  return pw.length >= 8 && pw.length <= 200;
}

export async function register(req: Request, res: Response) {
  const { email, password } = (req.body ?? {}) as { email?: string; password?: string };
  if (!email || typeof email !== "string" || !isValidEmail(email)) {
    res.status(400).json({ message: "Invalid email" });
    return;
  }
  if (!password || typeof password !== "string" || !isValidPassword(password)) {
    res.status(400).json({ message: "Password must be at least 8 characters" });
    return;
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    res.status(409).json({ message: "Email already registered" });
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({ data: { email, passwordHash } });

  const payload = { sub: user.id, email: user.email };
  setAuthCookies(res, signAccessToken(payload), signRefreshToken(payload));
  res.status(201).json({ user: { id: user.id, email: user.email } });
}

export async function login(req: Request, res: Response) {
  const { email, password } = (req.body ?? {}) as { email?: string; password?: string };
  if (!email || typeof email !== "string" || !isValidEmail(email)) {
    res.status(400).json({ message: "Invalid email" });
    return;
  }
  if (!password || typeof password !== "string") {
    res.status(400).json({ message: "Invalid password" });
    return;
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    res.status(401).json({ message: "Invalid credentials" });
    return;
  }

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    res.status(401).json({ message: "Invalid credentials" });
    return;
  }

  const payload = { sub: user.id, email: user.email };
  setAuthCookies(res, signAccessToken(payload), signRefreshToken(payload));
  res.status(200).json({ user: { id: user.id, email: user.email } });
}

export async function me(req: Request, res: Response) {
  const access = readCookie(req, authCookieNames.access);
  if (!access) {
    res.status(200).json({ user: null });
    return;
  }
  try {
    const payload = verifyToken(access);
    res.status(200).json({ user: { id: payload.sub, email: payload.email } });
  } catch {
    res.status(200).json({ user: null });
  }
}

export async function refresh(req: Request, res: Response) {
  const token = readCookie(req, authCookieNames.refresh);
  if (!token) {
    res.status(401).json({ message: "Not authenticated" });
    return;
  }
  try {
    const payload = verifyToken(token);
    // Optional: confirm the user still exists
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) {
      clearAuthCookies(res);
      res.status(401).json({ message: "Not authenticated" });
      return;
    }

    const nextPayload = { sub: user.id, email: user.email };
    setAuthCookies(res, signAccessToken(nextPayload), signRefreshToken(nextPayload));
    res.status(200).json({ user: { id: user.id, email: user.email } });
  } catch {
    clearAuthCookies(res);
    res.status(401).json({ message: "Not authenticated" });
  }
}

export async function logout(_req: Request, res: Response) {
  clearAuthCookies(res);
  res.status(200).json({ ok: true });
}

