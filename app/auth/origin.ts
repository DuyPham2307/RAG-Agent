import { NextResponse } from "next/server";

export function siteOrigin() {
  try {
    const url = new URL(process.env.SITE_URL ?? "");
    return ["http:", "https:"].includes(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}

export function authError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}
