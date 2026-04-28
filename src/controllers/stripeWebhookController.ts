import type Stripe from "stripe";
import type { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { config } from "../config/config";
import { prisma } from "../config/db";
import { logger } from "../utils/logger";
import { getStripeClient } from "../services/stripe/client";
import { parseItemsMetadata } from "../utils/stripeMetadata";
import { centsToDecimalString, fetchVariantPricing, priceOrderItems } from "../services/pricing";
import { createShopifyOrder } from "../services/shopify/admin";

export async function handleStripeWebhook(req: Request, res: Response) {
  const signature = req.headers["stripe-signature"];
  if (!signature || typeof signature !== "string") {
    res.status(400).send("Missing stripe-signature header");
    return;
  }

  if (!config.stripe.webhookSecret) {
    res.status(500).send("Missing STRIPE_WEBHOOK_SECRET");
    return;
  }

  const rawBody = req.body;
  if (!rawBody || !(rawBody instanceof Buffer)) {
    res.status(400).send("Missing raw webhook body");
    return;
  }

  let event: Stripe.Event;
  try {
    event = getStripeClient().webhooks.constructEvent(rawBody, signature, config.stripe.webhookSecret);
  } catch (error) {
    logger.error({ err: toErrorMessage(error) }, "[WEBHOOK][STRIPE] signature verification failed");
    res.status(400).send("Invalid signature");
    return;
  }

  try {
    logger.info(
      { eventId: event.id, eventType: event.type },
      "[WEBHOOK][STRIPE] received event",
    );
    if (event.type === "checkout.session.completed") {
      await handleCheckoutSessionCompleted(event.data.object as Stripe.Checkout.Session);
    }
    res.status(200).send();
  } catch (error) {
    logger.error({ err: toErrorMessage(error), eventId: event.id }, "[WEBHOOK][STRIPE] processing failed");
    res.status(500).send();
  }
}

async function handleCheckoutSessionCompleted(session: Stripe.Checkout.Session) {
  if (session.mode !== "payment" || session.payment_status !== "paid") {
    return;
  }

  const email =
    (typeof session.metadata?.email === "string" && session.metadata.email) ||
    session.customer_details?.email ||
    session.customer_email ||
    null;
  if (!email) {
    throw new Error("Missing email for checkout session");
  }

  logger.info(
    { stripeSessionId: session.id, email },
    "[WEBHOOK][STRIPE] checkout.session.completed (paid)",
  );

  const items = parseItemsMetadata(session.metadata ?? null);
  if (items.length === 0) {
    throw new Error("Checkout session missing order items metadata");
  }

  const currency = (session.currency ?? "usd").toUpperCase();
  const variantGids = items.map(i => i.variantGid);
  const { variants, missing } = await fetchVariantPricing(variantGids);
  if (missing.length > 0) {
    throw new Error("Unable to price all order items from Shopify");
  }

  const priced = priceOrderItems({ items, variants, currency });

  const stripeSessionId = session.id;
  const stripePaymentId =
    typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);

  // Idempotency: if we already saw this session, bail out.
  const existing = await prisma.order.findUnique({ where: { stripeSessionId } });
  if (existing) {
    logger.info(
      { stripeSessionId, orderId: existing.id, status: existing.status },
      "[WEBHOOK][STRIPE] already processed session",
    );
    return;
  }

  const shippingAddress = extractShippingDetails(session);

  const order = await prisma.order.create({
    data: {
      email,
      stripeSessionId,
      stripePaymentId,
      status: "PAID",
      currency,
      subtotal: new Prisma.Decimal(centsToDecimalString(priced.totals.subtotalCents, currency)),
      discountAmount: new Prisma.Decimal(centsToDecimalString(priced.totals.discountAmountCents, currency)),
      total: new Prisma.Decimal(centsToDecimalString(priced.totals.totalCents, currency)),
      shippingAddress: (shippingAddress ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      items: {
        create: priced.items.map(item => ({
          shopifyVariantGid: item.variantGid,
          title: item.title,
          sku: item.sku,
          quantity: item.quantity,
          unitPrice: new Prisma.Decimal(centsToDecimalString(item.discountedUnitAmountCents, currency)),
          discountApplied: new Prisma.Decimal(centsToDecimalString(item.discountAppliedCents, currency)),
          lineTotal: new Prisma.Decimal(centsToDecimalString(item.lineTotalCents, currency)),
        })),
      },
    },
  });

  if (!config.shopify.shop) {
    logger.warn(
      { stripeSessionId: session.id, orderId: order.id },
      "[WEBHOOK][STRIPE] missing SHOPIFY_SHOP, skipping Shopify order creation",
    );
    return;
  }

  try {
    const shopifyOrderId = await createShopifyOrder({
      shop: config.shopify.shop,
      email,
      currency,
      lineItems: priced.items.map(item => ({
        variantGid: item.variantGid,
        quantity: item.quantity,
        unitPrice: centsToDecimalString(item.discountedUnitAmountCents, currency),
      })),
      shippingAddress: toShopifyShippingAddress(shippingAddress),
    });

    await prisma.order.update({
      where: { id: order.id },
      data: { shopifyOrderId, status: "SHOPIFY_CREATED" },
    });

    logger.info(
      { orderId: order.id, shopifyOrderId, stripeSessionId },
      "[WEBHOOK][STRIPE] Shopify order created",
    );
  } catch (error) {
    const stripe = getStripeClient();

    try {
      if (stripePaymentId) {
        const refund = await stripe.refunds.create({ payment_intent: stripePaymentId });
        await prisma.order.update({
          where: { id: order.id },
          data: {
            status: "REFUNDED",
            stripeRefundId: refund.id,
            refundedAt: new Date(),
          },
        });
        logger.error(
          { err: toErrorMessage(error), orderId: order.id, refundId: refund.id },
          "[WEBHOOK][STRIPE] Shopify order creation failed; refunded payment",
        );
        return;
      }
    } catch (refundError) {
      logger.error(
        { err: toErrorMessage(refundError), orderId: order.id },
        "[WEBHOOK][STRIPE] Shopify order creation failed; refund attempt failed",
      );
    }

    await prisma.order.update({
      where: { id: order.id },
      data: { status: "SHOPIFY_FAILED" },
    });

    logger.error(
      { err: toErrorMessage(error), orderId: order.id, stripeSessionId },
      "[WEBHOOK][STRIPE] Shopify order creation failed; order marked SHOPIFY_FAILED",
    );
    throw error;
  }
}

function extractShippingDetails(session: Stripe.Checkout.Session) {
  return session.shipping_details ?? null;
}

function toShopifyShippingAddress(
  shipping: Stripe.Checkout.Session.ShippingDetails | null,
) {
  if (!shipping?.address) {
    return null;
  }

  return {
    name: shipping.name ?? null,
    address1: shipping.address.line1 ?? null,
    address2: shipping.address.line2 ?? null,
    city: shipping.address.city ?? null,
    province: shipping.address.state ?? null,
    zip: shipping.address.postal_code ?? null,
    country: shipping.address.country ?? null,
  };
}

function toErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message.slice(0, 1000);
  }
  return "Unknown Stripe webhook error";
}

