import type { Response } from "express";
import Stripe from "stripe";
import { getStripeClient } from "../services/stripe/client";
import { buildItemsMetadata } from "../utils/stripeMetadata";
import { centsToDecimalString, fetchVariantPricing, normalizeOrderItems, priceOrderItems } from "../services/pricing";
import { config } from "../config/config";
import type { AuthedRequest } from "../auth/middleware";

export async function createCheckoutSession(req: AuthedRequest, res: Response) {
  const { items, successUrl, cancelUrl } = (req.body ?? {}) as {
    items?: Array<{ variantGid: string; quantity: number }>;
    successUrl?: string;
    cancelUrl?: string;
  };

  const email = req.user?.email ?? null;
  if (!email) {
    res.status(401).json({ message: "Not authenticated" });
    return;
  }

  const { error, items: normalizedItems } = normalizeOrderItems(items);
  if (error) {
    res.status(400).json({ message: error });
    return;
  }

  const variantGids = normalizedItems.map(i => i.variantGid);
  const { variants, missing } = await fetchVariantPricing(variantGids);
  if (missing.length > 0) {
    res.status(409).json({ message: "Product price unavailable", missing });
    return;
  }

  const currency = "USD";
  const priced = priceOrderItems({ items: normalizedItems, variants, currency });
  if (priced.totals.totalCents <= 0) {
    res.status(400).json({ message: "Order total must be greater than zero" });
    return;
  }

  const stripe = getStripeClient();
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = priced.items.map(item => ({
    price_data: {
      currency: currency.toLowerCase(),
      product_data: { name: item.title ?? item.variantGid },
      unit_amount: item.discountedUnitAmountCents,
    },
    quantity: item.quantity,
  }));

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: email,
    shipping_address_collection: {
      allowed_countries: ["US", "CA"],
    },
    phone_number_collection: { enabled: true },
    line_items: lineItems,
    success_url:
      typeof successUrl === "string" && successUrl.length > 0
        ? successUrl
        : `${config.frontendUrl}/orders/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url:
      typeof cancelUrl === "string" && cancelUrl.length > 0
        ? cancelUrl
        : `${config.frontendUrl}/orders/cancel`,
    metadata: {
      email,
      flow: "product_purchase",
      ...buildItemsMetadata(normalizedItems),
    },
  });

  res.status(200).json({
    sessionId: session.id,
    url: session.url,
    totals: {
      subtotal: Number(centsToDecimalString(priced.totals.subtotalCents, currency)),
      discountAmount: Number(centsToDecimalString(priced.totals.discountAmountCents, currency)),
      total: Number(centsToDecimalString(priced.totals.totalCents, currency)),
      currency,
    },
  });
}

