import { NextResponse } from "next/server";
import { getClient } from "@/lib/supabase/server";
import { authError, siteOrigin } from "../origin";

export async function POST(request: Request) {
  const site = siteOrigin();
  if (!site) return authError("SITE_URL is not configured", 503);
  if (request.headers.get("origin") !== site) return authError("Forbidden", 403);
  try {
    const client = await getClient();
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) return authError("Sign-out failed", 503);
    return NextResponse.redirect(new URL("/", site), { status: 303, headers: { "Cache-Control": "no-store" } });
  } catch {
    return authError("Sign-out unavailable", 503);
  }
}
