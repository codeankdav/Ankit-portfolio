
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ResumeManager from "@/components/admin/ResumeManager";
import {
  FolderKanban,
  Mail,
  LogOut,
  RefreshCw,
  ExternalLink,
  Plus,
  Pencil,
  Trash2,
  X,
  Save,
  Eye,
  EyeOff,
} from "lucide-react";

type Project = {
  id: string;
  title: string;
  slug: string;
  category: string;
  description: string;
  technologies: string[];
  image: string | null;
  githubUrl: string | null;
  liveUrl: string | null;
  featured: boolean;
  published: boolean;
};

type Message = {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  read: boolean;
  createdAt: string;
};

type ProjectForm = {
  title: string;
  slug: string;
  category: string;
  description: string;
  technologies: string;
  image: string;
  githubUrl: string;
  liveUrl: string;
  featured: boolean;
  published: boolean;
};

const emptyForm: ProjectForm = {
  title: "",
  slug: "",
  category: "",
  description: "",
  technologies: "",
  image: "",
  githubUrl: "",
  liveUrl: "",
  featured: false,
  published: true,
};

export default function Dashboard() {
  const router = useRouter();

  const [projects, setProjects] = useState<Project[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshIndex, setRefreshIndex] = useState(0);

  const [form, setForm] = useState<ProjectForm>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    let ignore = false;

    async function fetchData() {
      setLoading(true);
      setError("");

      try {
        const [p, m] = await Promise.all([
          fetch("/api/admin/projects", { cache: "no-store" }),
          fetch("/api/admin/messages", { cache: "no-store" }),
        ]);

        if (ignore) return;

        if (p.status === 401 || m.status === 401) {
          router.replace("/admin/login");
          return;
        }

        if (!p.ok || !m.ok) {
          throw new Error("Unable to load dashboard");
        }

        const [pData, mData] = await Promise.all([
          p.json(),
          m.json(),
        ]);

        if (ignore) return;

        setProjects(pData);
        setMessages(mData);
      } catch (err) {
        if (!ignore) {
          console.error(err);
          setError("Could not connect to your backend.");
        }
      } finally {
        if (!ignore) setLoading(false);
      }
    }

    fetchData();

    return () => {
      ignore = true;
    };
  }, [router, refreshIndex]);

  function loadDashboard() {
    setRefreshIndex((prev) => prev + 1);
  }

  function openCreateForm() {
    setEditingId(null);
    setForm(emptyForm);
    setError("");
    setNotice("");
    setShowForm(true);
  }

  function openEditForm(project: Project) {
    setEditingId(project.id);

    setForm({
      title: project.title,
      slug: project.slug,
      category: project.category,
      description: project.description,
      technologies: project.technologies.join(", "),
      image: project.image || "",
      githubUrl: project.githubUrl || "",
      liveUrl: project.liveUrl || "",
      featured: project.featured,
      published: project.published,
    });

    setError("");
    setNotice("");
    setShowForm(true);
  }

  function closeForm() {
    if (saving) return;

    setShowForm(false);
    setEditingId(null);
    setForm(emptyForm);
  }

  function updateField<K extends keyof ProjectForm>(
    key: K,
    value: ProjectForm[K]
  ) {
    setForm((prev) => ({
      ...prev,
      [key]: value,
    }));
  }

  async function saveProject(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    setSaving(true);
    setError("");
    setNotice("");

    const payload = {
      ...form,
      technologies: form.technologies
        .split(",")
        .map((tech) => tech.trim())
        .filter(Boolean),
      image: form.image.trim() || "",
      githubUrl: form.githubUrl.trim() || "",
      liveUrl: form.liveUrl.trim() || "",
    };

    try {
      const response = await fetch(
        editingId
          ? `/api/admin/projects/${editingId}`
          : "/api/admin/projects",
        {
          method: editingId ? "PATCH" : "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await response.json();

      if (response.status === 401) {
        router.replace("/admin/login");
        return;
      }

      if (!response.ok) {
        throw new Error(data.error || "Unable to save project");
      }

      setShowForm(false);
      setEditingId(null);
      setForm(emptyForm);
      setNotice(
        editingId
          ? "Project updated successfully."
          : "Project created successfully."
      );

      loadDashboard();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong."
      );
    } finally {
      setSaving(false);
    }
  }

  async function togglePublish(project: Project) {
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/admin/projects/${project.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            published: !project.published,
          }),
        }
      );

      const data = await response.json();

      if (response.status === 401) {
        router.replace("/admin/login");
        return;
      }

      if (!response.ok) {
        throw new Error(data.error || "Unable to update project");
      }

      setNotice(
        project.published
          ? "Project unpublished successfully."
          : "Project published successfully."
      );

      loadDashboard();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to update project."
      );
    }
  }

  async function deleteProject(id: string) {
    if (!window.confirm("Delete this project permanently?")) return;

    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/admin/projects/${id}`,
        { method: "DELETE" }
      );

      const data = await response.json();

      if (response.status === 401) {
        router.replace("/admin/login");
        return;
      }

      if (!response.ok) {
        throw new Error(data.error || "Unable to delete project");
      }

      setNotice("Project deleted successfully.");
      loadDashboard();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Project could not be deleted."
      );
    }
  }

  async function logout() {
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
      });

      if (!response.ok) {
        setError("Logout failed. Please try again.");
        return;
      }

      router.replace("/admin/login");
      router.refresh();
    } catch {
      setError("Unable to connect to logout service.");
    }
  }

  return (
    <main className="dashboard">
      <header className="dashboard-header">
        <div>
          <span className="eyebrow">ANKIT YADAV / ADMIN</span>
          <h1>Control Center.</h1>
        </div>

        <div className="dashboard-actions">
          <button
            onClick={loadDashboard}
            aria-label="Refresh dashboard"
            type="button"
          >
            <RefreshCw size={17} />
          </button>

          <button onClick={logout} type="button">
            <LogOut size={17} />
            Logout
          </button>

          <a href="/" target="_blank" rel="noreferrer">
            <ExternalLink size={17} />
            Website
          </a>
        </div>
      </header>

      {error && (
        <p className="dashboard-error" role="alert">
          {error}
        </p>
      )}

      {notice && (
        <p className="dashboard-success" role="status">
          {notice}
        </p>
      )}

      {loading ? (
        <p>Loading your portfolio data...</p>
      ) : (
        <>
          <div className="dashboard-stats">
            <article>
              <FolderKanban size={25} />
              <span>Total Projects</span>
              <strong>{projects.length}</strong>
            </article>

            <article>
              <Mail size={25} />
              <span>Total Messages</span>
              <strong>{messages.length}</strong>
            </article>

            <article>
              <Mail size={25} />
              <span>Unread Messages</span>
              <strong>
                {messages.filter((m) => !m.read).length}
              </strong>
            </article>
          </div>

          <section className="dashboard-panel">
            <div className="dashboard-section-heading">
              <h2>Manage Projects</h2>

              <button
                type="button"
                onClick={openCreateForm}
                className="add-project-button"
              >
                <Plus size={17} />
                Add Project
              </button>
            </div>

            {projects.map((project) => (
              <div className="dashboard-row" key={project.id}>
                <div className="project-admin-info">
                  <strong>{project.title}</strong>
                  <span>{project.category}</span>
                  <span>
                    {project.featured ? "Featured" : "Standard"}
                  </span>
                </div>

                <span
                  className={
                    project.published
                      ? "project-status published"
                      : "project-status draft"
                  }
                >
                  {project.published ? "Published" : "Draft"}
                </span>

                <div className="project-admin-actions">
                  <button
                    type="button"
                    onClick={() => togglePublish(project)}
                    title={
                      project.published ? "Unpublish" : "Publish"
                    }
                  >
                    {project.published ? (
                      <EyeOff size={17} />
                    ) : (
                      <Eye size={17} />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditForm(project)}
                    title="Edit project"
                  >
                    <Pencil size={17} />
                  </button>

                  <button
                    type="button"
                    className="danger-button"
                    onClick={() => deleteProject(project.id)}
                    title="Delete project"
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </div>
            ))}

            {projects.length === 0 && (
              <p>No projects added yet.</p>
            )}
          </section>

          <section className="dashboard-panel">
            <ResumeManager />
          </section>

          <section className="dashboard-panel">
            <h2>Contact Messages</h2>

            {messages.map((message) => (
              <article className="message-card" key={message.id}>
                <div className="message-heading">
                  <strong>{message.name}</strong>
                  <span>
                    {new Date(message.createdAt).toLocaleDateString()}
                  </span>
                </div>

                <a href={`mailto:${message.email}`}>
                  {message.email}
                </a>

                <h4>{message.subject}</h4>
                <p>{message.message}</p>

                <span>{message.read ? "Read" : "Unread"}</span>
              </article>
            ))}

            {messages.length === 0 && (
              <p>No messages received yet.</p>
            )}
          </section>
        </>
      )}

      {showForm && (
        <div className="project-modal-backdrop">
          <section
            className="project-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="project-form-title"
          >
            <div className="project-modal-heading">
              <div>
                <span className="eyebrow">PROJECT MANAGER</span>
                <h2 id="project-form-title" style={{ fontSize: "22px", fontWeight: "700", marginTop: "4px" }}>
                  {editingId ? "Edit Project" : "Add New Project"}
                </h2>
              </div>

              <button
                type="button"
                onClick={closeForm}
                disabled={saving}
                aria-label="Close form"
                className="modal-close-btn"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={saveProject}>
              <div className="form-grid-2">
                <label>
                  <span>Project Title *</span>
                  <input
                    required
                    minLength={2}
                    maxLength={100}
                    value={form.title}
                    onChange={(e) => {
                      const title = e.target.value;
                      updateField("title", title);

                      if (!editingId) {
                        updateField(
                          "slug",
                          title
                            .toLowerCase()
                            .trim()
                            .replace(/[^a-z0-9]+/g, "-")
                            .replace(/^-|-$/g, "")
                        );
                      }
                    }}
                    placeholder="e.g. Q-Line Security"
                  />
                </label>

                <label>
                  <span>Project Slug *</span>
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    pattern="[a-z0-9-]+"
                    value={form.slug}
                    onChange={(e) =>
                      updateField("slug", e.target.value)
                    }
                    placeholder="e.g. q-line-security"
                  />
                </label>
              </div>

              <div className="form-grid-2">
                <label>
                  <span>Category *</span>
                  <input
                    required
                    minLength={2}
                    value={form.category}
                    onChange={(e) =>
                      updateField("category", e.target.value)
                    }
                    placeholder="e.g. AI / CYBERSECURITY"
                  />
                </label>

                <label>
                  <span>Technologies *</span>
                  <input
                    required
                    value={form.technologies}
                    onChange={(e) =>
                      updateField("technologies", e.target.value)
                    }
                    placeholder="Next.js, Python, FastAPI"
                  />
                  <small>Separate with commas</small>
                </label>
              </div>

              <label>
                <span>Description *</span>
                <textarea
                  required
                  minLength={10}
                  maxLength={3000}
                  rows={4}
                  value={form.description}
                  onChange={(e) =>
                    updateField("description", e.target.value)
                  }
                  placeholder="Detail the problem, architecture, stack, and features..."
                />
              </label>

              <div className="form-grid-3">
                <label>
                  <span>GitHub Repository URL</span>
                  <input
                    type="url"
                    value={form.githubUrl}
                    onChange={(e) =>
                      updateField("githubUrl", e.target.value)
                    }
                    placeholder="https://github.com/..."
                  />
                </label>

                <label>
                  <span>Live Demo URL</span>
                  <input
                    type="url"
                    value={form.liveUrl}
                    onChange={(e) =>
                      updateField("liveUrl", e.target.value)
                    }
                    placeholder="https://..."
                  />
                </label>

                <label>
                  <span>Cover Image URL</span>
                  <input
                    type="url"
                    value={form.image}
                    onChange={(e) =>
                      updateField("image", e.target.value)
                    }
                    placeholder="https://..."
                  />
                </label>
              </div>

              <div className="form-checkboxes">
                <label className="project-checkbox">
                  <input
                    type="checkbox"
                    checked={form.featured}
                    onChange={(e) =>
                      updateField("featured", e.target.checked)
                    }
                  />
                  <span>Featured Project</span>
                </label>

                <label className="project-checkbox">
                  <input
                    type="checkbox"
                    checked={form.published}
                    onChange={(e) =>
                      updateField("published", e.target.checked)
                    }
                  />
                  <span>Publish to Portfolio</span>
                </label>
              </div>

              <div className="project-form-actions">
                <button
                  type="button"
                  onClick={closeForm}
                  disabled={saving}
                  className="btn-cancel"
                >
                  Cancel
                </button>

                <button type="submit" disabled={saving} className="btn-submit">
                  <Save size={16} />
                  {saving
                    ? "Saving..."
                    : editingId
                      ? "Update Project"
                      : "Create Project"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
