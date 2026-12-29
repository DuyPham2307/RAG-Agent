import {test} from 'node:test';
import assert from 'node:assert/strict';
import {patientInput} from '../lib/patients/input.ts';

test('patient input validates dates without a checkbox', () => {
  const form = new FormData();
  for (const [key,value] of Object.entries({name:'Synthetic A', note:'Example note', date:'2026-02-30'})) form.set(key,value);
  assert.throws(() => patientInput(form));
  form.set('date','2026-02-28');
  assert.deepEqual(patientInput(form), {p_name:'Synthetic A',p_date:'2026-02-28',p_note:'Example note'});
});
import {assigned} from '../lib/patients/scope.ts';
test('single and all-case lookup isolate experts and honor reassignment', () => {
  const rows = [{id:'A',assigned_expert_id:'one'}, {id:'B',assigned_expert_id:'two'}, {id:'C',assigned_expert_id:'one'}];
  assert.deepEqual(assigned(rows,'one').map(r=>r.id), ['A','C']);
  assert.deepEqual(assigned(rows,'one','B'), []);
  assert.deepEqual(assigned(rows,'one','C'), [rows[2]]);
  rows[2].assigned_expert_id = 'two';
  assert.deepEqual(assigned(rows,'one','C'), []);
});
import {currentVersion} from '../app/admin/patients/consultations.ts';
test('same date revises its current note; a new day starts empty', () => {
  const visits = [
    {note_date:'2026-02-02', consultation_versions:[{note:'later',expires_at:null}]},
    {note_date:'2026-02-01', consultation_versions:[{note:'old',expires_at:'2026-02-08'}, {note:'current',expires_at:null}]},
  ];
  assert.equal(currentVersion(visits,'2026-02-01').note,'current');
  assert.equal(currentVersion(visits,'2026-02-03'),undefined);
});