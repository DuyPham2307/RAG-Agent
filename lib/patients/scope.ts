type Assigned = {id:string; assigned_expert_id:string; version_id:string; note_date:string; note:string|null; attachment:string|null};

export function assigned(rows: Assigned[], expert: string, id: string | null = null) {
  return rows.filter(row => row.assigned_expert_id === expert && (id === null || row.id === id));
}
