'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Citation } from '@/lib/rag/expert';
import { answerParts } from './answer-parts';
import styles from './workspace.module.css';

type Case = {id: string; date: string};
type Result = {searchMode: string; citations: Citation[]; answer: string};
type Turn = {query: string; result?: Result; error?: string};

export default function Workspace() {
  return <main className={styles.workspace}>
    <h1>Tra cứu tri thức chuyên gia</h1>
    <p>Chỉ dùng thư viện đã duyệt. Không nhập thông tin bệnh nhân.</p>
    <Question />
  </main>;
}

export function Question({cases}: {cases?: Case[]}) {
  const [id, setId] = useState('');
  const [includeLibrary, setIncludeLibrary] = useState(false);
  return <section className={styles.grid} aria-label="Không gian tra cứu">
    <aside className={`${styles.panel} ${styles.sources}`} aria-labelledby="expert-sources">
      <h2 id="expert-sources">Nguồn tra cứu</h2>
      {cases ? <>
        <label className={styles.scope}>Hồ sơ được phân công
          <select value={id} onChange={event => setId(event.target.value)}>
            <option value="">Tất cả hồ sơ được phân công</option>
            {cases.map(row => <option key={row.id} value={row.id}>{row.id} · {row.date}</option>)}
          </select>
        </label>
        <label className={styles.option}><input type="checkbox" checked={includeLibrary}
          onChange={event => setIncludeLibrary(event.target.checked)} /> Tra cứu thêm thư viện đã duyệt</label>
        <p>Đổi nguồn sẽ xóa cuộc trao đổi hiện tại.</p>
      </> : <p className={styles.option}>✓ Thư viện đã duyệt</p>}
    </aside>
    <Exchange key={JSON.stringify([!!cases, id, includeLibrary])} patients={!!cases} id={id} includeLibrary={includeLibrary} />
  </section>;
}

function Exchange({patients, id, includeLibrary}: {patients: boolean; id: string; includeLibrary: boolean}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [selected, setSelected] = useState<{turn: number; index: number}>();
  const request = useRef<AbortController | null>(null);
  const stream = useRef<HTMLDivElement>(null);
  const evidence = useRef<HTMLElement>(null);
  const last = turns.at(-1);
  const busy = !!last && !last.result && !last.error;
  const limit = patients ? 400 : 240;

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    const log = stream.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [turns]);
  useEffect(() => {
    if (selected) {
      evidence.current?.focus({preventScroll: true});
      evidence.current?.scrollIntoView({block: 'nearest'});
    }
  }, [selected]);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = draft.trim();
    if (!query || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setDraft('');
    setSelected(undefined);
    setTurns(previous => [...previous, {query}]);
    function finish(turn: Turn) {
      if (!controller.signal.aborted) setTurns(previous => [...previous.slice(0, -1), turn]);
    }
    try {
      const res = await fetch(patients ? '/api/expert/patients' : '/api/expert/knowledge', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, signal: controller.signal,
        body: JSON.stringify({query, ...(patients && {id: id || null, includeLibrary})}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Không thể tra cứu.');
      finish({query, result: data});
    } catch (error) {
      finish({query, error: error instanceof Error && !(error instanceof SyntaxError) && !(error instanceof TypeError)
        ? error.message : 'Không thể tra cứu.'});
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  const citations = (selected ? turns[selected.turn] : last)?.result?.citations ?? [];
  return <>
    <section className={`${styles.panel} ${styles.chat}`} aria-labelledby="expert-chat">
      <h2 id="expert-chat">Trao đổi</h2>
      <div className={styles.stream} ref={stream} role="log" aria-labelledby="expert-chat" tabIndex={0}>
        {!turns.length && <div className={styles.empty}>
          <strong>Bạn muốn tìm hiểu điều gì?</strong>
          <p>Đặt câu hỏi để tra cứu trong các nguồn đã chọn và xem trích dẫn đi kèm.</p>
        </div>}
        {turns.map(({query, result, error}, turn) => <article className={styles.turn} key={turn}>
          <p className={styles.question}><strong>Bạn</strong>{query}</p>
          <div className={styles.answer}>
            <strong>Tra cứu chuyên gia</strong>
            {error ? <p role="alert">{error}</p> : !result ? <p role="status">Đang tra cứu…</p> : <>
              {result.searchMode === 'keyword' && <small>Tạm thời chỉ tìm theo từ khóa.</small>}
              <p>{answerParts(result.answer, result.citations).map((part, index) => typeof part === 'string' ? part :
                <button key={index} type="button" className={styles.ref} aria-controls="expert-citations"
                  aria-label={`Xem trích dẫn ${result.citations[part].ref}`}
                  onClick={() => setSelected({turn, index: part})}>{result.citations[part].ref}</button>)}</p>
              {patients && !!result.citations.length && result.citations.every(c => c.source === 'library') &&
                <small>Không đủ bằng chứng từ hồ sơ. Chỉ có tài liệu tham khảo.</small>}
            </>}
          </div>
        </article>)}
      </div>
      <form className={styles.composer} onSubmit={ask}>
        <label htmlFor="expert-query">Câu hỏi</label>
        <textarea id="expert-query" value={draft} onChange={event => setDraft(event.target.value)} required
          rows={2} maxLength={limit} autoComplete="off" placeholder="Nhập câu hỏi về các nguồn đã chọn…" />
        <div><small>{draft.length}/{limit}</small><button type="submit" disabled={busy || !draft.trim()}>Gửi câu hỏi <span aria-hidden="true">↑</span></button></div>
        <small>Không lưu lịch sử. Mỗi câu hỏi được xử lý độc lập. Không chẩn đoán hoặc đề xuất điều trị.</small>
      </form>
    </section>
    <aside className={`${styles.panel} ${styles.citations}`} id="expert-citations" aria-labelledby="expert-evidence">
      <h2 id="expert-evidence">Trích dẫn <span>{citations.length}</span></h2>
      {!citations.length && <p>Trích dẫn sẽ xuất hiện khi câu trả lời có nguồn tham khảo.</p>}
      {citations.map((c, i) => <figure key={i} className={styles.evidence} tabIndex={selected?.index === i ? -1 : undefined}
        ref={selected?.index === i ? evidence : undefined} data-selected={selected?.index === i}>
        <figcaption><b>{c.ref}</b> {c.source === 'library' ? `Thư viện · ${c.title}` :
          `${c.patient_name} · ${c.patient_id} · Buổi tư vấn ${c.note_date} · ${c.source === 'note' ? 'Ghi chú' : 'Tệp đính kèm'}`}</figcaption>
        {c.section && <div>Mục: {c.section}</div>}
        {c.start_offset != null && c.end_offset != null && <div>Vị trí trong văn bản: {c.start_offset}–{c.end_offset}</div>}
        <blockquote>{c.quote}</blockquote>
        <small>Phiên bản {c.version_id} · Đoạn {c.ordinal == null ? c.id : c.ordinal + (c.source === 'library' ? 1 : 0)}</small>
      </figure>)}
    </aside>
  </>;
}
