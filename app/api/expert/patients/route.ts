import { requireExpert } from '@/lib/expert/access';
import { json } from '@/lib/knowledge/api';
import { getAdminClient } from '@/lib/supabase/server';
import { expertRag } from '@/lib/rag/expert';
import { assigned } from '@/lib/patients/scope';

export async function GET() {
  try {
    const expert = await requireExpert();
    if (!expert) return json({error:'Cần quyền chuyên gia.'},403);
    const {data,error} = await getAdminClient().rpc('assigned_patients',{p_actor:expert.id});
    if (error) throw error;
    return json({cases:assigned(data,expert.id).map(row => ({id:row.id,date:row.note_date}))});
  } catch { return json({error:'Không tải được hồ sơ được phân công.'},500); }
}

export function POST(req: Request) {
  return expertRag(req, true);
}
