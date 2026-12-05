"use client";

import { useState } from "react";
import { AlertCircle, Download, FileText, Loader2 } from "lucide-react";
import "./resume-actions.css";

function extractFilenameFromDisposition(
  headerValue: string | null
): string | null {
  if (!headerValue) return null;
  const quoted = headerValue.match(/filename="([^"]+)"/i);
  if (quoted?.[1]) return quoted[1].trim();
  const bare = headerValue.match(/filename=([^;\s]+)/i);
  if (bare?.[1]) return bare[1].replace(/^"+|"+$/g, "").trim();
  return null;
}

export default function ResumeActions() {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  async function handleDownload() {
    if (downloading) return;
    setDownloading(true);
    setError("");

    try {
      const response = await fetch("/api/resume?download=1", {
        method: "GET",
        cache: "no-store",
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(
          body?.error || "Resume PDF is currently unavailable. Please retry."
        );
      }

      const blob = await response.blob();
      const filename =
        extractFilenameFromDisposition(
          response.headers.get("Content-Disposition")
        ) || "resume.pdf";

      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to download resume right now."
      );
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="resume-actions-group">
      <a
        href="/api/resume"
        target="_blank"
        rel="noopener noreferrer"
        className="resume-action-btn"
        aria-label="View active resume PDF in a new tab"
      >
        <FileText size={15} aria-hidden="true" />
        <span>View Resume</span>
      </a>

      <button
        type="button"
        onClick={() => void handleDownload()}
        disabled={downloading}
        className="resume-action-btn resume-action-download"
        aria-label="Download active resume PDF"
      >
        {downloading ? (
          <>
            <Loader2 size={15} className="spin-icon" aria-hidden="true" />
            <span>Downloading...</span>
          </>
        ) : (
          <>
            <Download size={15} aria-hidden="true" />
            <span>Download Resume</span>
          </>
        )}
      </button>

      {error && (
        <p className="resume-action-error" role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
