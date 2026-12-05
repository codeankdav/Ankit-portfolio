import crypto from "node:crypto";
import * as OTPAuth from "otpauth";
import QRCode from "qrcode";

export const TOTP_ISSUER = "Ankit Yadav Portfolio";
export const TOTP_LABEL = "Admin";
export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_VALIDATION_WINDOW = 1;
export const RECOVERY_CODE_COUNT = 10;
export const MIN_ADMIN_PASSWORD_LENGTH = 15;
export const MAX_ADMIN_PASSWORD_UTF8_BYTES = 72;

export class TotpConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TotpConfigError";
  }
}

export function getTotpEncryptionKey(): Buffer {
  const raw = process.env.TOTP_ENCRYPTION_KEY?.trim() || "";
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new TotpConfigError(
      "TOTP_ENCRYPTION_KEY must be configured as a 64-character hexadecimal string (32 bytes)."
    );
  }
  const key = Buffer.from(raw, "hex");
  if (key.length !== 32) {
    throw new TotpConfigError("TOTP_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  }
  return key;
}

export function isTotpEncryptionKeyConfigured(): boolean {
  const raw = process.env.TOTP_ENCRYPTION_KEY?.trim() || "";
  return /^[0-9a-fA-F]{64}$/.test(raw) && Buffer.from(raw, "hex").length === 32;
}

function getRecoveryPepper(): Buffer {
  const salt = process.env.AUDIT_LOG_SALT?.trim() || "";
  if (salt.length < 16) {
    throw new TotpConfigError(
      "AUDIT_LOG_SALT must be configured (minimum 16 characters) for recovery code hashing."
    );
  }
  return crypto.createHmac("sha256", salt).update("portfolio:recovery-pepper:v1").digest();
}

export function encryptTotpSecret(base32Secret: string): string {
  const normalized = base32Secret.replace(/\s+/g, "").toUpperCase();
  if (!normalized) {
    throw new Error("Cannot encrypt an empty TOTP secret.");
  }

  const key = getTotpEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(normalized, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `v1:${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptTotpSecret(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Unsupported or malformed encrypted TOTP secret payload.");
  }

  const [, ivHex, tagHex, cipherHex] = parts;
  if (
    !/^[0-9a-fA-F]{24}$/.test(ivHex) ||
    !/^[0-9a-fA-F]{32}$/.test(tagHex) ||
    !/^[0-9a-fA-F]+$/.test(cipherHex)
  ) {
    throw new Error("Malformed encrypted TOTP secret components.");
  }

  const key = getTotpEncryptionKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(cipherHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function formatManualSecret(base32Secret: string): string {
  return base32Secret
    .replace(/\s+/g, "")
    .toUpperCase()
    .replace(/(.{4})/g, "$1 ")
    .trim();
}

function buildTotpInstance(base32Secret: string): OTPAuth.TOTP {
  const secret = OTPAuth.Secret.fromBase32(base32Secret.replace(/\s+/g, "").toUpperCase());
  return new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: TOTP_LABEL,
    algorithm: "SHA1",
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_SECONDS,
    secret,
  });
}

export async function generateTotpEnrollmentMaterial(): Promise<{
  base32Secret: string;
  manualSecret: string;
  otpauthUri: string;
  qrDataUrl: string;
}> {
  const secret = new OTPAuth.Secret({ size: 20 });
  const base32Secret = secret.base32;
  const totp = buildTotpInstance(base32Secret);
  const otpauthUri = totp.toString();
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });

  return {
    base32Secret,
    manualSecret: formatManualSecret(base32Secret),
    otpauthUri,
    qrDataUrl,
  };
}

export function normalizeTotpCode(rawCode: string): string {
  return rawCode.replace(/[\s-]+/g, "").trim();
}

export function verifyTotpCode(
  base32Secret: string,
  rawCode: string,
  nowMs = Date.now()
): { valid: boolean; matchedStep: number | null; normalizedCode: string } {
  const normalizedCode = normalizeTotpCode(rawCode);
  if (!/^\d{6}$/.test(normalizedCode)) {
    return { valid: false, matchedStep: null, normalizedCode };
  }

  const totp = buildTotpInstance(base32Secret);
  const delta = totp.validate({
    token: normalizedCode,
    window: TOTP_VALIDATION_WINDOW,
    timestamp: nowMs,
  });

  if (delta === null) {
    return { valid: false, matchedStep: null, normalizedCode };
  }

  const currentStep = Math.floor(nowMs / (TOTP_PERIOD_SECONDS * 1000));
  return {
    valid: true,
    matchedStep: currentStep + delta,
    normalizedCode,
  };
}

export function generateTotpCodeForTest(base32Secret: string, nowMs = Date.now()): string {
  return buildTotpInstance(base32Secret).generate({ timestamp: nowMs });
}

export function formatRecoveryCode(rawHex: string): string {
  return rawHex
    .toUpperCase()
    .replace(/[^0-9A-F]/g, "")
    .replace(/(.{4})(?=.)/g, "$1-");
}

export function normalizeRecoveryCode(rawInput: string): string {
  return rawInput.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

export function hashRecoveryCode(rawCode: string): string {
  const normalized = normalizeRecoveryCode(rawCode);
  if (!/^[0-9A-F]{32}$/.test(normalized)) {
    throw new Error("Invalid recovery code format.");
  }
  return crypto
    .createHmac("sha256", getRecoveryPepper())
    .update(`recovery:${normalized}`)
    .digest("hex");
}

export function generateRecoveryCodeBatch(count = RECOVERY_CODE_COUNT): Array<{
  plaintext: string;
  codeHash: string;
}> {
  const codes: Array<{ plaintext: string; codeHash: string }> = [];
  for (let i = 0; i < count; i += 1) {
    const rawHex = crypto.randomBytes(16).toString("hex").toUpperCase();
    const plaintext = formatRecoveryCode(rawHex);
    const codeHash = hashRecoveryCode(rawHex);
    codes.push({ plaintext, codeHash });
  }
  return codes;
}

export function validateAdminPasswordPolicy(
  password: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof password !== "string") {
    return { ok: false, error: "Password must be a string." };
  }
  if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: `Password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters long.`,
    };
  }
  const byteLength = Buffer.byteLength(password, "utf8");
  if (byteLength > MAX_ADMIN_PASSWORD_UTF8_BYTES) {
    return {
      ok: false,
      error: `Password must not exceed ${MAX_ADMIN_PASSWORD_UTF8_BYTES} UTF-8 bytes.`,
    };
  }
  if (password.trim().length === 0) {
    return { ok: false, error: "Password cannot consist solely of whitespace." };
  }

  let classes = 0;
  if (/[a-z]/.test(password)) classes += 1;
  if (/[A-Z]/.test(password)) classes += 1;
  if (/\d/.test(password)) classes += 1;
  if (/[^a-zA-Z0-9]/.test(password)) classes += 1;

  if (classes < 3) {
    return {
      ok: false,
      error:
        "Password must include at least three of: lowercase letters, uppercase letters, numbers, and symbols.",
    };
  }

  return { ok: true, value: password };
}
