import type { Request, Response } from "express";
import { prisma } from "../config/db";
import { createShopifyOrder } from "../services/shopify/admin";
import { config } from "../config/config";
import { centsToDecimalString } from "../services/pricing";
import { getStripeClient } from "../services/stripe/client";
import type { AuthedRequest } from "../auth/middleware";

export async function listOrders(req: AuthedRequest, res: Response) {
  const email = req.user?.email ?? null;
  if (!email) {
    res.status(401).json({ message: "Not authenticated" });
    return;
  }

  const orders = await prisma.order.findMany({
    where: { email },
    orderBy: { createdAt: "desc" },
    include: { items: true },
    take: 50,
  });

  res.status(200).json({ orders });
}

export async function getOrderById(req: Request, res: Response) {
  const id = typeof req.params.id === "string" ? req.params.id : null;
  if (!id) {
    res.status(400).json({ message: "Missing id" });
    return;
  }

  const order = await prisma.order.findUnique({
    where: { id },
    include: { items: true },
  });

  if (!order) {
    res.status(404).json({ message: "Order not found" });
    return;
  }

  res.status(200).json({ order });
}

export async function retryShopifyOrder(req: Request, res: Response) {
  const id = typeof req.params.id === "string" ? req.params.id : null;
  if (!id) {
    res.status(400).json({ message: "Missing id" });
    return;
  }

  const order = await prisma.order.findUnique({
    where: { id },
    include: { items: true },
  });

  if (!order) {
    res.status(404).json({ message: "Order not found" });
    return;
  }

  if (order.status === "SHOPIFY_CREATED" && order.shopifyOrderId) {
    res.status(200).json({ message: "Order already created in Shopify", order });
    return;
  }

  if (order.status === "REFUNDED") {
    res.status(409).json({ message: "Order was refunded; cannot create Shopify order", order });
    return;
  }

  if (!config.shopify.shop) {
    res.status(500).json({ message: "Missing SHOPIFY_SHOP" });
    return;
  }

  const shopifyOrderId = await createShopifyOrder({
    shop: config.shopify.shop,
    email: order.email,
    currency: order.currency,
    lineItems: order.items.map(item => ({
      variantGid: item.shopifyVariantGid,
      quantity: item.quantity,
      unitPrice: String(item.unitPrice),
    })),
    shippingAddress: null,
  });

  const updated = await prisma.order.update({
    where: { id: order.id },
    data: { shopifyOrderId, status: "SHOPIFY_CREATED" },
    include: { items: true },
  });

  res.status(200).json({ order: updated });
}

export async function refundOrder(req: Request, res: Response) {
  const id = typeof req.params.id === "string" ? req.params.id : null;
  if (!id) {
    res.status(400).json({ message: "Missing id" });
    return;
  }

  const order = await prisma.order.findUnique({ where: { id } });
  if (!order) {
    res.status(404).json({ message: "Order not found" });
    return;
  }

  if (order.status === "REFUNDED") {
    res.status(200).json({ message: "Order already refunded", order });
    return;
  }

  if (!order.stripePaymentId) {
    res.status(409).json({ message: "Order missing stripePaymentId; cannot refund", order });
    return;
  }

  const stripe = getStripeClient();
  const refund = await stripe.refunds.create({ payment_intent: order.stripePaymentId });

  const updated = await prisma.order.update({
    where: { id: order.id },
    data: {
      status: "REFUNDED",
      stripeRefundId: refund.id,
      refundedAt: new Date(),
    },
  });

  res.status(200).json({
    order: updated,
    refund: {
      id: refund.id,
      status: refund.status,
      amount: refund.amount,
      currency: refund.currency,
    },
    totals: {
      total: Number(centsToDecimalString(Math.round(Number(order.total) * 100), order.currency)),
    },
  });
}

