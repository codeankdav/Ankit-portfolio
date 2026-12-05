"use client";

import { useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Star,
  Trash2,
  UploadCloud,
} from "lucide-react";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import styles from "@/components/admin/adminStyles";
import {
  APPROVED_CATEGORY_ICONS,
  APPROVED_TECH_ICON_KEYS,
  MAX_SKILLS_PER_CATEGORY,
  MAX_TOTAL_SKILLS,
} from "@/lib/cms-identity";
import {
  cmsFetchJson,
  CmsClientRequestError,
  getCollectionItemLifecycleStatus,
} from "./cmsClientHelpers";
import type {
  CmsCategoryIcon,
  CmsSkillCategoryRow,
  CmsSkillItemRow,
  CmsTechIconKey,
} from "./CmsTypes";
import { TechCategoryIcon, TechItemBrandIcon } from "./TechSkillIcon";

interface ArsenalManagerProps {
  categories: CmsSkillCategoryRow[];
  onRefresh: () => Promise<void>;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onUnauthorized: () => void;
}

export default function ArsenalManager({
  categories,
  onRefresh,
  onNotice,
  onError,
  onUnauthorized,
}: ArsenalManagerProps) {
  const [selectedCatId, setSelectedCatId] = useState<string>(
    () => categories[0]?.id ?? ""
  );
  const [editingCat, setEditingCat] = useState<CmsSkillCategoryRow | null>(null);
  const [catForm, setCatForm] = useState({
    label: "",
    shortLabel: "",
    iconKey: "terminal" as CmsCategoryIcon,
    accentHex: "#38bdf8",
    isVisibleInDraft: true,
  });

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CmsSkillItemRow | null>(null);
  const [itemForm, setItemForm] = useState({
    categoryId: "",
    name: "",
    iconKey: "GenericCode" as CmsTechIconKey,
    featured: false,
    isVisibleInDraft: true,
  });

  const [deletingItem, setDeletingItem] = useState<CmsSkillItemRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const orderedCategories = [...categories].sort(
    (a, b) => a.displayOrder - b.displayOrder
  );
  const totalSkillsCount = orderedCategories.reduce((sum, c) => sum + c.skills.length, 0);
  const pendingCount = orderedCategories.filter((cat) => {
    const catStatus = getCollectionItemLifecycleStatus({
      isPublished: cat.isPublished,
      deletedInDraft: cat.deletedInDraft,
      isVisibleInDraft: cat.isVisibleInDraft,
      publishedSnapshot: cat.publishedSnapshot,
      draftComparable: {
        layerKey: cat.layerKey,
        label: cat.label,
        shortLabel: cat.shortLabel,
        iconKey: cat.iconKey,
        accentHex: cat.accentHex,
        displayOrder: cat.displayOrder,
      },
    });
    if (catStatus.key !== "published") return true;
    return cat.skills.some((item) => {
      const s = getCollectionItemLifecycleStatus({
        isPublished: item.isPublished,
        deletedInDraft: item.deletedInDraft,
        isVisibleInDraft: item.isVisibleInDraft,
        publishedSnapshot: item.publishedSnapshot,
        draftComparable: {
          categoryId: item.categoryId,
          categoryLayerKey: cat.layerKey,
          name: item.name,
          iconKey: item.iconKey,
          featured: item.featured,
          displayOrder: item.displayOrder,
        },
      });
      return s.key !== "published";
    });
  }).length;

  const activeCategory =
    orderedCategories.find((c) => c.id === selectedCatId) ?? orderedCategories[0] ?? null;

  function handleClientError(err: unknown, fallback: string) {
    if (err instanceof CmsClientRequestError) {
      if (err.details.kind === "unauthorized") {
        onUnauthorized();
        return;
      }
      if (err.details.kind === "conflict") {
        void onRefresh();
      }
      onError(err.details.message);
      return;
    }
    onError(err instanceof Error ? err.message : fallback);
  }

  function openCategoryEdit(cat: CmsSkillCategoryRow) {
    setEditingCat(cat);
    setCatForm({
      label: cat.label,
      shortLabel: cat.shortLabel,
      iconKey: cat.iconKey,
      accentHex: cat.accentHex,
      isVisibleInDraft: cat.isVisibleInDraft,
    });
  }

  async function saveCategoryEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingCat || busy) return;
    setBusy(true);
    try {
      await cmsFetchJson(`/api/admin/cms/skills/categories/${editingCat.id}`, {
        method: "PATCH",
        body: {
          expectedVersion: editingCat.version,
          label: catForm.label.trim(),
          shortLabel: catForm.shortLabel.trim(),
          iconKey: catForm.iconKey,
          accentHex: catForm.accentHex.trim(),
          isVisibleInDraft: catForm.isVisibleInDraft,
        },
      });
      setEditingCat(null);
      await onRefresh();
      onNotice(`Updated category "${catForm.label}" in draft.`);
    } catch (err) {
      handleClientError(err, "Unable to update category.");
    } finally {
      setBusy(false);
    }
  }

  async function moveCategoryOrder(index: number, direction: -1 | 1) {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= orderedCategories.length || busy) return;
    const a = orderedCategories[index];
    const b = orderedCategories[targetIdx];
    setBusy(true);
    try {
      await cmsFetchJson(`/api/admin/cms/skills/categories/${a.id}`, {
        method: "PATCH",
        body: { expectedVersion: a.version, displayOrder: targetIdx },
      });
      await cmsFetchJson(`/api/admin/cms/skills/categories/${b.id}`, {
        method: "PATCH",
        body: { expectedVersion: b.version, displayOrder: index },
      });
      await onRefresh();
      onNotice(`Updated category order in draft.`);
    } catch (err) {
      handleClientError(err, "Failed to reorder categories.");
    } finally {
      setBusy(false);
    }
  }

  function openAddItemModal() {
    if (!activeCategory) return;
    setEditingItem(null);
    setItemForm({
      categoryId: activeCategory.id,
      name: "",
      iconKey: "GenericCode",
      featured: false,
      isVisibleInDraft: true,
    });
    setItemModalOpen(true);
  }

  function openEditItemModal(item: CmsSkillItemRow) {
    setEditingItem(item);
    setItemForm({
      categoryId: item.categoryId,
      name: item.name,
      iconKey: APPROVED_TECH_ICON_KEYS.includes(item.iconKey as CmsTechIconKey)
        ? (item.iconKey as CmsTechIconKey)
        : "GenericCode",
      featured: item.featured,
      isVisibleInDraft: item.isVisibleInDraft,
    });
    setItemModalOpen(true);
  }

  async function submitSkillItem(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);

    try {
      if (editingItem) {
        await cmsFetchJson(`/api/admin/cms/skills/items/${editingItem.id}`, {
          method: "PATCH",
          body: {
            expectedVersion: editingItem.version,
            categoryId: itemForm.categoryId,
            name: itemForm.name.trim(),
            iconKey: itemForm.iconKey,
            featured: itemForm.featured,
            isVisibleInDraft: itemForm.isVisibleInDraft,
          },
        });
        onNotice(`Updated skill "${itemForm.name}" in draft.`);
      } else {
        const targetCat = orderedCategories.find((c) => c.id === itemForm.categoryId);
        await cmsFetchJson("/api/admin/cms/skills/items", {
          method: "POST",
          body: {
            categoryId: itemForm.categoryId,
            name: itemForm.name.trim(),
            iconKey: itemForm.iconKey,
            featured: itemForm.featured,
            displayOrder: targetCat?.skills.length ?? 0,
            isVisibleInDraft: itemForm.isVisibleInDraft,
          },
        });
        onNotice(`Added skill "${itemForm.name}" to draft.`);
      }
      setItemModalOpen(false);
      await onRefresh();
    } catch (err) {
      handleClientError(err, "Unable to save skill item.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleItemVisibility(item: CmsSkillItemRow) {
    if (busy) return;
    setBusy(true);
    try {
      await cmsFetchJson(`/api/admin/cms/skills/items/${item.id}`, {
        method: "PATCH",
        body: {
          expectedVersion: item.version,
          isVisibleInDraft: !item.isVisibleInDraft,
        },
      });
      await onRefresh();
      onNotice(
        item.isVisibleInDraft
          ? `"${item.name}" hidden in draft.`
          : `"${item.name}" restored to visible draft.`
      );
    } catch (err) {
      handleClientError(err, "Unable to toggle visibility.");
    } finally {
      setBusy(false);
    }
  }

  async function moveSkillOrder(
    items: CmsSkillItemRow[],
    index: number,
    direction: -1 | 1
  ) {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= items.length || busy) return;
    const a = items[index];
    const b = items[targetIdx];
    setBusy(true);
    try {
      await cmsFetchJson(`/api/admin/cms/skills/items/${a.id}`, {
        method: "PATCH",
        body: { expectedVersion: a.version, displayOrder: targetIdx },
      });
      await cmsFetchJson(`/api/admin/cms/skills/items/${b.id}`, {
        method: "PATCH",
        body: { expectedVersion: b.version, displayOrder: index },
      });
      await onRefresh();
      onNotice(`Reordered "${a.name}" in draft.`);
    } catch (err) {
      handleClientError(err, "Unable to reorder skill.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteItem() {
    if (!deletingItem || busy) return;
    setBusy(true);
    try {
      const res = await cmsFetchJson<{ deferredUntilPublish?: boolean }>(
        `/api/admin/cms/skills/items/${deletingItem.id}`,
        { method: "DELETE" }
      );
      setDeletingItem(null);
      await onRefresh();
      onNotice(
        res.deferredUntilPublish
          ? `"${deletingItem.name}" staged for removal upon next collection publish (still live until published).`
          : `Removed unpublished draft skill "${deletingItem.name}".`
      );
    } catch (err) {
      handleClientError(err, "Unable to remove skill.");
    } finally {
      setBusy(false);
    }
  }

  async function publishCollections() {
    if (busy || publishing) return;
    setPublishing(true);
    try {
      await cmsFetchJson("/api/admin/cms/publish", {
        method: "POST",
        body: { scope: "collections" },
      });
      await onRefresh();
      onNotice("Published Technical Arsenal, Education, and Experience changes.");
    } catch (err) {
      handleClientError(err, "Collection publish failed.");
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <div
        className={styles.panel}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
          padding: "14px 18px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <span className={`${styles.statusBadge} ${styles.statusRead}`}>
            Capacity: {totalSkillsCount} / {MAX_TOTAL_SKILLS} Total Skills
          </span>
          <span className={`${styles.statusBadge} ${styles.statusRead}`}>
            Max {MAX_SKILLS_PER_CATEGORY} Skills / Category
          </span>
          {pendingCount > 0 ? (
            <span className={`${styles.statusBadge} ${styles.statusPending}`}>
              {pendingCount} Category Pending Publish
            </span>
          ) : (
            <span className={`${styles.statusBadge} ${styles.statusPublished}`}>
              All Categories Synced
            </span>
          )}
        </div>

        <button
          type="button"
          className={styles.btnPrimary}
          onClick={() => void publishCollections()}
          disabled={publishing || busy}
        >
          <UploadCloud size={15} />
          {publishing ? "Publishing..." : "Publish Collections"}
        </button>
      </div>

      <div className={styles.overviewGrid}>
        {/* Six Spatial Categories */}
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>3D Spatial Categories (6 Layers)</h2>
              <p className={styles.panelSub}>
                Layers map deterministically to Three.js amphitheater zones in <code>arsenalNetworkData</code>.
              </p>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {orderedCategories.map((cat, idx) => {
              const selected = activeCategory?.id === cat.id;
              const catStatus = getCollectionItemLifecycleStatus({
                isPublished: cat.isPublished,
                deletedInDraft: cat.deletedInDraft,
                isVisibleInDraft: cat.isVisibleInDraft,
                publishedSnapshot: cat.publishedSnapshot,
                draftComparable: {
                  layerKey: cat.layerKey,
                  label: cat.label,
                  shortLabel: cat.shortLabel,
                  iconKey: cat.iconKey,
                  accentHex: cat.accentHex,
                  displayOrder: cat.displayOrder,
                },
              });

              return (
                <div
                  key={cat.id}
                  style={{
                    padding: "12px 14px",
                    borderRadius: "10px",
                    border: selected
                      ? "1px solid rgba(56, 189, 248, 0.5)"
                      : "1px solid rgba(148, 163, 184, 0.16)",
                    background: selected
                      ? "rgba(14, 34, 66, 0.65)"
                      : "rgba(15, 23, 42, 0.62)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedCatId(cat.id)}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "inherit",
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      cursor: "pointer",
                      textAlign: "left",
                      padding: 0,
                      flex: 1,
                      minWidth: "160px",
                    }}
                  >
                    <span
                      style={{
                        width: "32px",
                        height: "32px",
                        borderRadius: "8px",
                        display: "grid",
                        placeItems: "center",
                        background: "rgba(15, 23, 42, 0.9)",
                        border: `1px solid ${cat.accentHex}`,
                        color: cat.accentHex,
                        flexShrink: 0,
                      }}
                    >
                      <TechCategoryIcon iconKey={cat.iconKey} size={15} />
                    </span>
                    <div>
                      <div className={styles.primaryName}>
                        {cat.label}{" "}
                        <span className={styles.techTag} style={{ marginLeft: "4px" }}>
                          {cat.skills.length}/{MAX_SKILLS_PER_CATEGORY}
                        </span>
                      </div>
                      <div className={styles.secondaryMeta}>
                        Layer: <code>{cat.layerKey}</code> ·{" "}
                        {catStatus.label}
                      </div>
                    </div>
                  </button>

                  <div className={styles.rowActions}>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      aria-label={`Move ${cat.label} up`}
                      disabled={idx === 0 || busy}
                      onClick={() => void moveCategoryOrder(idx, -1)}
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      aria-label={`Move ${cat.label} down`}
                      disabled={idx === orderedCategories.length - 1 || busy}
                      onClick={() => void moveCategoryOrder(idx, 1)}
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      aria-label={`Edit ${cat.label}`}
                      onClick={() => openCategoryEdit(cat)}
                    >
                      <Pencil size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Active Category Skill Items */}
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>
                {activeCategory ? activeCategory.label : "Skills"} ({activeCategory?.skills.length ?? 0} / {MAX_SKILLS_PER_CATEGORY})
              </h2>
              <p className={styles.panelSub}>
                Approved symbols map directly to crisp UI &amp; WebGL brand badges, with <code>GenericCode</code> fallback.
              </p>
            </div>
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={openAddItemModal}
              disabled={
                !activeCategory ||
                activeCategory.skills.length >= MAX_SKILLS_PER_CATEGORY ||
                totalSkillsCount >= MAX_TOTAL_SKILLS ||
                busy
              }
            >
              <Plus size={15} />
              Add Skill
            </button>
          </div>

          {!activeCategory || activeCategory.skills.length === 0 ? (
            <div className={styles.emptyState}>
              No technologies in this category yet.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {[...activeCategory.skills]
                .sort((a, b) => a.displayOrder - b.displayOrder)
                .map((item, idx, arr) => {
                  const status = getCollectionItemLifecycleStatus({
                    isPublished: item.isPublished,
                    deletedInDraft: item.deletedInDraft,
                    isVisibleInDraft: item.isVisibleInDraft,
                    publishedSnapshot: item.publishedSnapshot,
                    draftComparable: {
                      categoryId: item.categoryId,
                      categoryLayerKey: activeCategory.layerKey,
                      name: item.name,
                      iconKey: item.iconKey,
                      featured: item.featured,
                      displayOrder: item.displayOrder,
                    },
                  });

                  const badgeClass =
                    status.key === "published"
                      ? styles.statusPublished
                      : status.key === "new_draft"
                      ? styles.statusDraft
                      : status.key === "pending_removal"
                      ? styles.statusRemoval
                      : status.key === "hidden"
                      ? styles.statusHidden
                      : styles.statusPending;

                  return (
                    <div
                      key={item.id}
                      className={styles.diffBox}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "10px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <TechItemBrandIcon iconKey={item.iconKey} size={20} />
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                            <strong className={styles.primaryName}>{item.name}</strong>
                            {item.featured && (
                              <span className={`${styles.statusBadge} ${styles.statusFeatured}`}>
                                <Star size={11} style={{ marginRight: "3px" }} />
                                Featured
                              </span>
                            )}
                            <span className={`${styles.statusBadge} ${badgeClass}`}>
                              {status.label}
                            </span>
                          </div>
                          <div className={styles.secondaryMeta}>
                            Icon: {item.iconKey} · Order #{idx + 1} · v{item.version}
                          </div>
                        </div>
                      </div>

                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Move ${item.name} up`}
                          disabled={idx === 0 || busy}
                          onClick={() => void moveSkillOrder(arr, idx, -1)}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Move ${item.name} down`}
                          disabled={idx === arr.length - 1 || busy}
                          onClick={() => void moveSkillOrder(arr, idx, 1)}
                        >
                          <ArrowDown size={14} />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={
                            item.isVisibleInDraft
                              ? `Hide ${item.name} in draft`
                              : `Show ${item.name} in draft`
                          }
                          disabled={busy}
                          onClick={() => void toggleItemVisibility(item)}
                        >
                          {item.isVisibleInDraft ? <Eye size={14} /> : <EyeOff size={14} />}
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Edit ${item.name}`}
                          disabled={busy}
                          onClick={() => openEditItemModal(item)}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtnDanger}
                          aria-label={`Delete ${item.name}`}
                          disabled={busy}
                          onClick={() => setDeletingItem(item)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      </div>

      {/* Category Edit Modal */}
      {editingCat && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true" aria-labelledby="cat-modal-title">
          <div className={styles.modalCardCompact}>
            <div className={styles.modalHeader}>
              <h3 id="cat-modal-title" className={styles.modalTitle}>
                Edit Category ({editingCat.layerKey})
              </h3>
            </div>
            <form className={styles.formStack} onSubmit={saveCategoryEdit}>
              <div className={styles.field}>
                <label htmlFor="cat-label" className={styles.fieldLabel}>Display Label</label>
                <input
                  id="cat-label"
                  className={styles.input}
                  value={catForm.label}
                  maxLength={48}
                  required
                  onChange={(e) => setCatForm({ ...catForm, label: e.target.value })}
                />
              </div>
              <div className={styles.formGrid2}>
                <div className={styles.field}>
                  <label htmlFor="cat-short" className={styles.fieldLabel}>3D HUD Short Label</label>
                  <input
                    id="cat-short"
                    className={styles.input}
                    value={catForm.shortLabel}
                    maxLength={24}
                    required
                    onChange={(e) => setCatForm({ ...catForm, shortLabel: e.target.value })}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="cat-icon" className={styles.fieldLabel}>Icon Identifier</label>
                  <select
                    id="cat-icon"
                    className={styles.select}
                    value={catForm.iconKey}
                    onChange={(e) =>
                      setCatForm({ ...catForm, iconKey: e.target.value as CmsCategoryIcon })
                    }
                  >
                    {APPROVED_CATEGORY_ICONS.map((icon) => (
                      <option key={icon} value={icon}>
                        {icon}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className={styles.field}>
                <label htmlFor="cat-accent" className={styles.fieldLabel}>Accent Color (#RRGGBB)</label>
                <input
                  id="cat-accent"
                  className={styles.input}
                  value={catForm.accentHex}
                  pattern="^#[0-9a-fA-F]{6}$"
                  required
                  onChange={(e) => setCatForm({ ...catForm, accentHex: e.target.value })}
                />
              </div>
              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={catForm.isVisibleInDraft}
                  onChange={(e) =>
                    setCatForm({ ...catForm, isVisibleInDraft: e.target.checked })
                  }
                />
                <span>Visible in Draft Arsenal</span>
              </label>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => setEditingCat(null)}
                  disabled={busy}
                >
                  Cancel
                </button>
                <button type="submit" className={styles.btnPrimary} disabled={busy}>
                  {busy ? "Saving..." : "Save Category Draft"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Skill Item Add/Edit Modal */}
      {itemModalOpen && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true" aria-labelledby="skill-modal-title">
          <div className={styles.modalCardCompact}>
            <div className={styles.modalHeader}>
              <h3 id="skill-modal-title" className={styles.modalTitle}>
                {editingItem ? `Edit Skill: ${editingItem.name}` : "Add Technology Skill"}
              </h3>
            </div>
            <form className={styles.formStack} onSubmit={submitSkillItem}>
              <div className={styles.field}>
                <label htmlFor="skill-cat-select" className={styles.fieldLabel}>Category Layer</label>
                <select
                  id="skill-cat-select"
                  className={styles.select}
                  value={itemForm.categoryId}
                  onChange={(e) =>
                    setItemForm({ ...itemForm, categoryId: e.target.value })
                  }
                >
                  {orderedCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} ({c.skills.length}/{MAX_SKILLS_PER_CATEGORY})
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.formGrid2}>
                <div className={styles.field}>
                  <label htmlFor="skill-name-input" className={styles.fieldLabel}>Technology Name</label>
                  <input
                    id="skill-name-input"
                    className={styles.input}
                    value={itemForm.name}
                    maxLength={32}
                    placeholder="e.g. TypeScript"
                    required
                    onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                  />
                </div>

                <div className={styles.field}>
                  <label htmlFor="skill-icon-select" className={styles.fieldLabel}>
                    Approved Symbol
                  </label>
                  <select
                    id="skill-icon-select"
                    className={styles.select}
                    value={itemForm.iconKey}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, iconKey: e.target.value as CmsTechIconKey })
                    }
                  >
                    {APPROVED_TECH_ICON_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {key === "GenericCode" ? "GenericCode (Fallback Icon)" : key}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className={styles.diffBox} style={{ flexDirection: "row", alignItems: "center", gap: "10px" }}>
                <TechItemBrandIcon iconKey={itemForm.iconKey} size={22} />
                <span style={{ fontSize: "12.5px", color: "#cbd5e1" }}>
                  Selected Symbol Preview: <strong>{itemForm.iconKey}</strong>
                </span>
              </div>

              <div className={styles.checkboxRow}>
                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={itemForm.featured}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, featured: e.target.checked })
                    }
                  />
                  <span>Featured in 3D Network</span>
                </label>

                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={itemForm.isVisibleInDraft}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, isVisibleInDraft: e.target.checked })
                    }
                  />
                  <span>Visible in Draft</span>
                </label>
              </div>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => setItemModalOpen(false)}
                  disabled={busy}
                >
                  Cancel
                </button>
                <button type="submit" className={styles.btnPrimary} disabled={busy}>
                  {busy ? "Saving..." : editingItem ? "Save Skill Draft" : "Add Skill Draft"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deletingItem !== null}
        title="Remove Skill from Draft?"
        description={
          deletingItem?.isPublished
            ? `"${deletingItem.name}" is currently published. Removing it marks it Pending Removal in draft without affecting the public website until you click Publish Collections.`
            : `Permanently delete unpublished draft skill "${deletingItem?.name}"?`
        }
        confirmLabel="Remove"
        variant="danger"
        busy={busy}
        onCancel={() => setDeletingItem(null)}
        onConfirm={() => void confirmDeleteItem()}
      />
    </div>
  );
}
