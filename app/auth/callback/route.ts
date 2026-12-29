import { claimExpert } from "@/lib/expert/access";
import { NextResponse } from "next/server";
import { getClient } from "@/lib/supabase/server";
import { isKnowledgeAdmin } from "@/lib/knowledge/admin";
import { authError, siteOrigin } from "../origin";

export async function GET(request: Request) {
  const site = siteOrigin();
  if (!site) return authError("SITE_URL is not configured", 503);
  const code = new URL(request.url).searchParams.get("code");
  if (!code) return authError("Missing authorization code", 400);
  try {
    const client = await getClient();
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error || !data?.session?.access_token) return authError("Google sign-in failed", 400);
    let accepted = false;
    try {
      const identity = await client.auth.getUser(data.session.access_token);
      const user = identity.data.user;
      if (identity.error || !user?.id || user.is_anonymous) return authError("Google sign-in unavailable", 503);
      const admin = isKnowledgeAdmin(user);
      if (!admin && !await claimExpert(user)) return authError("Expert approval required", 403);
      const destination = admin ? "/admin/knowledge" : "/expert/knowledge";
      accepted = true;
      return NextResponse.redirect(new URL(destination, site), { headers: { "Cache-Control": "no-store" } });
    } finally {
      if (!accepted) await client.auth.signOut({ scope: "local" });
    }
  } catch {
    return authError("Google sign-in unavailable", 503);
  }
}