"use client";

import { useMemo, useState } from "react";
import { withAdminCsrfHeaders } from "@/lib/csrf-client";
import {
  Eye,
  EyeOff,
  FolderKanban,
  Image as ImageIcon,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import ConfirmDialog from "./ConfirmDialog";
import MediaPreview from "./MediaPreview";
import ProjectEditor from "./ProjectEditor";
import { resolveAdminAssetPreviewSrc, type AdminProject } from "./types";
import styles from "./adminStyles";

interface ProjectManagerProps {
  projects: AdminProject[];
  onChanged: (notice: string) => void;
  onUnauthorized: () => void;
  onError: (message: string) => void;
}

type ProjectFilter = "ALL" | "PUBLISHED" | "DRAFT" | "FEATURED";

export default function ProjectManager({
  projects,
  onChanged,
  onUnauthorized,
  onError,
}: ProjectManagerProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ProjectFilter>("ALL");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<AdminProject | null>(null);
  const [deletingProject, setDeletingProject] = useState<AdminProject | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [previewProject, setPreviewProject] = useState<AdminProject | null>(null);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (filter === "PUBLISHED" && !p.published) return false;
      if (filter === "DRAFT" && p.published) return false;
      if (filter === "FEATURED" && !p.featured) return false;

      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.technologies.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [projects, search, filter]);

  async function togglePublish(project: AdminProject) {
    if (busyId) return;
    setBusyId(project.id);
    onError("");

    try {
      const res = await fetch(`/api/admin/projects/${project.id}`, {
        method: "PATCH",
        headers: withAdminCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ published: !project.published }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to update project status.");
      }

      onChanged(
        project.published
          ? `"${project.title}" moved to Draft.`
          : `"${project.title}" published to portfolio.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Unable to update project.");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete() {
    if (!deletingProject || busyId) return;
    setBusyId(deletingProject.id);
    onError("");

    try {
      const res = await fetch(`/api/admin/projects/${deletingProject.id}`, {
        method: "DELETE",
        headers: withAdminCsrfHeaders(),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to delete project.");
      }

      const removedTitle = deletingProject.title;
      setDeletingProject(null);
      onChanged(`Deleted project "${removedTitle}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Unable to delete project.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Projects Management</h2>
          <p className={styles.panelSub}>
            Manage project case studies, cover images, multi-screenshot galleries, ordering, and publication visibility.
          </p>
        </div>

        <button
          type="button"
          className={styles.btnPrimary}
          onClick={() => {
            setEditingProject(null);
            setEditorOpen(true);
          }}
        >
          <Plus size={16} />
          <span>Add Project</span>
        </button>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <Search size={15} className={styles.searchIcon} aria-hidden="true" />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Search by title, category, slug, or tech..."
            aria-label="Search projects"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className={styles.filterGroup} role="group" aria-label="Filter projects">
          {(["ALL", "PUBLISHED", "DRAFT", "FEATURED"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`${styles.filterChip} ${filter === key ? styles.filterChipActive : ""}`}
            >
              {key === "ALL"
                ? `All (${projects.length})`
                : key === "PUBLISHED"
                  ? `Published (${projects.filter((p) => p.published).length})`
                  : key === "DRAFT"
                    ? `Draft (${projects.filter((p) => !p.published).length})`
                    : `Featured (${projects.filter((p) => p.featured).length})`}
            </button>
          ))}
        </div>
      </div>

      {filteredProjects.length === 0 ? (
        <div className={styles.emptyState}>
          <FolderKanban size={28} />
          <h3 className={styles.emptyTitle}>
            {projects.length === 0 ? "No projects yet" : "No projects match this filter"}
          </h3>
          <p style={{ margin: 0, fontSize: "13px" }}>
            {projects.length === 0
              ? "Add your first project to begin configuring portfolio case studies."
              : "Try clearing the search query or switching filters."}
          </p>
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Project</th>
                <th>Technologies</th>
                <th>Status</th>
                <th>Order</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredProjects.map((project) => {
                const thumbSrc = resolveAdminAssetPreviewSrc(project.image);
                const isBusy = busyId === project.id;
                return (
                  <tr key={project.id}>
                    <td>
                      <div className={styles.thumbCell}>
                        <div className={styles.thumbBox}>
                          {thumbSrc ? (
                            /* eslint-disable-next-line @next/next/no-img-element -- Authenticated private Blob thumbnail */
                            <img
                              src={thumbSrc}
                              alt={project.title}
                              className={styles.thumbImg}
                            />
                          ) : (
                            <ImageIcon size={17} aria-hidden="true" />
                          )}
                        </div>
                        <div>
                          <span className={styles.primaryName}>{project.title}</span>
                          <span className={styles.secondaryMeta}>
                            {project.category} · /{project.slug}
                            {project.screenshots?.length > 0
                              ? ` · ${project.screenshots.length} gallery`
                              : ""}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td>
                      <div className={styles.techList}>
                        {project.technologies.slice(0, 4).map((tech) => (
                          <span key={tech} className={styles.techTag}>
                            {tech}
                          </span>
                        ))}
                        {project.technologies.length > 4 && (
                          <span className={styles.techTag}>
                            +{project.technologies.length - 4}
                          </span>
                        )}
                      </div>
                    </td>

                    <td>
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        <span
                          className={`${styles.statusBadge} ${project.published ? styles.statusPublished : styles.statusDraft}`}
                        >
                          {project.published ? "Published" : "Draft"}
                        </span>
                        {project.featured && (
                          <span className={`${styles.statusBadge} ${styles.statusFeatured}`}>
                            <Star size={11} />
                            Featured
                          </span>
                        )}
                      </div>
                    </td>

                    <td>
                      <span style={{ fontFamily: "var(--font-mono-stack)" }}>
                        #{project.displayOrder ?? 0}
                      </span>
                    </td>

                    <td>
                      <div className={styles.rowActions}>
                        {project.image && (
                          <button
                            type="button"
                            className={styles.iconBtn}
                            onClick={() => setPreviewProject(project)}
                            title="Preview cover image"
                            aria-label={`Preview cover image for ${project.title}`}
                          >
                            <ImageIcon size={15} />
                          </button>
                        )}

                        <button
                          type="button"
                          className={styles.iconBtn}
                          disabled={isBusy}
                          onClick={() => void togglePublish(project)}
                          title={project.published ? "Move to Draft" : "Publish project"}
                          aria-label={
                            project.published
                              ? `Unpublish ${project.title}`
                              : `Publish ${project.title}`
                          }
                        >
                          {project.published ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>

                        <button
                          type="button"
                          className={styles.iconBtn}
                          disabled={isBusy}
                          onClick={() => {
                            setEditingProject(project);
                            setEditorOpen(true);
                          }}
                          title="Edit project"
                          aria-label={`Edit ${project.title}`}
                        >
                          <Pencil size={15} />
                        </button>

                        <button
                          type="button"
                          className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                          disabled={isBusy}
                          onClick={() => setDeletingProject(project)}
                          title="Delete project"
                          aria-label={`Delete ${project.title}`}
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
        <ProjectEditor
          key={editingProject?.id ?? "new"}
          open={editorOpen}
          project={editingProject}
          onClose={() => {
            setEditorOpen(false);
            setEditingProject(null);
          }}
          onUnauthorized={onUnauthorized}
          onSaved={(msg) => {
            setEditorOpen(false);
            setEditingProject(null);
            onChanged(msg);
          }}
        />
      )}

      <MediaPreview
        open={Boolean(previewProject?.image)}
        title={previewProject?.title || ""}
        subtitle={previewProject?.category}
        assetRef={previewProject?.image || null}
        onClose={() => setPreviewProject(null)}
      />

      <ConfirmDialog
        open={Boolean(deletingProject)}
        title="Delete Project Permanently?"
        description={`Are you sure you want to delete "${deletingProject?.title}"? Any unreferenced project cover and gallery files will be safely queued for cleanup.`}
        confirmLabel="Delete Project"
        variant="danger"
        busy={Boolean(deletingProject && busyId === deletingProject.id)}
        onCancel={() => setDeletingProject(null)}
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
}
