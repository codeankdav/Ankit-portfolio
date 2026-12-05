"use client";

import { useMemo, useState } from "react";
import { withAdminCsrfHeaders } from "@/lib/csrf-client";
import {
  ArrowDown,
  ArrowUp,
  Award,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import AchievementEditor from "./AchievementEditor";
import ConfirmDialog from "./ConfirmDialog";
import MediaPreview from "./MediaPreview";
import {
  ACHIEVEMENT_CATEGORY_LABELS,
  formatAdminDate,
  type AchievementCategory,
  type AdminAchievement,
} from "./types";
import styles from "./adminStyles";

interface AchievementManagerProps {
  achievements: AdminAchievement[];
  onChanged: (notice: string) => void;
  onUnauthorized: () => void;
  onError: (message: string) => void;
}

type CategoryFilter = "ALL" | AchievementCategory;
type StatusFilter = "ALL" | "PUBLISHED" | "DRAFT";

export default function AchievementManager({
  achievements,
  onChanged,
  onUnauthorized,
  onError,
}: AchievementManagerProps) {
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [search, setSearch] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AdminAchievement | null>(null);
  const [deletingItem, setDeletingItem] = useState<AdminAchievement | null>(null);
  const [publishingItem, setPublishingItem] = useState<AdminAchievement | null>(null);
  const [previewItem, setPreviewItem] = useState<AdminAchievement | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return achievements.filter((item) => {
      if (categoryFilter !== "ALL" && item.category !== categoryFilter) return false;
      if (statusFilter === "PUBLISHED" && !item.published) return false;
      if (statusFilter === "DRAFT" && item.published) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.issuingOrganization || "").toLowerCase().includes(q) ||
        (item.credentialId || "").toLowerCase().includes(q) ||
        (item.description || "").toLowerCase().includes(q)
      );
    });
  }, [achievements, categoryFilter, statusFilter, search]);

  async function patchAchievement(
    item: AdminAchievement,
    body: Record<string, unknown>,
    successMsg: string
  ) {
    if (busyId) return;
    setBusyId(item.id);
    onError("");

    try {
      const res = await fetch(`/api/admin/achievements/${item.id}`, {
        method: "PATCH",
        headers: withAdminCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(body),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to update achievement.");
      }

      setPublishingItem(null);
      onChanged(successMsg);
    } catch (err) {
      setPublishingItem(null);
      onError(err instanceof Error ? err.message : "Unable to update achievement.");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete() {
    if (!deletingItem || busyId) return;
    setBusyId(deletingItem.id);
    onError("");

    try {
      const res = await fetch(`/api/admin/achievements/${deletingItem.id}`, {
        method: "DELETE",
        headers: withAdminCsrfHeaders(),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to delete achievement.");
      }

      const removedTitle = deletingItem.title;
      setDeletingItem(null);
      onChanged(`Deleted achievement "${removedTitle}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Unable to delete achievement.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Achievements &amp; Certifications</h2>
          <p className={styles.panelSub}>
            Manage hackathons, internships, courses, and certifications with private certificate storage and PII publication review.
          </p>
        </div>

        <button
          type="button"
          className={styles.btnPrimary}
          onClick={() => {
            setEditingItem(null);
            setEditorOpen(true);
          }}
        >
          <Plus size={16} />
          <span>Add Achievement</span>
        </button>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.filterGroup} role="group" aria-label="Filter by category">
          {(["ALL", "HACKATHON", "INTERNSHIP", "COURSE", "CERTIFICATION"] as const).map(
            (cat) => {
              const count =
                cat === "ALL"
                  ? achievements.length
                  : achievements.filter((a) => a.category === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`${styles.filterChip} ${categoryFilter === cat ? styles.filterChipActive : ""}`}
                >
                  {cat === "ALL"
                    ? `All (${count})`
                    : `${ACHIEVEMENT_CATEGORY_LABELS[cat]}s (${count})`}
                </button>
              );
            }
          )}
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <div className={styles.searchWrap} style={{ minWidth: "220px" }}>
            <Search size={15} className={styles.searchIcon} aria-hidden="true" />
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Search title, issuer, ID..."
              aria-label="Search achievements"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className={styles.select}
            style={{ width: "auto" }}
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          >
            <option value="ALL">All Statuses</option>
            <option value="PUBLISHED">Published Only</option>
            <option value="DRAFT">Drafts Only</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className={styles.emptyState}>
          <Award size={28} />
          <h3 className={styles.emptyTitle}>
            {achievements.length === 0
              ? "No achievements or certificates added yet"
              : "No matching achievements found"}
          </h3>
          <p style={{ margin: 0, fontSize: "13px", maxWidth: "460px" }}>
            {achievements.length === 0
              ? "Add hackathons, internship certificates, courses, or professional certifications here. All new entries start safely as Drafts until you review and publish them."
              : "Adjust your search or category filter to view other credentials."}
          </p>
          {achievements.length === 0 && (
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={() => {
                setEditingItem(null);
                setEditorOpen(true);
              }}
            >
              <Plus size={15} />
              <span>Add First Achievement</span>
            </button>
          )}
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Credential</th>
                <th>Category</th>
                <th>Issuer &amp; Date</th>
                <th>Certificate</th>
                <th>Status</th>
                <th>Order</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => {
                const isBusy = busyId === item.id;
                const isPdf =
                  item.certificateMime === "application/pdf" ||
                  item.certificateUrl?.toLowerCase().includes(".pdf");

                return (
                  <tr key={item.id}>
                    <td>
                      <span className={styles.primaryName}>{item.title}</span>
                      {item.credentialId && (
                        <span className={styles.secondaryMeta}>
                          ID: {item.credentialId}
                        </span>
                      )}
                    </td>

                    <td>
                      <span className={styles.techTag}>
                        {ACHIEVEMENT_CATEGORY_LABELS[item.category]}
                      </span>
                    </td>

                    <td>
                      <span>{item.issuingOrganization || "—"}</span>
                      <span className={styles.secondaryMeta}>
                        {formatAdminDate(item.issueDate)}
                      </span>
                    </td>

                    <td>
                      {item.certificateUrl ? (
                        <button
                          type="button"
                          className={styles.btnSecondary}
                          style={{ padding: "5px 10px", fontSize: "12px" }}
                          onClick={() => setPreviewItem(item)}
                        >
                          {isPdf ? <FileText size={13} /> : <ImageIcon size={13} />}
                          <span>{isPdf ? "View PDF" : "View Image"}</span>
                        </button>
                      ) : (
                        <span style={{ color: "#64748b", fontSize: "12.5px" }}>
                          None attached
                        </span>
                      )}
                    </td>

                    <td>
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        <span
                          className={`${styles.statusBadge} ${item.published ? styles.statusPublished : styles.statusDraft}`}
                        >
                          {item.published ? "Published" : "Draft"}
                        </span>
                        {item.featured && (
                          <span className={`${styles.statusBadge} ${styles.statusFeatured}`}>
                            <Star size={11} />
                            Featured
                          </span>
                        )}
                      </div>
                    </td>

                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                        <span style={{ fontFamily: "var(--font-mono-stack)", minWidth: "24px" }}>
                          #{item.displayOrder}
                        </span>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          style={{ width: "26px", height: "26px" }}
                          disabled={isBusy || item.displayOrder <= 0}
                          onClick={() =>
                            void patchAchievement(
                              item,
                              { displayOrder: Math.max(0, item.displayOrder - 1) },
                              `Moved "${item.title}" higher in order.`
                            )
                          }
                          title="Decrease order number (move earlier)"
                          aria-label={`Move ${item.title} earlier`}
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          style={{ width: "26px", height: "26px" }}
                          disabled={isBusy}
                          onClick={() =>
                            void patchAchievement(
                              item,
                              { displayOrder: item.displayOrder + 1 },
                              `Moved "${item.title}" later in order.`
                            )
                          }
                          title="Increase order number (move later)"
                          aria-label={`Move ${item.title} later`}
                        >
                          <ArrowDown size={12} />
                        </button>
                      </div>
                    </td>

                    <td>
                      <div className={styles.rowActions}>
                        {item.verificationUrl && (
                          <a
                            href={item.verificationUrl}
                            target="_blank"
                            rel="noreferrer"
                            className={styles.iconBtn}
                            title="Open verification link"
                            aria-label={`Verify ${item.title}`}
                          >
                            <ExternalLink size={14} />
                          </a>
                        )}

                        <button
                          type="button"
                          className={styles.iconBtn}
                          disabled={isBusy}
                          onClick={() => {
                            if (item.published) {
                              void patchAchievement(
                                item,
                                { published: false },
                                `"${item.title}" moved to Draft.`
                              );
                            } else {
                              setPublishingItem(item);
                            }
                          }}
                          title={item.published ? "Unpublish" : "Publish achievement"}
                          aria-label={
                            item.published
                              ? `Unpublish ${item.title}`
                              : `Publish ${item.title}`
                          }
                        >
                          {item.published ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>

                        <button
                          type="button"
                          className={styles.iconBtn}
                          disabled={isBusy}
                          onClick={() => {
                            setEditingItem(item);
                            setEditorOpen(true);
                          }}
                          title="Edit achievement"
                          aria-label={`Edit ${item.title}`}
                        >
                          <Pencil size={15} />
                        </button>

                        <button
                          type="button"
                          className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                          disabled={isBusy}
                          onClick={() => setDeletingItem(item)}
                          title="Delete achievement"
                          aria-label={`Delete ${item.title}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editorOpen && (
        <AchievementEditor
          key={editingItem?.id ?? "new"}
          open={editorOpen}
          achievement={editingItem}
          onClose={() => {
            setEditorOpen(false);
            setEditingItem(null);
          }}
          onUnauthorized={onUnauthorized}
          onSaved={(msg) => {
            setEditorOpen(false);
            setEditingItem(null);
            onChanged(msg);
          }}
        />
      )}

      <MediaPreview
        open={Boolean(previewItem?.certificateUrl)}
        title={previewItem?.title || ""}
        subtitle={`${previewItem ? ACHIEVEMENT_CATEGORY_LABELS[previewItem.category] : ""}${previewItem?.issuingOrganization ? ` · ${previewItem.issuingOrganization}` : ""}`}
        assetRef={previewItem?.certificateUrl || null}
        mimeType={previewItem?.certificateMime || null}
        onClose={() => setPreviewItem(null)}
      />

      <ConfirmDialog
        open={Boolean(publishingItem)}
        title="Confirm Publishing Certificate"
        description={`You are about to make "${publishingItem?.title}" publicly visible on your portfolio.`}
        note="Privacy Reminder: Please confirm that any attached certificate image or PDF contains no sensitive personal data (such as home address, phone numbers, handwritten signatures, or government ID numbers)."
        confirmLabel="Publish Publicly"
        variant="warning"
        busy={Boolean(publishingItem && busyId === publishingItem.id)}
        onCancel={() => setPublishingItem(null)}
        onConfirm={() => {
          if (publishingItem) {
            void patchAchievement(
              publishingItem,
              { published: true },
              `Published "${publishingItem.title}" to portfolio.`
            );
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingItem)}
        title="Delete Achievement Permanently?"
        description={`Are you sure you want to delete "${deletingItem?.title}"? Unreferenced certificate assets will be safely cleaned up.`}
        confirmLabel="Delete Achievement"
        variant="danger"
        busy={Boolean(deletingItem && busyId === deletingItem.id)}
        onCancel={() => setDeletingItem(null)}
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
}
