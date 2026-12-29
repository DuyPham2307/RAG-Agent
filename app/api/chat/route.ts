export async function POST(_request: Request) {
  return Response.json({ error: "Luồng tư vấn đã ngừng. Hãy dùng không gian chuyên gia." }, { status: 410, headers: { "Cache-Control": "private, no-store" } });
}

