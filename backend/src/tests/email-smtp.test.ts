/**
 * SMTP EMAIL INTEGRATION VERIFICATION
 * ==================================
 * Covers:
 *  - SMTP config is read from env vars (Gmail STARTTLS defaults/requirements)
 *  - email delivery success (injected transport, no real network)
 *  - email delivery failure is reported safely and does not throw secrets
 *  - password-reset workflow sends admin request + student completion emails
 *    while preserving in-app notifications and reset history
 *
 * Run: npx tsx src/tests/email-smtp.test.ts
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import os from 'os';
import path from 'path';

import {
  getSmtpConfigIssues,
  readSmtpConfig,
  sendEmail,
  setEmailTransportFactoryForTests,
  verifySmtpConnection,
} from '../services/email.service.js';

function mkTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ksrce-email-smtp-'));
}

describe('SMTP email service', () => {
  const originalEnv = { ...process.env };

  after(() => {
    process.env = { ...originalEnv };
    setEmailTransportFactoryForTests(null);
  });

  it('reads Gmail SMTP config from environment variables only', () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_SECURE = 'false';
    process.env.SMTP_USER = 'mentor.system@gmail.com';
    process.env.SMTP_PASS = 'app-password-value';
    process.env.EMAIL_FROM = 'mentor.system@gmail.com';

    const config = readSmtpConfig(process.env);
    assert.equal(config.host, 'smtp.gmail.com');
    assert.equal(config.port, 587);
    assert.equal(config.secure, false);
    assert.equal(config.user, 'mentor.system@gmail.com');
    assert.equal(config.pass, 'app-password-value');
    assert.equal(config.from, 'mentor.system@gmail.com');
    assert.deepEqual(getSmtpConfigIssues(config), []);
  });

  it('reports missing/invalid SMTP config without exposing secrets', () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_PORT = '465';
    process.env.SMTP_SECURE = 'true';
    process.env.SMTP_USER = '';
    process.env.SMTP_PASS = '';
    process.env.EMAIL_FROM = '';

    const issues = getSmtpConfigIssues(readSmtpConfig(process.env));
    assert.ok(issues.some((i) => i.includes('SMTP_PORT must be 587')));
    assert.ok(issues.some((i) => i.includes('SMTP_SECURE must be false')));
    assert.ok(issues.some((i) => i.includes('SMTP_USER is missing')));
    assert.ok(issues.some((i) => i.includes('SMTP_PASS is missing')));
    assert.ok(issues.some((i) => i.includes('EMAIL_FROM is missing')));
    assert.ok(!issues.join(' ').includes('app-password-value'));
  });

  it('delivers email successfully through the configured transport', async () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_SECURE = 'false';
    process.env.SMTP_USER = 'mentor.system@gmail.com';
    process.env.SMTP_PASS = 'app-password-value';
    process.env.EMAIL_FROM = 'mentor.system@gmail.com';

    const sent: any[] = [];
    setEmailTransportFactoryForTests(() => ({
      async sendMail(message) {
        sent.push(message);
        return { messageId: 'smtp-test-message-id' };
      },
      async verify() {
        return true;
      },
    }));

    const verify = await verifySmtpConnection(process.env);
    assert.equal(verify.ok, true);

    const result = await sendEmail({
      to: 'admin@ksrce.ac.in',
      subject: 'Test subject',
      text: 'Plain text body',
      html: '<p>HTML body</p>',
    });

    assert.equal(result.ok, true);
    assert.equal(result.attempted, true);
    assert.equal(result.messageId, 'smtp-test-message-id');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].from, 'mentor.system@gmail.com');
    assert.deepEqual(sent[0].to, ['admin@ksrce.ac.in']);
    assert.equal(sent[0].subject, 'Test subject');
    assert.equal(sent[0].text, 'Plain text body');
    assert.equal(sent[0].html, '<p>HTML body</p>');
  });

  it('reports delivery failure safely and does not throw', async () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_SECURE = 'false';
    process.env.SMTP_USER = 'mentor.system@gmail.com';
    process.env.SMTP_PASS = 'app-password-value';
    process.env.EMAIL_FROM = 'mentor.system@gmail.com';

    setEmailTransportFactoryForTests(() => ({
      async sendMail() {
        throw new Error('SMTP connection failed');
      },
    }));

    const result = await sendEmail({
      to: 'student@ksrce.ac.in',
      subject: 'Failure case',
      text: 'text',
      html: '<p>html</p>',
    });

    assert.equal(result.ok, false);
    assert.equal(result.attempted, true);
    assert.match(String(result.error), /SMTP connection failed/);
    assert.ok(!String(result.error).includes('app-password-value'));
  });
});

describe('Password reset email integration', () => {
  const originalEnv = { ...process.env };
  let dataDir = '';
  let models: any;
  let requestPasswordReset: any;
  let completePasswordReset: any;
  let sent: any[];

  function mockRes() {
    const res: any = {};
    res.statusCode = 200;
    res.status = (code: number) => {
      res.statusCode = code;
      return res;
    };
    res.json = (body: any) => {
      res.body = body;
      return res;
    };
    return res;
  }

  before(async () => {
    dataDir = mkTempDir();
    process.env.NODE_ENV = 'test';
    process.env.DATA_DIR = dataDir;
    process.env.UPLOADS_DIR = path.join(dataDir, 'uploads');
    process.env.JWT_SECRET = 'email-smtp-test-secret';
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_SECURE = 'false';
    process.env.SMTP_USER = 'mentor.system@gmail.com';
    process.env.SMTP_PASS = 'app-password-value';
    process.env.EMAIL_FROM = 'mentor.system@gmail.com';

    sent = [];
    setEmailTransportFactoryForTests(() => ({
      async sendMail(message) {
        sent.push(message);
        return { messageId: `msg-${sent.length}` };
      },
      async verify() {
        return true;
      },
    }));

    // Import after env/data dir is set.
    models = await import('../models/index.js');
    const ctrl = await import('../modules/password-reset/password-reset.controller.js');
    requestPasswordReset = ctrl.requestPasswordReset;
    completePasswordReset = ctrl.completePasswordReset;
  });

  after(() => {
    setEmailTransportFactoryForTests(null);
    process.env = { ...originalEnv };
    try {
      fs.rmSync(dataDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failure
    }
  });

  it('emails admins on reset request and emails student on completion without breaking in-app flow', async () => {
    const { User, Student, Department, Batch, Notification, PasswordResetRequest, PasswordResetHistory } = models;

    const dept = await Department.create({ name: 'Computer Science and Engineering', code: 'CSE' });
    const batch = await Batch.create({
      name: '2023-2027',
      startYear: 2023,
      endYear: 2027,
      department: dept._id,
      isActive: true,
    });
    const admin = await User.create({
      username: 'admin.smtp',
      email: 'admin.smtp@ksrce.ac.in',
      passwordHash: bcrypt.hashSync('Admin@12345', 10),
      role: 'ADMIN',
      fullName: 'Admin SMTP',
      isActive: true,
    });
    const studentUser = await User.create({
      username: 'student.smtp',
      email: 'student.smtp@ksrce.ac.in',
      passwordHash: bcrypt.hashSync('Student@12345', 10),
      role: 'STUDENT',
      fullName: 'Student SMTP',
      isActive: true,
    });
    const student = await Student.create({
      user: studentUser._id,
      fullName: 'Student SMTP',
      registerNumber: '73152313099',
      department: dept._id,
      batch: batch._id,
      year: 3,
      section: 'A',
      email: 'student.smtp@ksrce.ac.in',
      isActive: true,
    });

    const reqRes = mockRes();
    await requestPasswordReset(
      { body: { registerNumber: '73152313099', email: 'student.smtp@ksrce.ac.in' } },
      reqRes
    );
    assert.equal(reqRes.statusCode, 201);
    assert.equal(reqRes.body?.success, true);

    const adminNotifs = await Notification.find({ user: admin._id, type: 'PASSWORD_RESET_REQUEST' });
    assert.equal(adminNotifs.length, 1);

    const requestRow = await PasswordResetRequest.findOne({ studentId: student._id, status: 'PENDING' });
    assert.ok(requestRow);

    const adminRequestEmail = sent.find((m) => String(m.subject).includes('Password reset request submitted'));
    assert.ok(adminRequestEmail, 'admin request email should be sent');
    assert.ok(String(adminRequestEmail.to).includes('admin.smtp@ksrce.ac.in'));
    assert.ok(String(adminRequestEmail.text).includes('73152313099'));
    assert.ok(!String(adminRequestEmail.text).includes('app-password-value'));

    const completeRes = mockRes();
    await completePasswordReset(
      {
        params: { id: String(requestRow._id) },
        body: { forcePasswordChange: true, remarks: 'reset via admin' },
        user: { id: String(admin._id), role: 'ADMIN', fullName: 'Admin SMTP' },
      },
      completeRes
    );
    assert.equal(completeRes.statusCode, 200);
    assert.equal(completeRes.body?.success, true);
    assert.ok(completeRes.body?.data?.temporaryPassword);

    const studentNotif = await Notification.find({ user: studentUser._id, type: 'PASSWORD_RESET_COMPLETED' });
    assert.equal(studentNotif.length, 1);

    const completionEmail = sent.find((m) => String(m.subject).includes('Your password has been reset'));
    assert.ok(completionEmail, 'student completion email should be sent');
    assert.ok(String(completionEmail.to).includes('student.smtp@ksrce.ac.in'));
    assert.ok(!String(completionEmail.text).includes(completeRes.body.data.temporaryPassword));
    assert.ok(String(completionEmail.text).includes('temporary password is not included'));

    const updatedRequest = await PasswordResetRequest.findById(requestRow._id);
    assert.equal(updatedRequest.status, 'COMPLETED');

    const history = await PasswordResetHistory.find({ requestId: String(requestRow._id) });
    assert.ok(history.length >= 2); // requested + completed
  });
});
