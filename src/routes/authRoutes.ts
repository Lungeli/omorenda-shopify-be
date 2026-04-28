import { Router } from "express";
import { login, logout, me, refresh, register } from "../controllers/authController";

export const authRoutes = Router();

authRoutes.post("/register", register);
authRoutes.post("/login", login);
authRoutes.post("/refresh-token", refresh);
authRoutes.post("/logout", logout);
authRoutes.get("/me", me);

