import { Router } from "express";
import { listProducts } from "../controllers/productController";
import { createCheckoutSession } from "../controllers/checkoutController";
import { getOrderById, listOrders, refundOrder, retryShopifyOrder } from "../controllers/orderController";
import { requireAuth } from "../auth/middleware";

export const apiRoutes = Router();

apiRoutes.get("/health", (_req, res) => {
  res.status(200).json({ ok: true });
});

apiRoutes.get("/products", listProducts);
apiRoutes.post("/checkout/session", requireAuth, createCheckoutSession);
apiRoutes.get("/orders", requireAuth, listOrders);
apiRoutes.get("/orders/:id", getOrderById);
apiRoutes.post("/orders/:id/retry-shopify", retryShopifyOrder);
apiRoutes.post("/orders/:id/refund", refundOrder);

