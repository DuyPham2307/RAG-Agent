import { NextResponse } from "next/server";
import { getClient } from "@/lib/supabase/server";
import { authError, siteOrigin } from "../origin";

export async function GET(_request: Request) {
  const site = siteOrigin();
  if (!site) return authError("SITE_URL is not configured", 503);
  try {
    const client = await getClient();
    const { data, error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: new URL("/auth/callback", site).toString() },
    });
    if (!error && data.url) {
      return NextResponse.redirect(data.url, { headers: { "Cache-Control": "no-store" } });
    }
  } catch {
    // No fallback session when auth is unavailable.
  }
  return authError("Google sign-in unavailable", 503);
}
