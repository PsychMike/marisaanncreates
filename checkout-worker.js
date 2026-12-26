const ORIGIN = "https://psychmike.github.io";
const SITE = ORIGIN + "/marisaanncreates/";
const PRODUCTS = ["Pink Blooms in a Green Vase Print", "Blue Vase on a Patterned Table Print", "Red Blooms in a Purple Vase Print", "Red and Pink Blooms in a Blue Vase Print", "White Flowers in a Yellow Vase Print", "Bright Blooms in a Striped Vase Print"];
const FLORAL_PRODUCTS = ["Pink Blooms in a Green Vase Print", "Blooms in a Checkered Vase Print", "Red Blooms in a Purple Vase Print", "Red and Pink Blooms in a Blue Vase Print", "White Flowers in a Yellow Vase Print", "Bright Blooms in a Striped Vase Print"].flatMap(name => [name + " — 16 × 16 in", name + " — 16 × 20 in"]);
FLORAL_PRODUCTS.push("Lake Sunset Print — 24 × 12 in", "Terracotta Cityscape Print — 20 × 15 in", "Pueblo Village Print — 20 × 16 in", "Jeweled Veil Print — 20 × 15 in");
FLORAL_PRODUCTS.push("Floral in a Dotted Vase Print — 18 × 12 in");
const PORTRAIT_CANVAS = [["8 × 10 in", 6000], ["16 × 20 in", 8500]];
const LANDSCAPE_CANVAS = [["16 × 12 in", 7000], ["24 × 18 in", 9500]];
const CANVAS_SPECS = [[16, ["18 × 12 in", 7500], ["24 × 16 in", 9500]], [0, ["12 × 12 in", 6500], ["16 × 16 in", 8500]], [2, ...PORTRAIT_CANVAS], [4, ...PORTRAIT_CANVAS], [6, ...PORTRAIT_CANVAS], [8, ...PORTRAIT_CANVAS], [10, ...PORTRAIT_CANVAS], [12, ["24 × 12 in", 8500], ["32 × 16 in", 12500]], [13, ...LANDSCAPE_CANVAS], [15, ...LANDSCAPE_CANVAS]];
const CANVAS_VARIANTS = CANVAS_SPECS.flatMap(spec => spec.filter(Array.isArray).map(([size, price]) => ({ name: FLORAL_PRODUCTS[Number(spec[0])].split(" — ")[0].replace(/ Print$/, " Canvas") + " — " + size, price: Number(price) })));
const CANVAS_PRODUCTS = FLORAL_PRODUCTS.concat(CANVAS_VARIANTS.map(p => p.name));
const CANVAS_PRICES = FLORAL_PRODUCTS.map(() => 5000).concat(CANVAS_VARIANTS.map(p => p.price));

const cors = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
export default {
  async fetch(request, env) {
    if (request.headers.get("Origin") !== ORIGIN) return new Response("Forbidden", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const ip = request.headers.get("CF-Connecting-IP"); if (!env.CHECKOUT_LIMITER || !ip) return json({ error: "Checkout is unavailable" }, 503); try { const { success } = await env.CHECKOUT_LIMITER.limit({ key: ip }); if (!success) return json({ error: "Too many checkout attempts" }, 429); } catch { return json({ error: "Checkout is unavailable" }, 503); }
    if (!env.STRIPE_SECRET_KEY || !env.SHIPPING_COUNTRIES) return json({ error: "Checkout is not configured" }, 503);
    if (!(request.headers.get("Content-Type") || "").startsWith("application/json") || Number(request.headers.get("Content-Length") || 0) > 4096) return json({ error: "Invalid request" }, 400);
    const countries = env.SHIPPING_COUNTRIES.split(",").map(c => c.trim().toUpperCase()).filter(Boolean);
    const shipping = Number(env.SHIPPING_CENTS);
    if (!countries.length || countries.length > 50 || countries.some(c => !/^[A-Z]{2}$/.test(c)) || !/^[0-9]+$/.test(env.SHIPPING_CENTS || "") || shipping > 100000 || !["true", "false"].includes(env.TAX_ENABLED)) return json({ error: "Checkout is not configured" }, 503);
    let body;
    try { const raw = await request.text(); if (raw.length > 4096) throw new Error("Too large"); body = JSON.parse(raw); } catch { return json({ error: "Invalid request" }, 400); }
    if (!body || (body.catalog !== undefined && body.catalog !== "floral-v2" && body.catalog !== "canvas-v3")) return json({ error: "Invalid cart" }, 400); const catalog = body.catalog === "canvas-v3" ? CANVAS_PRODUCTS : body.catalog === "floral-v2" ? FLORAL_PRODUCTS : PRODUCTS;
if (!body || !Array.isArray(body.items) || body.items.length < 1 || body.items.length > 50 || !body.items.every(i => Number.isInteger(i) && i >= 0 && i < catalog.length)) return json({ error: "Invalid cart" }, 400);
    const counts = Array(catalog.length).fill(0);
    for (const i of body.items) counts[i]++;
    const form = new URLSearchParams();
    form.set("mode", "payment");
    form.set("success_url", SITE + "?checkout=return&session_id={CHECKOUT_SESSION_ID}");
    form.set("cancel_url", SITE + "?checkout=cancelled");
    form.set("automatic_tax[enabled]", env.TAX_ENABLED);
    countries.forEach((c, i) => form.set("shipping_address_collection[allowed_countries][" + i + "]", c));
    form.set("shipping_options[0][shipping_rate_data][type]", "fixed_amount");
    form.set("shipping_options[0][shipping_rate_data][fixed_amount][amount]", String(shipping));
    form.set("shipping_options[0][shipping_rate_data][fixed_amount][currency]", "usd");
    form.set("shipping_options[0][shipping_rate_data][display_name]", "Shipping");
    form.set("shipping_options[0][shipping_rate_data][tax_behavior]", "exclusive");
    let line = 0;
    counts.forEach((quantity, i) => {
      if (!quantity) return;
      const p = "line_items[" + line++ + "]";
      form.set(p + "[quantity]", String(quantity));
      form.set(p + "[price_data][currency]", "usd");
      form.set(p + "[price_data][unit_amount]", String(body.catalog === "canvas-v3" ? CANVAS_PRICES[i] : 5000));
      form.set(p + "[price_data][product_data][name]", catalog[i]);
      form.set(p + "[price_data][product_data][tax_code]", "txcd_99999999");
      form.set(p + "[price_data][tax_behavior]", "exclusive");
    });
    
    try {
      const response = await fetch("https://api.stripe.com/v1/checkout/sessions", { method: "POST", headers: { "Authorization": "Bearer " + env.STRIPE_SECRET_KEY, "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString() });
      const session = await response.json();
      if (!response.ok || typeof session.url !== "string" || !session.url.startsWith("https://checkout.stripe.com/")) return json({ error: "Unable to start checkout" }, 502);
      return json({ url: session.url });
    } catch { return json({ error: "Unable to start checkout" }, 502); }
  }
};
