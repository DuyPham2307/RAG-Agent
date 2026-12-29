export function patientInput(form: FormData) {
  const name = form.get('name'), note = form.get('note'), date = form.get('date');
  if (typeof name !== 'string' || !name.trim() || name.length > 160 || typeof note !== 'string' || !note.trim() || note.length > 12000 || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0,10) !== date) throw new Error('Invalid patient input.');
  return {p_name:name.trim(),p_date:date,p_note:note.trim()};
}