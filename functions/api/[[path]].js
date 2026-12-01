const PLANS = {
  free: { limit: 1, amount: 0 },
  starter: { limit: 10, amount: 499 },
  premium: { limit: 20, amount: 999 },
  premium_plus: { limit: null, amount: 2499 },
};
const PAID_PLANS = new Set(["starter", "premium", "premium_plus"]);
const SESSION_COOKIE = "sss_session";
const STATE_COOKIE = "sss_oauth_state";
const encoder = new TextEncoder();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}
function cookie(name, value, maxAge, secure) {
  return name + "=" + value + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + maxAge + (secure ? "; Secure" : "");
}
function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const item of header.split(";")) {
    const part = item.trim();
    const split = part.indexOf("=");
    if (split >= 0 && part.slice(0, split) === name) return part.slice(split + 1);
  }
  return "";
}
function randomHex(size = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return origin === new URL(request.url).origin;
}
function dayInSaoPaulo() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return value.year + "-" + value.month + "-" + value.day;
}
async function getUser(request, env) {
  const raw = readCookie(request, SESSION_COOKIE);
  if (!raw) return null;
  const tokenHash = await sha256(raw);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    "SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?"
  ).bind(tokenHash, now).first();
  return row || null;
}
async function planState(env, userId) {
  const now = Math.floor(Date.now() / 1000);
  const paid = await env.DB.prepare(
    "SELECT provider_subscription_id, plan, status, current_period_end FROM subscriptions WHERE user_id = ? AND plan IN ('starter','premium','premium_plus') AND (status = 'active' OR status = 'cancelled') AND current_period_end > ? ORDER BY current_period_end DESC LIMIT 1"
  ).bind(userId, now).first();
  return paid && PLANS[paid.plan] ? { plan: paid.plan, limit: PLANS[paid.plan].limit, periodEnd: paid.current_period_end, status: paid.status, subscriptionId: paid.provider_subscription_id } : { plan: "free", limit: 1, periodEnd: null, status: null, subscriptionId: null };
}
async function usageCount(env, userId, day) {
  const row = await env.DB.prepare("SELECT count FROM daily_usage WHERE user_id = ? AND usage_date = ?").bind(userId, day).first();
  return row ? Number(row.count) : 0;
}
function requireSameOrigin(request) {
  return sameOrigin(request) ? null : json({ error: "Requisição de outra origem recusada." }, 403);
}
function mercadoPagoHeaders(env) {
  const headers = {
    Authorization: "Bearer " + env.MP_ACCESS_TOKEN,
    "Content-Type": "application/json",
  };
  if (env.PAYMENTS_MODE === "test") headers["X-scope"] = "stage";
  return headers;
}
function isTestAccessToken(env) {
  const token = String(env.MP_ACCESS_TOKEN || "");
  // Mercado Pago test token prefixes vary by integration: Subscriptions may use APP_USR.
  return token.startsWith("TEST-") || token.startsWith("APP_USR-");
}
async function googleStart(request, env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return json({ error: "Login ainda não foi configurado." }, 503);
  const url = new URL(request.url);
  const state = randomHex(32);
  const callback = new URL("/api/auth/callback", url.origin).toString();
  const authorize = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorize.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  authorize.searchParams.set("redirect_uri", callback);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("scope", "openid email profile");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("prompt", "select_account");
  const headers = new Headers({ Location: authorize.toString(), "Cache-Control": "no-store" });
  headers.append("Set-Cookie", cookie(STATE_COOKIE, state, 600, url.protocol === "https:"));
  return new Response(null, { status: 302, headers });
}
async function googleCallback(request, env) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") || "";
  const expected = readCookie(request, STATE_COOKIE);
  const clearState = cookie(STATE_COOKIE, "", 0, url.protocol === "https:");
  if (!state || !expected || state !== expected || !url.searchParams.get("code")) {
    return new Response("Não foi possível validar o login. Tente novamente.", {
      status: 400, headers: { "Content-Type": "text/plain; charset=utf-8", "Set-Cookie": clearState },
    });
  }
  const callback = new URL("/api/auth/callback", url.origin).toString();
  const form = new URLSearchParams({
    code: url.searchParams.get("code"),
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: callback,
    grant_type: "authorization_code",
  });
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form,
  });
  if (!tokenResponse.ok) throw new Error("Google token exchange failed");
  const token = await tokenResponse.json();
  const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: "Bearer " + token.access_token },
  });
  if (!profileResponse.ok) throw new Error("Google profile lookup failed");
  const profile = await profileResponse.json();
  if (!profile.sub || !profile.email || profile.email_verified !== true) {
    return new Response("Use uma conta Google com e-mail verificado.", {
      status: 403, headers: { "Content-Type": "text/plain; charset=utf-8", "Set-Cookie": clearState },
    });
  }
  const userId = crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const user = await env.DB.prepare(
    "INSERT INTO users (id, provider, provider_subject, email, created_at, updated_at) VALUES (?, 'google', ?, ?, ?, ?) ON CONFLICT(provider, provider_subject) DO UPDATE SET email = excluded.email, updated_at = excluded.updated_at RETURNING id"
  ).bind(userId, await sha256("google:" + String(profile.sub)), String(profile.email).toLowerCase(), now, now).first();
  if (!user) throw new Error("Could not save user");
  const session = randomHex(32);
  const expiresAt = now + 60 * 60 * 24 * 30;
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256(session), user.id, expiresAt, now).run();
  const headers = new Headers({ Location: url.origin + "/?login=ok", "Cache-Control": "no-store" });
  headers.append("Set-Cookie", cookie(SESSION_COOKIE, session, 60 * 60 * 24 * 30, url.protocol === "https:"));
  headers.append("Set-Cookie", clearState);
  return new Response(null, { status: 302, headers });
}
async function logout(request, env) {
  const raw = readCookie(request, SESSION_COOKIE);
  if (raw) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(raw)).run();
  return json({ ok: true }, 200, { "Set-Cookie": cookie(SESSION_COOKIE, "", 0, new URL(request.url).protocol === "https:") });
}
async function me(request, env) {
  const user = await getUser(request, env);
  if (!user) return json({ user: null, authenticated: false, plan: "free", used: 0, limit: 1, remaining: 1 });
  const day = dayInSaoPaulo();
  const state = await planState(env, user.id);
  const used = await usageCount(env, user.id, day);
  return json({
    user: { email: user.email },
    authenticated: true,
    plan: state.plan,
    used,
    limit: state.limit,
    remaining: state.limit === null ? null : Math.max(0, state.limit - used),
    usageDate: day,
    currentPeriodEnd: state.periodEnd,
    subscriptionStatus: state.status,
  });
}
async function reserveQuota(request, env) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const user = await getUser(request, env);
  if (!user) return json({ error: "Entre com Google para usar sua cota.", code: "login_required" }, 401);
  const day = dayInSaoPaulo();
  const state = await planState(env, user.id);
  const now = Math.floor(Date.now() / 1000);
  const statement = state.limit === null
    ? env.DB.prepare("INSERT INTO daily_usage (user_id, usage_date, count) VALUES (?, ?, 1) ON CONFLICT(user_id, usage_date) DO UPDATE SET count = count + 1").bind(user.id, day)
    : env.DB.prepare("INSERT INTO daily_usage (user_id, usage_date, count) VALUES (?, ?, 1) ON CONFLICT(user_id, usage_date) DO UPDATE SET count = count + 1 WHERE count < ?").bind(user.id, day, state.limit);
  const changed = await statement.run();
  if (state.limit !== null && changed.meta && changed.meta.changes === 0) {
    return json({ error: "Você chegou ao limite diário deste plano.", code: "quota_reached", plan: state.plan, limit: state.limit, used: await usageCount(env, user.id, day) }, 429);
  }
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO quota_reservations (id, user_id, usage_date, status, created_at) VALUES (?, ?, ?, 'reserved', ?)")
    .bind(id, user.id, day, now).run();
  return json({ reservationId: id, plan: state.plan, used: await usageCount(env, user.id, day), limit: state.limit });
}
async function finishQuota(request, env, release) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const user = await getUser(request, env);
  if (!user) return json({ error: "Sessão expirada." }, 401);
  let data;
  try { data = await request.json(); } catch { return json({ error: "Corpo inválido." }, 400); }
  const id = String(data.reservationId || "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Reserva inválida." }, 400);
  const now = Math.floor(Date.now() / 1000);
  const status = release ? "released" : "completed";
  const result = await env.DB.prepare(
    "UPDATE quota_reservations SET status = ?, completed_at = ? WHERE id = ? AND user_id = ? AND status = 'reserved' RETURNING usage_date"
  ).bind(status, now, id, user.id).first();
  if (release && result) {
    await env.DB.prepare("UPDATE daily_usage SET count = CASE WHEN count > 0 THEN count - 1 ELSE 0 END WHERE user_id = ? AND usage_date = ?")
      .bind(user.id, result.usage_date).run();
  }
  return json({ ok: true });
}
async function createCheckout(request, env) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const user = await getUser(request, env);
  if (!user) return json({ error: "Entre com Google antes de escolher um plano.", code: "login_required" }, 401);
  if (env.PAYMENTS_MODE !== "test" || env.PAYMENTS_ENABLED !== "true" || !isTestAccessToken(env)) {
    return json({ error: "O checkout está desligado. Nenhuma cobrança pode ser iniciada nesta versão." }, 503);
  }
  let data;
  try { data = await request.json(); } catch { return json({ error: "Corpo inválido." }, 400); }
  const plan = String(data.plan || "");
  if (!PAID_PLANS.has(plan)) return json({ error: "Plano inválido." }, 400);
  const activePlan = await planState(env, user.id);
  if (activePlan.plan !== "free") return json({ error: "Você já tem acesso pago até o fim do período atual. A troca de plano ficará disponível depois." }, 409);
  const url = new URL(request.url);
  const body = {
    reason: "Sound Sticker Studio - " + plan,
    external_reference: "sss:" + user.id + ":" + plan,
    payer_email: user.email,
    status: "pending",
    back_url: url.origin + "/?checkout=return",
    auto_recurring: {
      frequency: 1,
      frequency_type: "months",
      transaction_amount: PLANS[plan].amount / 100,
      currency_id: "BRL",
    },
  };
  const response = await fetch("https://api.mercadopago.com/preapproval", {
    method: "POST",
    headers: mercadoPagoHeaders(env),
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) {
    const providerError = result && typeof result.error === "string" ? result.error : "unknown";
    const providerMessage = result && typeof result.message === "string"
      ? result.message
          .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi, "[email]")
          .replace(/(?:TEST|APP_USR)-[A-Za-z0-9_-]+/g, "[credential]")
          .slice(0, 160)
      : "unknown";
    const causeCodes = Array.isArray(result && result.cause)
      ? result.cause.map((item) => item && item.code != null ? String(item.code) : "").filter(Boolean).slice(0, 5)
      : [];
    console.error("Mercado Pago test checkout rejected", {
      httpStatus: response.status,
      error: providerError,
      message: providerMessage,
      causeCodes,
    });
    return json({ error: "Não foi possível iniciar a assinatura de teste." }, 502);
  }
  const checkoutUrl = result.sandbox_init_point || result.init_point;
  if (!checkoutUrl) {
    console.error("Mercado Pago test checkout returned no link", {
      httpStatus: response.status,
      hasSandboxInitPoint: Boolean(result && result.sandbox_init_point),
      hasInitPoint: Boolean(result && result.init_point),
    });
    return json({ error: "O provedor não retornou um link de checkout de teste." }, 502);
  }
  return json({ checkoutUrl });
}
async function cancelSubscription(request, env) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const user = await getUser(request, env);
  if (!user) return json({ error: "Entre com Google para gerenciar sua assinatura." }, 401);
  if (env.PAYMENTS_MODE !== "test" || env.PAYMENTS_ENABLED !== "true" || !isTestAccessToken(env)) {
    return json({ error: "O gerenciamento de assinaturas está desligado." }, 503);
  }
  const current = await planState(env, user.id);
  if (!current.subscriptionId || current.status !== "active") return json({ error: "Não há assinatura ativa para cancelar." }, 409);
  const response = await fetch("https://api.mercadopago.com/preapproval/" + encodeURIComponent(current.subscriptionId), {
    method: "PUT",
    headers: mercadoPagoHeaders(env),
    body: JSON.stringify({ status: "canceled" }),
  });
  if (!response.ok) return json({ error: "Não foi possível cancelar a assinatura de teste no provedor." }, 502);
  const result = await response.json();
  const status = String(result.status || "").toLowerCase();
  if (status !== "canceled" && status !== "cancelled") return json({ error: "O provedor não confirmou o cancelamento." }, 502);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("UPDATE subscriptions SET status = 'cancelled', updated_at = ? WHERE provider_subscription_id = ? AND user_id = ?")
    .bind(now, current.subscriptionId, user.id).run();
  return json({ ok: true, currentPeriodEnd: current.periodEnd });
}
function hex(bytes) {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}
async function verifyMercadoPago(request, dataId, env) {
  const signature = request.headers.get("x-signature") || "";
  const requestId = request.headers.get("x-request-id") || "";
  const values = Object.fromEntries(signature.split(",").map((part) => {
    const split = part.trim().split("=");
    return [split[0], split.slice(1).join("=")];
  }));
  if (!env.MP_WEBHOOK_SECRET || !values.ts || !values.v1 || !requestId || !dataId) return false;
  const timestamp = Number(values.ts);
  const millis = timestamp > 1000000000000 ? timestamp : timestamp * 1000;
  if (!Number.isFinite(millis) || Math.abs(Date.now() - millis) > 5 * 60 * 1000) return false;
  const manifest = "id:" + String(dataId).toLowerCase() + ";request-id:" + requestId + ";ts:" + values.ts + ";";
  const key = await crypto.subtle.importKey("raw", encoder.encode(env.MP_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const calculated = hex(await crypto.subtle.sign("HMAC", key, encoder.encode(manifest)));
  return constantTimeEqual(calculated, values.v1.toLowerCase());
}
async function mercadoPagoWebhook(request, env) {
  if (env.PAYMENTS_MODE !== "test" || env.PAYMENTS_ENABLED !== "true" || !isTestAccessToken(env)) {
    return json({ error: "Webhooks de pagamento estão desligados." }, 503);
  }
  const signatureId = new URL(request.url).searchParams.get("data.id") || "";
  if (!await verifyMercadoPago(request, signatureId, env)) return json({ error: "Assinatura inválida." }, 401);
  let notification;
  try { notification = await request.json(); } catch { return json({ error: "JSON inválido." }, 400); }
  if (notification.live_mode !== false || !signatureId) return json({ error: "Somente notificações de teste são aceitas." }, 403);
  const requestId = request.headers.get("x-request-id");
  const notificationType = String(notification.type || notification.topic || new URL(request.url).searchParams.get("type") || "");
  if (notification.data && notification.data.id && String(notification.data.id).toLowerCase() !== signatureId.toLowerCase()) {
    return json({ error: "O identificador assinado não corresponde ao evento." }, 400);
  }
  let subscriptionId = signatureId;
  if (notificationType === "subscription_authorized_payment") {
    const invoiceResponse = await fetch("https://api.mercadopago.com/authorized_payments/" + encodeURIComponent(signatureId), {
      headers: mercadoPagoHeaders(env),
    });
    if (!invoiceResponse.ok) return json({ error: "Não foi possível confirmar a fatura no provedor." }, 502);
    const invoice = await invoiceResponse.json();
    const invoicePaymentStatus = String(invoice.payment && invoice.payment.status || "").toLowerCase();
    if (invoicePaymentStatus !== "approved") return json({ received: true, paymentStatus: invoicePaymentStatus || String(invoice.summarized || invoice.status || "unknown") });
    subscriptionId = String(invoice.preapproval_id || "");
  } else if (notificationType === "payment") {
    const paymentResponse = await fetch("https://api.mercadopago.com/v1/payments/" + encodeURIComponent(signatureId), {
      headers: mercadoPagoHeaders(env),
    });
    if (!paymentResponse.ok) return json({ error: "Não foi possível confirmar o pagamento no provedor." }, 502);
    const payment = await paymentResponse.json();
    if (String(payment.status || "").toLowerCase() !== "approved") return json({ received: true, paymentStatus: String(payment.status || "unknown") });
    subscriptionId = String(payment.preapproval_id || "");
  } else if (notificationType !== "subscription_preapproval" && notificationType !== "preapproval") {
    return json({ received: true, ignored: true });
  }
  if (!subscriptionId) return json({ error: "O evento não está ligado a uma assinatura." }, 400);
  const response = await fetch("https://api.mercadopago.com/preapproval/" + encodeURIComponent(subscriptionId), {
    headers: mercadoPagoHeaders(env),
  });
  if (!response.ok) return json({ error: "Não foi possível confirmar a assinatura no provedor." }, 502);
  const subscription = await response.json();
  const reference = String(subscription.external_reference || "").match(/^sss:([0-9a-f-]{36}):(starter|premium|premium_plus)$/i);
  if (!reference) return json({ error: "Referência de assinatura inválida." }, 400);
  const userId = reference[1];
  const plan = reference[2];
  const amount = Number(subscription.auto_recurring && subscription.auto_recurring.transaction_amount);
  const currency = subscription.auto_recurring && subscription.auto_recurring.currency_id;
  if (amount !== PLANS[plan].amount / 100 || currency !== "BRL") return json({ error: "Valor ou moeda da assinatura não corresponde ao plano." }, 400);
  const now = Math.floor(Date.now() / 1000);
  const periodDate = subscription.next_payment_date || (subscription.auto_recurring && subscription.auto_recurring.end_date) || "";
  const periodEnd = periodDate ? Math.floor(new Date(periodDate).getTime() / 1000) : 0;
  const providerStatus = String(subscription.status || "").toLowerCase();
  let status = "pending";
  const confirmedPayment = notificationType === "subscription_authorized_payment" || notificationType === "payment";
  if (providerStatus === "authorized" && periodEnd > now && confirmedPayment) status = "active";
  else if (providerStatus === "authorized") {
    const previous = await env.DB.prepare("SELECT status, current_period_end FROM subscriptions WHERE provider_subscription_id = ?").bind(String(subscription.id)).first();
    if (previous && previous.status === "active" && Number(previous.current_period_end) > now) status = "active";
  }
  else if (providerStatus === "cancelled" || providerStatus === "canceled") status = periodEnd > now ? "cancelled" : "expired";
  else if (providerStatus === "paused") status = "paused";
  const eventId = String(notification.id || requestId);
  const eventInsert = await env.DB.prepare("INSERT OR IGNORE INTO webhook_events (event_id, received_at) VALUES (?, ?)")
    .bind(eventId, now).run();
  if (!eventInsert.meta || eventInsert.meta.changes !== 1) return json({ received: true, duplicate: true });
  await env.DB.prepare(
    "INSERT INTO subscriptions (provider, provider_subscription_id, user_id, plan, status, current_period_end, updated_at) VALUES ('mercadopago', ?, ?, ?, ?, ?, ?) ON CONFLICT(provider_subscription_id) DO UPDATE SET user_id = excluded.user_id, plan = excluded.plan, status = excluded.status, current_period_end = excluded.current_period_end, updated_at = excluded.updated_at"
  ).bind(String(subscription.id), userId, plan, status, periodEnd, now).run();
  return json({ received: true });
}
export async function onRequest({ request, env }) {
  const path = new URL(request.url).pathname;
  try {
    if (path === "/api/health" && request.method === "GET") return json({ status: "ok" });
    if (!env.DB) return json({ error: "Banco D1 não está conectado." }, 503);
    if (path === "/api/auth/google" && request.method === "GET") return await googleStart(request, env);
    if (path === "/api/auth/callback" && request.method === "GET") return await googleCallback(request, env);
    if (path === "/api/auth/logout" && request.method === "POST") return await logout(request, env);
    if (path === "/api/me" && request.method === "GET") return await me(request, env);
    if (path === "/api/quota/reserve" && request.method === "POST") return await reserveQuota(request, env);
    if (path === "/api/quota/complete" && request.method === "POST") return await finishQuota(request, env, false);
    if (path === "/api/quota/release" && request.method === "POST") return await finishQuota(request, env, true);
    if (path === "/api/checkout" && request.method === "POST") return await createCheckout(request, env);
    if (path === "/api/subscription/cancel" && request.method === "POST") return await cancelSubscription(request, env);
    if (path === "/api/webhooks/mercadopago" && request.method === "POST") return await mercadoPagoWebhook(request, env);
    return json({ error: "Endpoint não encontrado." }, 404);
  } catch (error) {
    console.error(JSON.stringify({ event: "api_error", path, message: String(error && error.message || error) }));
    return json({ error: "Falha interna. Tente novamente mais tarde." }, 500);
  }
}