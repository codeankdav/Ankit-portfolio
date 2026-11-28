
"use client";

import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  FileText,
  Upload,
  ExternalLink,
  RefreshCw,
} from "lucide-react";

type Resume = {
  id: string;
  url: string;
  filename: string;
  createdAt: string;
};

export default function ResumeManager() {
  const router = useRouter();

  const [resume, setResume] = useState<Resume | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadResume = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/admin/resume", {
        cache: "no-store",
      });

      if (response.status === 401) {
        router.replace("/admin/login");
        return;
      }

      if (!response.ok) {
        throw new Error("Unable to load resume.");
      }

      const data = await response.json();
      setResume(data.resume);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Loading failed."
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    let ignore = false;

    async function fetchData() {
      try {
        const response = await fetch("/api/admin/resume", {
          cache: "no-store",
        });

        if (ignore) return;

        if (response.status === 401) {
          router.replace("/admin/login");
          return;
        }

        if (!response.ok) {
          throw new Error("Unable to load resume.");
        }

        const data = await response.json();
        if (ignore) return;
        setResume(data.resume);
      } catch (err) {
        if (!ignore) {
          setError(
            err instanceof Error ? err.message : "Loading failed."
          );
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    fetchData();

    return () => {
      ignore = true;
    };
  }, [router]);

  async function uploadResume(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (!file) {
      setError("Please select a PDF file.");
      return;
    }

    setUploading(true);
    setError("");
    setSuccess("");

    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch("/api/admin/resume", {
        method: "POST",
        body: formData,
      });

      const data = await response.json();

      if (response.status === 401) {
        router.replace("/admin/login");
        return;
      }

      if (!response.ok) {
        throw new Error(data.error || "Upload failed.");
      }

      setResume(data.resume);
      setFile(null);
      setSuccess("Resume uploaded successfully!");

      const input = document.getElementById(
        "resume-file"
      ) as HTMLInputElement | null;

      if (input) input.value = "";
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Upload failed."
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div
      className="resume-manager-block"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "18px",
        width: "100%",
      }}
    >
      <div className="dashboard-section-heading">
        <h2>Resume Management</h2>

        <button
          type="button"
          onClick={loadResume}
          aria-label="Refresh resume"
          className="refresh-btn"
          style={{
            background: "transparent",
            border: "1px solid rgba(255, 255, 255, 0.15)",
            color: "#aaa",
            borderRadius: "7px",
            padding: "8px",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <RefreshCw size={17} />
        </button>
      </div>

      {loading ? (
        <p style={{ opacity: 0.7, padding: "10px 0" }}>Loading resume information...</p>
      ) : resume ? (
        <div
          className="resume-current-card"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "16px",
            padding: "18px 22px",
            borderRadius: "12px",
            background: "rgba(155, 112, 255, 0.08)",
            border: "1px solid rgba(155, 112, 255, 0.25)",
          }}
        >
          <div
            className="resume-current-info"
            style={{ display: "flex", alignItems: "center", gap: "14px" }}
          >
            <div
              style={{
                width: "44px",
                height: "44px",
                borderRadius: "10px",
                background: "rgba(155, 112, 255, 0.15)",
                display: "grid",
                placeItems: "center",
                color: "#b49aff",
              }}
            >
              <FileText size={22} />
            </div>
            <div>
              <strong style={{ fontSize: "15px", color: "#fff", display: "block" }}>
                {resume.filename}
              </strong>
              <p style={{ fontSize: "12px", color: "#aaa5bb", margin: "4px 0 0 0" }}>
                Uploaded: {new Date(resume.createdAt).toLocaleDateString()}
              </p>
            </div>
          </div>

          <a
            href={resume.url}
            target="_blank"
            rel="noreferrer"
            className="resume-preview-link"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "9px 16px",
              borderRadius: "8px",
              background: "rgba(255, 255, 255, 0.08)",
              border: "1px solid rgba(255, 255, 255, 0.18)",
              color: "#fff",
              fontSize: "13px",
              fontWeight: "500",
              textDecoration: "none",
            }}
          >
            <span>View Resume</span>
            <ExternalLink size={15} />
          </a>
        </div>
      ) : (
        <div
          className="resume-empty-notice"
          style={{
            padding: "18px 20px",
            borderRadius: "10px",
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px dashed rgba(255, 255, 255, 0.15)",
            color: "#aaa5bb",
            fontSize: "13px",
          }}
        >
          <p>No active resume uploaded yet. Select a PDF below and click &quot;Upload Resume&quot;.</p>
        </div>
      )}

      <form
        onSubmit={uploadResume}
        className="resume-upload-box"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "16px",
          padding: "22px",
          borderRadius: "14px",
          background: "#15141f",
          border: "1px solid rgba(255, 255, 255, 0.08)",
        }}
      >
        <label
          htmlFor="resume-file"
          className="resume-file-label"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            fontSize: "13px",
            fontWeight: "600",
            color: "#d1ccdc",
          }}
        >
          <span>Select PDF Document (Max 4MB)</span>
          <input
            id="resume-file"
            type="file"
            accept=".pdf,application/pdf"
            onChange={(e) => {
              setFile(e.target.files?.[0] || null);
              setError("");
              setSuccess("");
            }}
            style={{
              display: "block",
              width: "100%",
              padding: "12px 14px",
              borderRadius: "8px",
              background: "#1c1a29",
              border: "1px dashed rgba(155, 112, 255, 0.4)",
              color: "#f5f3ff",
              fontSize: "13px",
              cursor: "pointer",
            }}
          />
        </label>

        {file && (
          <div
            className="resume-selected-file"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              padding: "10px 14px",
              borderRadius: "8px",
              background: "rgba(34, 197, 94, 0.1)",
              border: "1px solid rgba(34, 197, 94, 0.25)",
              color: "#22c55e",
              fontSize: "13px",
            }}
          >
            <FileText size={16} />
            <span>
              Ready to upload: <strong style={{ color: "#fff" }}>{file.name}</strong> (
              {(file.size / 1024 / 1024).toFixed(2)} MB)
            </span>
          </div>
        )}

        <div>
          <button
            type="submit"
            disabled={!file || uploading}
            className="resume-submit-btn"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "11px 24px",
              borderRadius: "8px",
              background: !file || uploading ? "rgba(155, 112, 255, 0.4)" : "#9b70ff",
              color: "#fff",
              border: "none",
              fontWeight: "600",
              fontSize: "14px",
              cursor: !file || uploading ? "not-allowed" : "pointer",
              transition: "background 0.2s ease",
            }}
          >
            <Upload size={17} />
            {uploading
              ? "Uploading..."
              : resume
                ? "Replace Resume"
                : "Upload Resume"}
          </button>
        </div>
      </form>

      {error && (
        <p className="dashboard-error" style={{ margin: "0" }} role="alert">
          {error}
        </p>
      )}

      {success && (
        <p className="dashboard-success" style={{ margin: "0" }} role="status">
          {success}
        </p>
      )}
    </div>
  );
}
