(() => {
  const style = document.createElement("style");
  style.textContent = "#accountPanel{margin:0 0 14px}#accountPanel .planGrid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.planCard{border:1px solid var(--line);border-radius:14px;padding:12px;display:grid;gap:6px}.planCard strong{font-size:15px}.planCard b{color:var(--acc)}.planCard small{color:var(--mute)}#accountPanel .planCard button{min-height:40px;padding:6px;font-size:14px}#accountMessage{min-height:20px;color:var(--mute);font-size:13px;margin:0}#accountSummary{display:flex;align-items:center;justify-content:space-between;gap:8px}#accountToggle{min-height:40px;margin:0 0 12px}";
  document.head.appendChild(style);

  const panel = document.createElement("section");
  panel.id = "accountPanel";
  panel.className = "panel";
  panel.hidden = true;
  const title = document.createElement("strong");
  title.textContent = "Planos e minha conta";
  const summary = document.createElement("div");
  summary.id = "accountSummary";
  const status = document.createElement("small");
  status.id = "accountStatus";
  status.textContent = "Verificando conta…";
  const login = document.createElement("button");
  login.type = "button";
  login.textContent = "Entrar com Google";
  login.disabled = location.hostname.endsWith("github.io");
  login.title = login.disabled ? "Disponível quando a versão Cloudflare estiver pronta." : "";
  login.onclick = () => { location.href = "/api/auth/google"; };
  const logout = document.createElement("button");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancelar assinatura";
  cancel.hidden = true;
  cancel.onclick = async () => {
    try {
      await api("/api/subscription/cancel", { method: "POST", body: "{}" });
      message.textContent = "Assinatura cancelada. O acesso continua até o fim do período já pago.";
      await refresh();
    } catch (error) {
      message.textContent = error.message;
    }
  };
  logout.type = "button";
  logout.textContent = "Sair";
  logout.hidden = true;
  logout.onclick = async () => {
    await fetch("/api/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" } });
    await refresh();
  };
  summary.append(status, login, logout, cancel);

  const grid = document.createElement("div");
  grid.className = "planGrid";
  const plans = [
    ["free", "Free", "Grátis", "1 criação por dia"],
    ["starter", "Starter", "R$ 4,99/mês", "10 criações por dia"],
    ["premium", "Premium", "R$ 9,99/mês", "20 criações por dia"],
    ["premium_plus", "Premium Plus", "R$ 24,99/mês", "Criações ilimitadas por dia"],
  ];
  for (const [id, name, price, description] of plans) {
    const card = document.createElement("div");
    card.className = "planCard";
    const heading = document.createElement("strong");
    heading.textContent = name;
    const amount = document.createElement("b");
    amount.textContent = price;
    const detail = document.createElement("small");
    detail.textContent = description;
    card.append(heading, amount, detail);
    if (id !== "free") {
      const buy = document.createElement("button");
      buy.type = "button";
      buy.textContent = "Assinar (teste)";
      buy.dataset.plan = id;
      buy.disabled = location.hostname.endsWith("github.io");
      buy.title = buy.disabled ? "Checkout disponível na versão Cloudflare." : "";
      buy.onclick = async () => {
        try {
          const data = await api("/api/checkout", { method: "POST", body: JSON.stringify({ plan: id }) });
          location.href = data.checkoutUrl;
        } catch (error) {
          message.textContent = error.message;
        }
      };
      card.appendChild(buy);
    }
    grid.appendChild(card);
  }
  const message = document.createElement("p");
  message.id = "accountMessage";
  message.setAttribute("role", "status");
  message.setAttribute("aria-live", "polite");
  const note = document.createElement("small");
  note.textContent = "Os limites são aplicados pela conta no servidor. O checkout está desligado por padrão; esta tela não inicia cobranças reais.";
  panel.append(title, summary, grid, message, note);

  const main = document.querySelector("main");
  const heading = main && main.querySelector("h1");
  const toggle = document.createElement("button");
  toggle.id = "accountToggle";
  toggle.type = "button";
  toggle.textContent = "Planos e minha conta";
  toggle.onclick = async () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) await refresh();
  };
  if (heading) heading.insertAdjacentElement("afterend", toggle);
  if (heading) heading.insertAdjacentElement("afterend", panel);

  let pendingReservation = null;
  function showPanel(text) {
    panel.hidden = false;
    if (text) message.textContent = text;
  }
  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials: "same-origin",
      ...options,
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    });
    let data = {};
    try { data = await response.json(); } catch {}
    if (!response.ok) throw new Error(data.error || "O serviço de conta não está disponível.");
    if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("A API de cotas ainda não está ativa neste endereço.");
    return data;
  }
  async function refresh() {
    try {
      const data = await api("/api/me");
      if (!data.authenticated) {
        status.textContent = "Entre para acompanhar sua cota diária.";
        login.hidden = false;
        logout.hidden = true;
        cancel.hidden = true;
      } else {
        const label = data.limit === null ? "ilimitado" : data.remaining + " restante(s) hoje";
        status.textContent = data.user.email + " · plano " + data.plan + " · " + label;
        login.hidden = true;
        logout.hidden = false;
        cancel.hidden = data.plan === "free" || data.subscriptionStatus !== "active";
      }
      message.textContent = "";
    } catch {
      status.textContent = location.hostname.endsWith("github.io")
        ? "Esta versão continua funcionando. Login e cotas ativam quando a migração Cloudflare estiver pronta."
        : "A conta e as cotas ficam disponíveis após configurar o Cloudflare Pages.";
    }
  }

  window.reserveCreation = async () => {
    try {
      const data = await api("/api/quota/reserve", { method: "POST", body: "{}" });
      if (!data.reservationId) throw new Error("A API de cotas ainda não está ativa neste endereço.");
      pendingReservation = data.reservationId;
      message.textContent = "";
      return data.reservationId;
    } catch (error) {
      if (location.hostname.endsWith("github.io")) {
        message.textContent = "O editor atual segue disponível; as cotas ativam quando a versão Cloudflare estiver pronta.";
        return "legacy";
      }
      showPanel(error.message);
      await refresh();
      message.textContent = error.message;
      return null;
    }
  };
  window.completeCreation = async (reservationId) => {
    if (reservationId === "legacy") return;
    try {
      await api("/api/quota/complete", { method: "POST", body: JSON.stringify({ reservationId }) });
      if (pendingReservation === reservationId) pendingReservation = null;
      await refresh();
    } catch {
      message.textContent = "A figurinha foi criada; a reserva de cota continua registrada no servidor.";
    }
  };
  window.releaseCreation = async (reservationId) => {
    if (!reservationId || reservationId === "legacy") return;
    try {
      await api("/api/quota/release", { method: "POST", body: JSON.stringify({ reservationId }) });
    } catch {}
    if (pendingReservation === reservationId) pendingReservation = null;
    await refresh();
  };
  window.addEventListener("pagehide", () => {
    if (!pendingReservation || pendingReservation === "legacy" || !navigator.sendBeacon) return;
    navigator.sendBeacon("/api/quota/release", new Blob([JSON.stringify({ reservationId: pendingReservation })], { type: "application/json" }));
  });
  refresh();
})();