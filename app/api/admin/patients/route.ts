import { adminRequest, ApiError, boundedBody, json, uuid } from '@/lib/knowledge/api';
import { getAdminClient } from '@/lib/supabase/server';
import { patientChunks } from '@/lib/patients/indexing';
import { patientInput } from '@/lib/patients/input';

export function GET(req: Request) {
  return adminRequest(req, async () => {
    const db = getAdminClient();
    const version = new URL(req.url).searchParams.get('attachment');
    if (version !== null) {
      if (!uuid.test(version)) throw new ApiError(400, 'Phiên bản không hợp lệ.');
      const now = new Date().toISOString();
      const cutoff = new Date(Date.now() - 604800000).toISOString();
      const {data, error} = await db.from('consultation_versions')
        .select('attachment,consultations!inner(patients!inner(id))').eq('id', version)
        .or(`expires_at.is.null,expires_at.gt.${now}`)
        .or(`deleted_at.is.null,deleted_at.gt.${cutoff}`, {referencedTable:'consultations.patients'})
        .maybeSingle();
      if (error) throw new ApiError(500, 'Không tải được tệp đính kèm.');
      if (!data) throw new ApiError(404, 'Phiên bản không còn khả dụng.');
      return json({attachment:data.attachment});
    }
    const [cases, experts] = await Promise.all([
      db.from('patients').select('id,name,assigned_expert_id,updated_at,deleted_at,consultations(id,note_date,consultation_versions(id,note,created_at,expires_at))')
        .or(`deleted_at.is.null,deleted_at.gt.${new Date(Date.now()-604800000).toISOString()}`)
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`, {referencedTable:'consultations.consultation_versions'})
        .order('note_date',{referencedTable:'consultations',ascending:false})
        .order('created_at',{referencedTable:'consultations.consultation_versions',ascending:false})
        .order('updated_at',{ascending:false}),
      db.from('experts').select('email,user_id').eq('active',true).not('user_id','is',null).order('email'),
    ]);
    if (cases.error || experts.error) throw new ApiError(500,'Không tải được hồ sơ.');
    return json({cases:cases.data,experts:experts.data});
  });
}

export function POST(req: Request) {
  return adminRequest(req, async actor => {
    const body = await boundedBody(req, 325000);
    let form: FormData;
    try { form = await body.formData(); } catch { throw new ApiError(400,'Biểu mẫu không hợp lệ.'); }
    const action = String(form.get('action') ?? '');
    const id = String(form.get('id') ?? '');
    const expected = String(form.get('expected') ?? '');
    const expert = String(form.get('expert') ?? '');
    if (!['create','edit','delete','restore'].includes(action) || (action !== 'create' && (!uuid.test(id) || !Number.isFinite(Date.parse(expected)))) || (expert && !uuid.test(expert))) throw new ApiError(400,'Thao tác không hợp lệ.');
    let content: ReturnType<typeof patientInput> | undefined;
    if (action === 'create' || action === 'edit') {
      try { content = patientInput(form); } catch { throw new ApiError(400,'Kiểm tra họ tên, ngày tư vấn và ghi chú.'); }
    }
    const file = form.get('file');
    let encoded = null;
    if (file instanceof File && file.size) {
      if (form.get('clear')==='on') throw new ApiError(400,'Không thể vừa thay vừa bỏ tệp.');
      if (file.size > 256000 || !/\.txt$/i.test(file.name)) throw new ApiError(400,'Chọn tệp .txt UTF-8 tối đa 250 KiB.');
      try { encoded = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()); if (encoded.includes('\0')) throw new Error(); } catch { throw new ApiError(400,'Tệp UTF-8 không hợp lệ.'); }
    }
    let chunks: Awaited<ReturnType<typeof patientChunks>> | null = null;
    if (content) {
      try { chunks = await patientChunks(content.p_note,encoded); }
      catch { throw new ApiError(502,'Không tạo được biểu diễn tìm kiếm.'); }
    }
    const {data,error} = await getAdminClient().rpc('change_patient',{p_actor:actor,p_action:action,p_id:action==='create'?null:id,p_expected:action==='create'?null:expected,p_expert:expert||null,p_file:encoded,p_clear:form.get('clear')==='on',p_chunks:chunks,...content});
    if (error) throw new ApiError(error.code==='P0001'?409:500,'Không lưu được hồ sơ. Hãy tải lại và kiểm tra phân công.');
    return json({id:data});
  });
}