
import { PrismaClient } from "@prisma/client";
import { isPrismaError } from "@/lib/prisma-errors";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    transactionOptions: {
      maxWait: 15_000,
      timeout: 25_000,
    },
    log:
      process.env.NODE_ENV === "development"
        ? ["error", "warn"]
        : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}

const TRANSIENT_PRISMA_CODES = ["P1001", "P1002", "P1008", "P1017", "P2024"] as const;

const TRANSIENT_MESSAGE_MARKERS = [
  "Error { kind: Closed",
  "Can't reach database server",
  "Server has closed the connection",
  "ECONNRESET",
  "ETIMEDOUT",
  "ECONNREFUSED",
] as const;

/**
 * Returns true only for transient PostgreSQL/Neon connection or wakeup errors.
 * Validation, auth, and malformed-query errors return false.
 */
export function isTransientDbError(error: unknown): boolean {
  if (TRANSIENT_PRISMA_CODES.some((code) => isPrismaError(error, code))) {
    return true;
  }

  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message?: unknown }).message ?? "")
        : "";

  return TRANSIENT_MESSAGE_MARKERS.some((marker) => message.includes(marker));
}

interface DbRetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
}

/**
 * Executes a Prisma read operation with up to 2 bounded retries on transient
 * connection/wakeup failures. Non-transient errors are rethrown immediately.
 */
export async function withDbRetry<T>(
  operation: () => Promise<T>,
  options: DbRetryOptions = {}
): Promise<T> {
  const maxRetries = Math.max(0, Math.min(options.maxRetries ?? 2, 2));
  const baseDelayMs = Math.max(50, Math.min(options.baseDelayMs ?? 300, 1000));

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxRetries || !isTransientDbError(error)) {
        throw error;
      }

      const delayMs = baseDelayMs * (attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));

      try {
        await db.$connect();
      } catch {
        // Ignore reconnect error here; next operation() attempt surfaces final status
      }
    }
  }
}
