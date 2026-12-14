const VERCEL_API_ORIGIN = "https://la2-coaching-center.vercel.app";

/**
 * Cloudflare Pages API bridge.
 *
 * The browser talks only to the Pages hostname. This function forwards /api/*
 * requests server-to-server to the existing LA2 Vercel API deployment, keeping
 * Firebase Admin, Gemini, Cloudinary, Agora, Supabase and FCM secrets on Vercel.
 *
 * This is a migration bridge, not a replacement backend. Do not remove or
 * disable the Vercel project until each API has an independently tested port.
 */
export async function onRequest(context) {
  const incoming = context.request;
  const sourceUrl = new URL(incoming.url);

  // Keep the upstream host fixed. Never accept a destination from the caller.
  const upstreamUrl = new URL(sourceUrl.pathname + sourceUrl.search, VERCEL_API_ORIGIN);

  const headers = new Headers(incoming.headers);
  // These are hop-by-hop or browser-to-edge headers and should not be forwarded.
  for (const name of [
    "host",
    "connection",
    "content-length",
    "transfer-encoding",
    "cf-connecting-ip",
    "cf-ray",
    "cf-visitor"
  ]) {
    headers.delete(name);
  }

  try {
    const upstreamRequest = new Request(upstreamUrl.toString(), {
      method: incoming.method,
      headers,
      body: incoming.method === "GET" || incoming.method === "HEAD" ? undefined : incoming.body,
      redirect: "manual"
    });

    const upstreamResponse = await fetch(upstreamRequest);
    const responseHeaders = new Headers(upstreamResponse.headers);
    // API responses can contain user-specific or short-lived data, including
    // AI answers, signed media URLs and RTC credentials.
    responseHeaders.set("Cache-Control", "no-store");

    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders
    });
  } catch (error) {
    console.error("LA2 API bridge could not reach the existing backend:", error);
    return Response.json(
      { error: "LA2's service is temporarily unreachable. Please try again." },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
