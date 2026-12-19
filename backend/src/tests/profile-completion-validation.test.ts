import assert from 'assert';
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('profile-validation');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;
const PORT = 5098;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'profile-validation-secret';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';

const BASE = `http://127.0.0.1:${PORT}`;

async function j(method: string, path: string, body?: any, token?: string) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
function ok(name: string, cond: boolean, detail='') {
  if (!cond) { console.error('FAIL', name, detail); process.exitCode = 1; } else { console.log('PASS', name, detail); }
}
async function waitForHealth() {
  for (let i = 0; i < 60; i++) { try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return; } catch {} await new Promise(r=>setTimeout(r,500)); }
  throw new Error('server never became healthy');
}

async function main() {
  await import('../index.js');
  await waitForHealth();
  const { User, Student, Department, Batch } = await import('../models/index.js');
  const cse: any = await Department.findOne({ code: 'CSE' }) || await Department.findOne({});
  const batch: any = await Batch.findOne({ name: '2024-2028' }) || await Batch.findOne({});
  assert(cse && batch, 'bootstrap missing dept/batch');

  const hash = bcrypt.hashSync('QaTest@12345', 4);
  const user: any = await User.create({ username:'valstu01', passwordHash:hash, role:'STUDENT', email:'valstu@test.local', fullName:'Validation Test Student', department:cse._id, isActive:true });
  await Student.create({ user:user._id, registerNumber:'VALTEST001', fullName:'Validation Test Student', department:cse._id, batch:batch._id, year:1, section:'A', profileCompleted:false, email:'valstu@test.local' });

  const login = await j('POST','/api/auth/login',{username:'valstu01',password:'QaTest@12345'});
  ok('student login', login.status===200 && !!login.data?.data?.token, `status=${login.status}`);
  const token = login.data?.data?.token;
  if(!token) throw new Error('no token');

  const basePayload = {
    mobileNumber:'9876543210', email:'valstu@test.local', dob:'2005-01-01', bloodGroup:'O+',
    residentialType:'DAY_SCHOLAR', address:{addressLine:'1 Test St', village:'Test', taluk:'Test', district:'Namakkal', pincode:'637001'},
    fatherName:'Test Father', fatherContact:'9876543211', fatherOccupation:'Farmer',
    motherName:'Test Mother', motherContact:'9876543212', motherOccupation:'Homemaker',
    tenthMark:450, tenthSchool:'Test School', twelfthMark:500, twelfthSchool:'Test School 2', cutoffMark:150,
    admissionType:'COUNSELLING', year:1, section:'A', siblings:0,
    semesters:[]
  };

  const badEnum = await j('POST','/api/students/complete-profile',{...basePayload, residentialType:'Day Scholar'}, token);
  ok('invalid enum returns 400 (not 500)', badEnum.status === 400, `status=${badEnum.status}`);
  ok('invalid enum message present', !!badEnum.data?.message, `msg=${badEnum.data?.message}`);

  const missing = await j('POST','/api/students/complete-profile',{ mobileNumber:'9876543210' }, token);
  ok('missing required fields returns 400', missing.status === 400, `status=${missing.status}`);

  const malformed = await j('POST','/api/students/complete-profile',{...basePayload, year:'not-a-year', section:123, tenthMark:'abc'}, token);
  ok('malformed fields returns 400/422', malformed.status === 400 || malformed.status === 422, `status=${malformed.status}`);

  const valid = await j('POST','/api/students/complete-profile', basePayload, token);
  ok('valid payload returns 200', valid.status === 200, `status=${valid.status} msg=${valid.data?.message}`);
  ok('valid payload marks completed', valid.data?.data?.profileCompleted === true, `data=${JSON.stringify(valid.data?.data)}`);

  const again = await j('POST','/api/students/complete-profile', basePayload, token);
  ok('repeat submission does not 500', again.status !== 500, `status=${again.status}`);

  console.log('ALL DONE');
  await store.teardown();
  process.exit(process.exitCode || 0);
}
main().catch((e)=>{ console.error(e); process.exit(1); });
