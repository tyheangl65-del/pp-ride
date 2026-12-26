// PP Ride Telegram dispatch. Deploy with JWT verification enabled.
// Required Supabase secrets: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.
const corsHeaders = {
  "Access-Control-Allow-Origin": "https://tyheangl65-del.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  // This endpoint must accept guest bookings too. Restrict browser calls to the
  // published PP Ride origin; the Telegram token remains server-side only.
  const origin = req.headers.get("origin");
  if (origin !== "https://tyheangl65-del.github.io") {
    return json({ error: "Origin not allowed." }, 403);
  }
  const contentType = req.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return json({ error: "JSON request required." }, 415);
  }

  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  const chatId = Deno.env.get("TELEGRAM_CHAT_ID");
  if (!token || !chatId) return json({ error: "Telegram server secrets are not configured." }, 503);

  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid request." }, 400);
    const callTelegram = async (method: string, payload: Record<string, unknown>) => {
      const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, ...payload }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.description || "Telegram request failed");
      return data.result;
    };

    if (body.action === "test") {
      await callTelegram("sendMessage", { text: "✅ PP Ride Telegram dispatch is connected." });
      return json({ ok: true, message: "Test message sent." });
    }

    if (typeof body.message !== "string" || body.message.trim().length < 5 || body.message.length > 3500) {
      return json({ error: "Invalid booking message." }, 400);
    }
    const bookingId = String(body.bookingId || "").slice(0, 40);
    const reply_markup = {
      inline_keyboard: [[
        { text: "✅ Paid", callback_data: `PAID:${bookingId}` },
        { text: "❌ Deny", callback_data: `DENY:${bookingId}` },
      ]],
    };

    let sent;
    if (typeof body.receiptBase64 === "string" && body.receiptBase64.length < 8_000_000) {
      const bytes = Uint8Array.from(atob(body.receiptBase64), (c) => c.charCodeAt(0));
      const form = new FormData();
      form.append("chat_id", chatId);
      form.append("caption", body.message.slice(0, 1000));
      form.append("reply_markup", JSON.stringify(reply_markup));
      form.append("photo", new Blob([bytes], { type: body.receiptType || "image/jpeg" }), "payment-receipt");
      const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.description || "Telegram receipt upload failed");
      sent = data.result;
    } else {
      sent = await callTelegram("sendMessage", { text: body.message, reply_markup });
    }

    const lat = Number(body.latitude), lng = Number(body.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      await callTelegram("sendLocation", {
        latitude: lat, longitude: lng,
        reply_to_message_id: sent?.message_id,
      });
    }
    return json({ ok: true, message: "Booking alert sent.", messageId: sent?.message_id });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Telegram dispatch failed." }, 502);
  }
});
