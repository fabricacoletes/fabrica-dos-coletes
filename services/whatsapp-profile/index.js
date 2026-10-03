const express = require("express");
const QRCode = require("qrcode");
const { Client, LocalAuth } = require("whatsapp-web.js");

const app = express();
const port = Number(process.env.PORT || 3000);
const authPath = process.env.WWEBJS_AUTH_PATH || "/data/auth";
const chromePath = process.env.CHROME_PATH || "/usr/bin/chromium";

let state = "INICIALIZANDO";
let lastQr = null;
let lastError = null;
const photoCache = new Map();
const CACHE_MS = 6 * 60 * 60 * 1000;

const client = new Client({
  authStrategy: new LocalAuth({
    clientId: "fabrica-dos-coletes",
    dataPath: authPath
  }),
  puppeteer: {
    headless: true,
    executablePath: chromePath,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--no-first-run",
      "--no-zygote"
    ]
  }
});

client.on("qr", (qr) => {
  lastQr = qr;
  state = "AGUARDANDO_QR";
  lastError = null;
  console.log("[whatsapp-profile] QR recebido");
});

client.on("authenticated", () => {
  state = "AUTENTICADO";
  lastError = null;
  console.log("[whatsapp-profile] autenticado");
});

client.on("ready", () => {
  state = "CONECTADO";
  lastQr = null;
  lastError = null;
  console.log("[whatsapp-profile] pronto");
});

client.on("auth_failure", (msg) => {
  state = "ERRO_AUTENTICACAO";
  lastError = String(msg || "Falha de autenticação");
  console.error("[whatsapp-profile] auth_failure", lastError);
});

client.on("disconnected", (reason) => {
  state = "DESCONECTADO";
  lastError = String(reason || "");
  lastQr = null;
  console.warn("[whatsapp-profile] desconectado", reason);
});

function digits(v) {
  return String(v || "").replace(/\D/g, "");
}

function contactId(waId) {
  const d = digits(waId);
  return d ? d + "@c.us" : "";
}

app.get("/health", (_req, res) => {
  res.json({ ok: true, state });
});

app.get("/status", (_req, res) => {
  res.json({
    ok: true,
    state,
    ready: state === "CONECTADO",
    hasQr: Boolean(lastQr),
    error: lastError
  });
});

app.get("/qr", async (_req, res) => {
  if (!lastQr) {
    return res.status(404).json({
      ok: false,
      error: state === "CONECTADO" ? "WhatsApp já conectado." : "QR Code ainda não disponível.",
      state
    });
  }
  try {
    const png = await QRCode.toBuffer(lastQr, { type: "png", width: 360, margin: 2 });
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "no-store");
    res.send(png);
  } catch (error) {
    res.status(500).json({ ok: false, error: String(error?.message || error) });
  }
});

app.get("/photo/:waId", async (req, res) => {
  if (state !== "CONECTADO") {
    return res.status(503).json({ ok: false, error: "WhatsApp Web não conectado." });
  }

  const id = contactId(req.params.waId);
  if (!id) return res.status(400).json({ ok: false, error: "Número inválido." });

  try {
    const cached = photoCache.get(id);
    let url = cached && Date.now() - cached.at < CACHE_MS ? cached.url : null;

    if (!url) {
      url = await client.getProfilePicUrl(id);
      if (url) photoCache.set(id, { url, at: Date.now() });
    }

    if (!url) return res.status(404).json({ ok: false, error: "Foto não disponível pelas configurações de privacidade." });

    const remote = await fetch(url);
    if (!remote.ok) {
      photoCache.delete(id);
      return res.status(404).json({ ok: false, error: "Foto indisponível." });
    }

    const contentType = remote.headers.get("content-type") || "image/jpeg";
    const body = Buffer.from(await remote.arrayBuffer());
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "private, max-age=21600");
    res.send(body);
  } catch (error) {
    console.error("[whatsapp-profile] photo", id, error);
    res.status(404).json({ ok: false, error: "Não foi possível obter a foto." });
  }
});

app.listen(port, "0.0.0.0", () => {
  console.log("[whatsapp-profile] porta", port);
  client.initialize().catch((error) => {
    state = "ERRO";
    lastError = String(error?.message || error);
    console.error("[whatsapp-profile] initialize", error);
  });
});
