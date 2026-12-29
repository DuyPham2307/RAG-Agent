import { adminRequest, ApiError, boundedBody, json } from '@/lib/knowledge/api';
import { getAdminClient } from '@/lib/supabase/server';

export function GET(req: Request) {
  return adminRequest(req, async () => {
    const { data, error } = await getAdminClient().from('experts')
      .select('email,user_id,active').order('email');
    if (error) throw new ApiError(502, 'Could not list experts.');
    return json({ experts: data });
  });
}

export function POST(req: Request) {
  return adminRequest(req, async () => {
    const form = (req.headers.get('content-type') ?? '').startsWith('application/x-www-form-urlencoded');
    const body = await boundedBody(req, 2048);
    const fields = form ? await body.formData().catch(() => null) : null;
    const payload = form ? null : await body.json().catch(() => null);
    const input = form ? fields?.get('email') : payload?.email;
    const action = form ? fields?.get('action') ?? 'add' : payload?.action ?? 'add';
    const email = typeof input === 'string' ? input.trim().toLowerCase() : '';
    if (email.length > 254 || !/^[^@\s*\p{Cc}]+@[^@\s*\p{Cc}]+\.[^@\s*\p{Cc}]+$/u.test(email)) {
      throw new ApiError(400, 'Enter a valid Google email address.');
    }
    const table = getAdminClient().from('experts');
    if (action === 'enable' || action === 'disable') {
      const active = action === 'enable';
      const { data, error } = await table.update({ active }).eq('email', email).select('email').maybeSingle();
      if (error) throw new ApiError(502, 'Could not update expert.');
      if (!data) throw new ApiError(404, 'Expert not found.');
      if (!form) return json({ email, active });
    } else if (action === 'add') {
      const { error } = await table.insert({ email });
      if (error?.code === '23505') throw new ApiError(409, 'Expert email is already registered.');
      if (error) throw new ApiError(502, 'Could not add expert.');
    } else throw new ApiError(400, 'Invalid action.');
    if (form) return new Response(null, { status: 303, headers: { Location: '/admin/experts', 'Cache-Control': 'no-store' } });
    return json({ email }, 201);
  });
}
