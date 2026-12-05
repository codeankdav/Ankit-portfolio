"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, History, RefreshCw } from "lucide-react";
import styles from "@/components/admin/adminStyles";
import type { AdminAuditLogEntry } from "@/components/admin/types";

interface ActivityHistoryProps {
  onUnauthorized: () => void;
  onError: (message: string) => void;
}

export default function ActivityHistory({
  onUnauthorized,
  onError,
}: ActivityHistoryProps) {
  const [logs, setLogs] = useState<AdminAuditLogEntry[]>([]);
  const [availableActions, setAvailableActions] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [actionFilter, setActionFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20",
      });
      if (actionFilter !== "ALL") {
        params.set("action", actionFilter);
      }
      if (statusFilter !== "ALL") {
        params.set("status", statusFilter.toLowerCase());
      }

      const response = await fetch(`/api/admin/security/audit?${params.toString()}`, {
        cache: "no-store",
      });

      if (response.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await response.json().catch(() => null)) as
        | {
            logs?: AdminAuditLogEntry[];
            pagination?: {
              page: number;
              limit: number;
              total: number;
              totalPages: number;
            };
            availableActions?: string[];
            error?: string;
          }
        | null;

      if (!response.ok || !data?.logs) {
        throw new Error(data?.error || "Unable to load security activity history.");
      }

      setLogs(data.logs);
      setAvailableActions(Array.isArray(data.availableActions) ? data.availableActions : []);
      if (data.pagination) {
        setTotalPages(data.pagination.totalPages);
        setTotalCount(data.pagination.total);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to load activity history.");
    } finally {
      setLoading(false);
    }
  }, [actionFilter, onError, onUnauthorized, page, statusFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLogs();
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [loadLogs]);

  return (
    <section className={styles.panel} aria-label="Security activity history">
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Audit & Activity History</h2>
          <p className={styles.panelSub}>
            Immutable record of logins, 2FA events, step-up authorizations, and content changes ({totalCount} event{totalCount === 1 ? "" : "s"}).
          </p>
        </div>

        <button
          type="button"
          className={styles.btnSecondary}
          onClick={() => void loadLogs()}
          disabled={loading}
        >
          <RefreshCw size={14} />
          Refresh Events
        </button>
      </div>

      <div className={styles.toolbar}>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <label htmlFor="audit-action-filter" className={styles.fieldLabel}>
            Event Type
          </label>
          <select
            id="audit-action-filter"
            className={styles.select}
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            style={{ width: "auto", minWidth: "220px" }}
          >
            <option value="ALL">All Audit Actions</option>
            {availableActions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.filterGroup}>
          {(["ALL", "SUCCESS", "FAILURE"] as const).map((status) => (
            <button
              key={status}
              type="button"
              className={`${styles.filterChip} ${
                statusFilter === status ? styles.filterChipActive : ""
              }`}
              onClick={() => {
                setStatusFilter(status);
                setPage(1);
              }}
            >
              {status === "ALL"
                ? "All Results"
                : status === "SUCCESS"
                ? "Succeeded"
                : "Blocked / Failed"}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className={styles.emptyState}>Loading security events...</div>
      ) : logs.length === 0 ? (
        <div className={styles.emptyState}>
          <History size={22} style={{ margin: "0 auto 8px", opacity: 0.7 }} />
          <p className={styles.emptyTitle}>No matching audit events</p>
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Time</th>
                <th>Action</th>
                <th>Summary</th>
                <th>Result</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((entry) => (
                <tr key={entry.id}>
                  <td style={{ whiteSpace: "nowrap", fontSize: "12.5px" }}>
                    {new Date(entry.createdAt).toLocaleString()}
                  </td>
                  <td>
                    <span className={styles.techTag}>{entry.action}</span>
                  </td>
                  <td>
                    <div className={styles.primaryName} style={{ fontWeight: 500 }}>
                      {entry.summary}
                    </div>
                    {entry.resourceType && (
                      <div className={styles.secondaryMeta}>
                        {entry.resourceType}
                        {entry.resourceId ? ` · ${entry.resourceId.slice(0, 10)}...` : ""}
                      </div>
                    )}
                  </td>
                  <td>
                    <span
                      className={`${styles.statusBadge} ${
                        entry.success ? styles.statusPublished : styles.statusUnread
                      }`}
                    >
                      {entry.success ? "Allowed" : "Blocked"}
                    </span>
                  </td>
                  <td style={{ fontFamily: "ui-monospace, monospace", fontSize: "12px" }}>
                    {entry.ipHash ? entry.ipHash.slice(0, 12) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginTop: "14px",
          gap: "12px",
        }}
      >
        <span style={{ fontSize: "12.5px", color: "#94a3b8" }}>
          Page {page} of {totalPages}
        </span>

        <div style={{ display: "flex", gap: "8px" }}>
          <button
            type="button"
            className={styles.btnSecondary}
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft size={14} />
            Previous
          </button>
          <button
            type="button"
            className={styles.btnSecondary}
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </section>
  );
}
