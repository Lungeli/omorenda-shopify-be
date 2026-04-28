import Stripe from "stripe";
import { config } from "../../config/config";

let stripeClient: Stripe | null = null;

export function getStripeClient(): Stripe {
  const apiKey = config.stripe.secretKey;
  if (!apiKey) {
    throw new Error("Missing STRIPE_SECRET_KEY");
  }

  if (!stripeClient) {
    stripeClient = new Stripe(apiKey);
  }

  return stripeClient;
}

