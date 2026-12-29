import { NextResponse } from "next/server";
import { getClient } from "@/lib/supabase/server";
import { authError, siteOrigin } from "../origin";

export async function POST(request: Request) {
  const site = siteOrigin();
  if (!site) return authError("SITE_URL is not configured", 503);
  if (request.headers.get("origin") !== site) return authError("Forbidden", 403);
  const form = await request.formData().catch(() => null);
  if (!form || form.getAll("adult").length !== 1 || form.get("adult") !== "yes") {
    return authError("Bạn cần xác nhận mình đã đủ 18 tuổi.", 400);
  }
  try {
    const client = await getClient();
    const { data: { user }, error: authFailure } = await client.auth.getUser();
    if (authFailure || !user) return authError("Unauthorized", 401);
    const { error } = await client.from("profiles").update({ adult: true })
      .eq("id", user.id).select("id").single();
    if (error) return authError("Không thể lưu xác nhận độ tuổi.", 503);
    return NextResponse.redirect(new URL("/chat", site), { status: 303, headers: { "Cache-Control": "no-store" } });
  } catch {
    return authError("Không thể lưu xác nhận độ tuổi.", 503);
  }
}
