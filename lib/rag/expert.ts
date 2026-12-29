import { requireExpert } from '@/lib/expert/access';
import { boundedBody, ApiError, json, uuid } from '@/lib/knowledge/api';
import { getAdminClient } from '@/lib/supabase/server';
import { answer, PipelineError } from '@/lib/chat/pipeline';
export type { Citation } from '@/lib/chat/pipeline';

export async function expertRag(req:Request, patients:boolean) {
  try {
    const expert = await requireExpert();
    const origin = req.headers.get('origin');
    if (!expert || ((patients || origin !== null) && (!process.env.SITE_URL || origin !== new URL(process.env.SITE_URL).origin)))
      return json({error:'Cần quyền chuyên gia.'},403);
    if (!/^application\/json(?:;|$)/i.test(req.headers.get('content-type') ?? '')) return json({error:'Yêu cầu JSON.'},415);
    const input = await (await boundedBody(req,4096)).json().catch(() => null);
    const query = typeof input?.query === 'string' ? input.query.trim().normalize('NFC') : '';
    const id = patients ? input?.id : null;
    if (!query || query.length > (patients ? 400 : 240) || query.includes('\0') ||
        (id !== null && (typeof id !== 'string' || !uuid.test(id))) ||
        (patients && input.includeLibrary !== undefined && typeof input.includeLibrary !== 'boolean'))
      return json({error:'Câu hỏi hoặc phạm vi không hợp lệ.'},400);
    return json(await answer(getAdminClient(),expert.id,query,patients,id,input.includeLibrary === true,
      async () => (await requireExpert())?.id === expert.id));
  } catch (error) {
    return error instanceof ApiError || error instanceof PipelineError ? json({error:error.message},error.status) : json({error:'Không thể tra cứu bằng chứng.'},500);
  }
}