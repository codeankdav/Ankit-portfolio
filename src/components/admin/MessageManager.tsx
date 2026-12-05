"use client";

import { useMemo, useState } from "react";
import { withAdminCsrfHeaders } from "@/lib/csrf-client";
import {
  CheckCheck,
  Mail,
  MailOpen,
  Reply,
  Search,
  Trash2,
} from "lucide-react";
import ConfirmDialog from "./ConfirmDialog";
import { formatAdminDate, type AdminMessage } from "./types";
import styles from "./adminStyles";

interface MessageManagerProps {
  messages: AdminMessage[];
  onChanged: (notice: string) => void;
  onUnauthorized: () => void;
  onError: (message: string) => void;
}

type MessageFilter = "ALL" | "UNREAD" | "READ";

export default function MessageManager({
  messages,
  onChanged,
  onUnauthorized,
  onError,
}: MessageManagerProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<MessageFilter>("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(
    messages[0]?.id ?? null
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deletingMessage, setDeletingMessage] = useState<AdminMessage | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return messages.filter((m) => {
      if (filter === "UNREAD" && m.read) return false;
      if (filter === "READ" && !m.read) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.subject.toLowerCase().includes(q) ||
        m.message.toLowerCase().includes(q)
      );
    });
  }, [messages, filter, search]);

  const activeMessage =
    filtered.find((m) => m.id === selectedId) ?? filtered[0] ?? null;
  const unreadCount = messages.filter((m) => !m.read).length;

  async function toggleRead(msg: AdminMessage) {
    if (busyId) return;
    setBusyId(msg.id);
    onError("");

    try {
      const res = await fetch(`/api/admin/messages/${msg.id}`, {
        method: "PATCH",
        headers: withAdminCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ read: !msg.read }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to update message status.");
      }

      onChanged(msg.read ? "Marked message as unread." : "Marked message as read.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Unable to update message.");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete() {
    if (!deletingMessage || busyId) return;
    setBusyId(deletingMessage.id);
    onError("");

    try {
      const res = await fetch(`/api/admin/messages/${deletingMessage.id}`, {
        method: "DELETE",
        headers: withAdminCsrfHeaders(),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to delete message.");
      }

      if (selectedId === deletingMessage.id) {
        setSelectedId(null);
      }
      setDeletingMessage(null);
      onChanged("Message deleted.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Unable to delete message.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Contact Messages</h2>
          <p className={styles.panelSub}>
            {unreadCount} unread of {messages.length} total inquiries. Messages render safely as plain text.
          </p>
        </div>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <Search size={15} className={styles.searchIcon} aria-hidden="true" />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Search sender, email, subject..."
            aria-label="Search contact messages"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className={styles.filterGroup} role="group" aria-label="Filter messages">
          {(["ALL", "UNREAD", "READ"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`${styles.filterChip} ${filter === key ? styles.filterChipActive : ""}`}
            >
              {key === "ALL"
                ? `All (${messages.length})`
                : key === "UNREAD"
                  ? `Unread (${unreadCount})`
                  : `Read (${messages.length - unreadCount})`}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className={styles.emptyState}>
          <Mail size={28} />
          <h3 className={styles.emptyTitle}>
            {messages.length === 0 ? "No contact messages yet" : "No messages match filter"}
          </h3>
          <p style={{ margin: 0, fontSize: "13px" }}>
            {messages.length === 0
              ? "Inquiries submitted from the portfolio contact terminal will appear here."
              : "Try clearing the search query or switching inbox filters."}
          </p>
        </div>
      ) : (
        <div className={styles.inboxLayout}>
          <div className={styles.messageList} role="list" aria-label="Inbox list">
            {filtered.map((msg) => {
              const selected = activeMessage?.id === msg.id;
              return (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() => setSelectedId(msg.id)}
                  className={`${styles.messageListItem} ${selected ? styles.messageListItemSelected : ""}`}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", width: "100%" }}>
                    <strong style={{ fontSize: "13.5px", color: "#f8fafc" }}>
                      {msg.name}
                    </strong>
                    <span
                      className={`${styles.statusBadge} ${msg.read ? styles.statusRead : styles.statusUnread}`}
                    >
                      {msg.read ? "Read" : "Unread"}
                    </span>
                  </div>
                  <span style={{ fontSize: "13px", fontWeight: 500, color: "#cbd5e1" }}>
                    {msg.subject}
                  </span>
                  <span style={{ fontSize: "11.5px", color: "#94a3b8" }}>
                    {msg.email} · {formatAdminDate(msg.createdAt)}
                  </span>
                </button>
              );
            })}
          </div>

          {activeMessage && (
            <article className={styles.panel} style={{ background: "rgba(15, 23, 42, 0.48)" }}>
              <div className={styles.panelHeader}>
                <div>
                  <span
                    className={`${styles.statusBadge} ${activeMessage.read ? styles.statusRead : styles.statusUnread}`}
                    style={{ marginBottom: "8px" }}
                  >
                    {activeMessage.read ? "Read" : "Unread"}
                  </span>
                  <h3 className={styles.panelTitle}>{activeMessage.subject}</h3>
                  <p className={styles.panelSub}>
                    From <strong>{activeMessage.name}</strong> ({activeMessage.email}) ·{" "}
                    {formatAdminDate(activeMessage.createdAt)}
                  </p>
                </div>
              </div>

              <p className={styles.messageBody}>{activeMessage.message}</p>

              <div className={styles.rowActions} style={{ flexWrap: "wrap" }}>
                <a
                  href={`mailto:${encodeURIComponent(activeMessage.email)}?subject=${encodeURIComponent(`Re: ${activeMessage.subject}`)}`}
                  className={styles.btnPrimary}
                >
                  <Reply size={15} />
                  <span>Reply via Email</span>
                </a>

                <button
                  type="button"
                  className={styles.btnSecondary}
                  disabled={busyId === activeMessage.id}
                  onClick={() => void toggleRead(activeMessage)}
                >
                  {activeMessage.read ? <MailOpen size={15} /> : <CheckCheck size={15} />}
                  <span>{activeMessage.read ? "Mark as Unread" : "Mark as Read"}</span>
                </button>

                <button
                  type="button"
                  className={styles.btnDanger}
                  disabled={busyId === activeMessage.id}
                  onClick={() => setDeletingMessage(activeMessage)}
                >
                  <Trash2 size={15} />
                  <span>Delete</span>
                </button>
              </div>
            </article>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingMessage)}
        title="Delete Contact Message?"
        description={`Delete the message "${deletingMessage?.subject}" from ${deletingMessage?.name}? This cannot be undone.`}
        confirmLabel="Delete Message"
        variant="danger"
        busy={Boolean(deletingMessage && busyId === deletingMessage.id)}
        onCancel={() => setDeletingMessage(null)}
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
}
