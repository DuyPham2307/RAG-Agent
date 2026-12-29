'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { currentVersion, type Consultation } from './consultations';
type Case = {id:string;name:string;assigned_expert_id:string|null;updated_at:string;deleted_at:string|null;consultations:Consultation[]};
type Expert = {email:string;user_id:string};
const url = '/api/admin/patients';

function Attachment({version}: {version: string}) {
  const [text, setText] = useState<string | null>();
  const [error, setError] = useState(false);
  return <details onToggle={async event => {
    if (!event.currentTarget.open) return;
    setText(undefined);
    setError(false);
    try {
      const res = await fetch(`${url}?attachment=${encodeURIComponent(version)}`, {cache:'no-store'});
      if (!res.ok) throw new Error();
      const {attachment} = await res.json();
      setText(attachment);
    } catch { setError(true); }
  }}>
    <summary>Xem tệp đính kèm</summary>
    {error ? <p role="alert">Không tải được tệp. Đóng rồi mở lại để thử lại.</p> :
      <p className="patient-note" role={text === undefined ? 'status' : undefined}>{text === undefined ? 'Đang tải…' : text || 'Không có tệp đính kèm.'}</p>}
  </details>;
}

export default function Patients() {
  const [data,setData] = useState<{cases:Case[];experts:Expert[]} | null>(null);
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  async function load() {
    const res = await fetch(url,{cache:'no-store'});
    if (!res.ok) throw new Error('Không tải được hồ sơ.');
    setData(await res.json());
  }
  useEffect(() => { void load().catch(() => setMessage('Không tải được hồ sơ.')); },[]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form);
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch(url,{method:'POST',body});
      if (!res.ok) {
        const {error} = await res.json();
        throw new Error(typeof error === 'string' ? error : 'Không lưu được hồ sơ.');
      }
      if (!body.get('id')) form.reset();
      await load();
      setMessage('Đã lưu.');
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Không lưu được hồ sơ.'); }
    finally { setBusy(false); }
  }
  function editor(item?: Case, date?: string) {
    const version = item && date ? currentVersion(item.consultations,date) : undefined;
    return <form className="patient-form" onSubmit={save} key={`${item?.updated_at ?? 'new'}-${date ?? ''}`}>
      <fieldset disabled={busy}>
        <input type="hidden" name="action" value={item?'edit':'create'} />
        <input type="hidden" name="id" value={item?.id ?? ''} />
        <input type="hidden" name="expected" value={item?.updated_at ?? ''} />
        <label>Họ và tên<input name="name" required maxLength={160} defaultValue={item?.name} /></label>
        <label>Ngày tư vấn<input name="date" type="date" required defaultValue={date} readOnly={!!date} onChange={event => {
          const field = event.currentTarget;
          field.setCustomValidity(item?.consultations.some(c => c.note_date === field.value) ? 'Ngày này đã có buổi tư vấn. Hãy sửa ở mục lịch sử bên dưới.' : '');
        }} /></label>
        <label>Ghi chú tư vấn<textarea name="note" required maxLength={12000} defaultValue={version?.note} /></label>
        <label>Chuyên gia <select name="expert" defaultValue={item?.assigned_expert_id ?? ''}>
          <option value="">Chưa phân công</option>
          {item?.assigned_expert_id && !data?.experts.some(e => e.user_id===item.assigned_expert_id) && <option value={item.assigned_expert_id}>Chuyên gia không còn hoạt động</option>}
          {data?.experts.map(e => <option key={e.user_id} value={e.user_id}>{e.email}</option>)}
        </select></label>
        <label>{version ? 'Thay tệp đính kèm' : 'Tệp đính kèm'} (.txt, tối đa 250 KiB)<input name="file" type="file" accept=".txt" /></label>
        {version && <><label className="patient-check"><input type="checkbox" name="clear" />Bỏ tệp khỏi phiên bản mới (mặc định giữ tệp hiện tại)</label></>}
        <button>{version?'Lưu phiên bản mới':item?'Thêm buổi tư vấn':'Tạo hồ sơ'}</button>
      </fieldset>
    </form>;
  }
  return <section className="patient-admin">
    <p role="status">{message || (!data ? 'Đang tải hồ sơ…' : '')}</p>
    {data && <>
      <section className="patient-create">
        <h2>Tạo hồ sơ</h2>
        <p>Chỉ dùng dữ liệu mẫu, kể cả trong tệp đính kèm.</p>
        {editor()}
      </section>
      <h2>Danh sách hồ sơ</h2>
      {!data.cases.length && <p>Chưa có hồ sơ.</p>}
      {data.cases.map(item => <article className="patient-card" key={item.id}>
        <details>
          <summary><strong>{item.name}</strong> · Xem chi tiết{item.deleted_at && ' · Đã ẩn'}</summary>
          <p>Cập nhật: <time dateTime={item.updated_at}>{new Date(item.updated_at).toLocaleString('vi-VN')}</time></p>
          <p>Chuyên gia: {data.experts.find(e => e.user_id === item.assigned_expert_id)?.email ?? (item.assigned_expert_id ? 'Không còn hoạt động' : 'Chưa phân công')}</p>
          <h3>Lịch sử tư vấn</h3>
          {!item.consultations.length && <p>Chưa có buổi tư vấn.</p>}
          {item.consultations.map(visit => <details className="patient-visit" key={visit.id}>
            <summary>Buổi tư vấn · <time dateTime={visit.note_date}>{visit.note_date.split('-').reverse().join('/')}</time></summary>
            {!visit.consultation_versions.length && <p>Không có phiên bản để hiển thị.</p>}
            {visit.consultation_versions.map(v => <section className="patient-readonly" key={v.id}>
              <h4>{v.expires_at ? 'Phiên bản trước' : 'Phiên bản hiện tại'}</h4>
              <dl>
                <dt>Ngày tạo</dt><dd><time dateTime={v.created_at}>{new Date(v.created_at).toLocaleString('vi-VN')}</time></dd>
                {v.expires_at && <><dt>Hết hạn</dt><dd><time dateTime={v.expires_at}>{new Date(v.expires_at).toLocaleString('vi-VN')}</time></dd></>}
                <dt>Ghi chú tư vấn</dt><dd className="patient-note">{v.note}</dd>
                <dt>Tệp đính kèm</dt><dd><Attachment version={v.id} /></dd>
              </dl>
            </section>)}
            {!item.deleted_at && currentVersion(item.consultations,visit.note_date) && <details className="patient-editor">
              <summary>Sửa buổi tư vấn</summary>{editor(item,visit.note_date)}
            </details>}
          </details>)}
          {!item.deleted_at && <details className="patient-editor">
            <summary>Thêm buổi tư vấn</summary>{editor(item)}
          </details>}
          <form className="patient-actions" onSubmit={save}>
            <input type="hidden" name="action" value={item.deleted_at?'restore':'delete'} />
            <input type="hidden" name="id" value={item.id} />
            <input type="hidden" name="expected" value={item.updated_at} />
            <button disabled={busy}>{item.deleted_at?'Khôi phục':'Ẩn hồ sơ'}</button>
          </form>
        </details>
      </article>)}
    </>}
  </section>;
}