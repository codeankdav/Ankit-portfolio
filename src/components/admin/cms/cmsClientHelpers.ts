import { withAdminCsrfHeaders } from "@/lib/csrf-client";

export interface CmsApiErrorResult {
  kind:
    | "unauthorized"
    | "mfa_required"
    | "stepup_required"
    | "conflict"
    | "rate_limit"
    | "forbidden"
    | "validation"
    | "server";
  status: number;
  code?: string;
  message: string;
}

export class CmsClientRequestError extends Error {
  readonly details: CmsApiErrorResult;

  constructor(details: CmsApiErrorResult) {
    super(details.message);
    this.name = "CmsClientRequestError";
    this.details = details;
  }
}

export function classifyCmsHttpError(
  status: number,
  body: { error?: string; code?: string } | null
): CmsApiErrorResult {
  const code = body?.code;
  if (status === 401) {
    return {
      kind: "unauthorized",
      status,
      code,
      message: body?.error || "Your admin session has expired. Please sign in again.",
    };
  }
  if (status === 403 && code === "MFA_ENROLLMENT_REQUIRED") {
    return {
      kind: "mfa_required",
      status,
      code,
      message:
        body?.error ||
        "Two-factor authentication must be enabled in Security Center before performing this action.",
    };
  }
  if (status === 428 || code === "STEPUP_REQUIRED" || code === "STEPUP_INVALID") {
    return {
      kind: "stepup_required",
      status,
      code,
      message:
        body?.error ||
        "Fresh password and two-factor authentication confirmation is required.",
    };
  }
  if (status === 409 && code === "VERSION_CONFLICT") {
    return {
      kind: "conflict",
      status,
      code,
      message:
        body?.error ||
        "This record was updated in another session or tab. Reload the latest version to compare before overwriting.",
    };
  }
  if (status === 429) {
    return {
      kind: "rate_limit",
      status,
      code,
      message: body?.error || "Too many requests. Please wait briefly and try again.",
    };
  }
  if (status === 403) {
    return {
      kind: "forbidden",
      status,
      code,
      message: body?.error || "Request blocked by security policy (CSRF or permissions).",
    };
  }
  if (status >= 400 && status < 500) {
    return {
      kind: "validation",
      status,
      code,
      message: body?.error || "Invalid input or rejected request.",
    };
  }
  return {
    kind: "server",
    status,
    code,
    message: body?.error || "Temporary server or database failure. Please retry.",
  };
}

export async function cmsFetchJson<T>(
  url: string,
  opts?: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: unknown;
    stepUpToken?: string | null;
    settingsStepUpToken?: string | null;
    signal?: AbortSignal;
  }
): Promise<T> {
  const method = opts?.method ?? "GET";
  const isMutation = method !== "GET";

  const baseHeaders: Record<string, string> = {};
  if (opts?.body !== undefined) {
    baseHeaders["Content-Type"] = "application/json";
  }
  if (opts?.stepUpToken) {
    baseHeaders["X-Step-Up-Token"] = opts.stepUpToken;
  }
  if (opts?.settingsStepUpToken) {
    baseHeaders["X-Settings-Step-Up-Token"] = opts.settingsStepUpToken;
  }

  const response = await fetch(url, {
    method,
    cache: "no-store",
    signal: opts?.signal,
    headers: isMutation ? withAdminCsrfHeaders(baseHeaders) : baseHeaders,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  const data = (await response.json().catch(() => null)) as
    | (T & { error?: string; code?: string })
    | null;

  if (!response.ok) {
    throw new CmsClientRequestError(classifyCmsHttpError(response.status, data));
  }

  return (data ?? {}) as T;
}

export function getCollectionItemLifecycleStatus(row: {
  isPublished: boolean;
  deletedInDraft: boolean;
  isVisibleInDraft: boolean;
  publishedSnapshot: Record<string, unknown> | null;
  draftComparable: Record<string, unknown>;
}): {
  key: "pending_removal" | "hidden" | "new_draft" | "modified" | "published";
  label: string;
} {
  if (row.deletedInDraft) {
    return { key: "pending_removal", label: "Pending Removal" };
  }
  if (!row.isVisibleInDraft) {
    return { key: "hidden", label: "Hidden in Draft" };
  }
  if (!row.isPublished || !row.publishedSnapshot) {
    return { key: "new_draft", label: "New Draft" };
  }
  if (JSON.stringify(row.draftComparable) !== JSON.stringify(row.publishedSnapshot)) {
    return { key: "modified", label: "Modified Draft" };
  }
  return { key: "published", label: "Published" };
}
