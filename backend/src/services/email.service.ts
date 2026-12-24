/**
 * Reusable SMTP email delivery (Gmail-compatible).
 *
 * Configuration is read ONLY from environment variables:
 *   SMTP_HOST=smtp.gmail.com
 *   SMTP_PORT=587
 *   SMTP_SECURE=false
 *   SMTP_USER / SMTP_PASS / EMAIL_FROM
 *
 * Security:
 * - Credentials are never hardcoded and never written to logs.
 * - Delivery failures are logged safely (no secrets) and returned to callers so
 *   primary application operations can continue.
 */
export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export interface EmailMessage {
  to: string | string[];
  subject: string;
  text: string;
  html: string;
}

export interface EmailDeliveryResult {
  ok: boolean;
  attempted: boolean;
  skipped?: boolean;
  error?: string;
  messageId?: string;
}

export type EmailTransport = {
  sendMail(message: {
    from: string;
    to: string | string[];
    subject: string;
    text: string;
    html: string;
  }): Promise<{ messageId?: string }>;
  verify?(): Promise<true>;
};

export type EmailTransportFactory = (config: SmtpConfig) => EmailTransport | Promise<EmailTransport>;

const DEFAULT_SMTP_HOST = 'smtp.gmail.com';
const DEFAULT_SMTP_PORT = 587;

let transportFactory: EmailTransportFactory = async (config) => {
  // Lazy import so tests (and non-SMTP environments) don't need nodemailer resolved at module load.
  const mod: any = await import('nodemailer');
  const nodemailer = mod.default || mod;
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    // Enforce STARTTLS for Gmail submission on port 587.
    requireTLS: !config.secure && config.port === 587,
    auth: {
      user: config.user,
      pass: config.pass,
    },
  });
};

function parsePort(raw: string | undefined): number {
  const value = Number(String(raw ?? DEFAULT_SMTP_PORT).trim());
  if (!Number.isInteger(value) || value <= 0 || value > 65535) return DEFAULT_SMTP_PORT;
  return value;
}

function parseSecure(raw: string | undefined): boolean {
  return String(raw ?? 'false')
    .trim()
    .toLowerCase() === 'true';
}

export function readSmtpConfig(env: NodeJS.ProcessEnv = process.env): SmtpConfig {
  return {
    host: String(env.SMTP_HOST || DEFAULT_SMTP_HOST).trim() || DEFAULT_SMTP_HOST,
    port: parsePort(env.SMTP_PORT),
    secure: parseSecure(env.SMTP_SECURE),
    user: String(env.SMTP_USER || '').trim(),
    // Keep the app password exactly as provided (secret).
    pass: String(env.SMTP_PASS || ''),
    from: String(env.EMAIL_FROM || '').trim(),
  };
}

export function isSmtpConfigured(config: SmtpConfig = readSmtpConfig()): boolean {
  return Boolean(config.host && config.port && config.user && config.pass && config.from);
}

export function getSmtpConfigIssues(config: SmtpConfig = readSmtpConfig()): string[] {
  const issues: string[] = [];
  if (!config.host) issues.push('SMTP_HOST is missing.');
  if (!config.port) issues.push('SMTP_PORT is missing.');
  if (config.port !== 587) issues.push('SMTP_PORT must be 587 for Gmail STARTTLS.');
  if (config.secure !== false) issues.push('SMTP_SECURE must be false for STARTTLS on port 587.');
  if (config.host.toLowerCase() !== 'smtp.gmail.com') {
    issues.push('SMTP_HOST must be smtp.gmail.com for Gmail SMTP.');
  }
  if (!config.user) issues.push('SMTP_USER is missing.');
  if (!config.pass) issues.push('SMTP_PASS is missing.');
  if (!config.from) issues.push('EMAIL_FROM is missing.');
  return issues;
}

export function describeSmtpConfigForLog(config: SmtpConfig = readSmtpConfig()): Record<string, unknown> {
  return {
    host: config.host,
    port: config.port,
    secure: config.secure,
    userConfigured: Boolean(config.user),
    passConfigured: Boolean(config.pass),
    fromConfigured: Boolean(config.from),
  };
}

function normalizeRecipients(to: string | string[]): string[] {
  const list = Array.isArray(to) ? to : [to];
  return [...new Set(list.map((value) => String(value || '').trim().toLowerCase()).filter(Boolean))];
}

function safeErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message || err.name || 'Email delivery failed.';
  }
  return 'Email delivery failed.';
}

/** Test hook: inject a fake transport factory. Pass null to restore default. */
export function setEmailTransportFactoryForTests(factory: EmailTransportFactory | null): void {
  transportFactory =
    factory ||
    (async (config) => {
      const mod: any = await import('nodemailer');
      const nodemailer = mod.default || mod;
      return nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        requireTLS: !config.secure && config.port === 587,
        auth: {
          user: config.user,
          pass: config.pass,
        },
      });
    });
}

export async function verifySmtpConnection(
  env: NodeJS.ProcessEnv = process.env
): Promise<EmailDeliveryResult> {
  const config = readSmtpConfig(env);
  const issues = getSmtpConfigIssues(config);
  if (issues.length > 0) {
    return { ok: false, attempted: false, skipped: true, error: issues.join(' ') };
  }
  try {
    const transport = await transportFactory(config);
    if (typeof transport.verify === 'function') {
      await transport.verify();
    }
    return { ok: true, attempted: true };
  } catch (err) {
    const error = safeErrorMessage(err);
    console.error('[email] SMTP verification failed:', { ...describeSmtpConfigForLog(config), error });
    return { ok: false, attempted: true, error };
  }
}

export async function sendEmail(
  message: EmailMessage,
  env: NodeJS.ProcessEnv = process.env
): Promise<EmailDeliveryResult> {
  const config = readSmtpConfig(env);
  const recipients = normalizeRecipients(message.to);
  if (recipients.length === 0) {
    return { ok: false, attempted: false, skipped: true, error: 'No recipient email address.' };
  }

  const issues = getSmtpConfigIssues(config);
  if (issues.length > 0) {
    console.warn('[email] Delivery skipped because SMTP is not configured.', {
      ...describeSmtpConfigForLog(config),
      reason: issues[0],
    });
    return { ok: false, attempted: false, skipped: true, error: issues.join(' ') };
  }

  try {
    const transport = await transportFactory(config);
    const info = await transport.sendMail({
      from: config.from,
      to: recipients,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    return { ok: true, attempted: true, messageId: info?.messageId };
  } catch (err) {
    const error = safeErrorMessage(err);
    console.error('[email] Delivery failed:', {
      ...describeSmtpConfigForLog(config),
      recipientCount: recipients.length,
      subject: message.subject,
      error,
    });
    return { ok: false, attempted: true, error };
  }
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
