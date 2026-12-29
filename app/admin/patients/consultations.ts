export type Version = {id:string;note:string;created_at:string;expires_at:string|null};
export type Consultation = {id:string;note_date:string;consultation_versions:Version[]};
export function currentVersion(visits: Consultation[], date: string) {
  return visits.find(v => v.note_date === date)?.consultation_versions.find(v => v.expires_at === null);
}