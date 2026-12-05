"use client";

import { useId, useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { withAdminCsrfHeaders } from "@/lib/csrf-client";
import type { UploadPurpose, UploadedAssetMetadata } from "./types";
import styles from "./adminStyles";

interface MediaUploaderProps {
  purpose: UploadPurpose;
  accept: string;
  allowPdf?: boolean;
  label: string;
  helperText: string;
  disabled?: boolean;
  onUnauthorized: () => void;
  onUploadingChange?: (busy: boolean) => void;
  onUploaded: (asset: UploadedAssetMetadata) => void;
}

const MAX_BYTES = 4 * 1024 * 1024;

export default function MediaUploader({
  purpose,
  accept,
  allowPdf = false,
  label,
  helperText,
  disabled = false,
  onUnauthorized,
  onUploadingChange,
  onUploaded,
}: MediaUploaderProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  async function processFile(file: File | null | undefined) {
    if (!file || uploading || disabled) return;

    setError("");

    if (file.size === 0) {
      setError("Selected file is empty.");
      return;
    }

    if (file.size > MAX_BYTES) {
      setError("File exceeds the 4 MB upload limit.");
      return;
    }

    const lowerName = file.name.toLowerCase();
    const isImageExt =
      lowerName.endsWith(".png") ||
      lowerName.endsWith(".jpg") ||
      lowerName.endsWith(".jpeg") ||
      lowerName.endsWith(".webp");
    const isPdfExt = allowPdf && lowerName.endsWith(".pdf");

    if (!isImageExt && !isPdfExt) {
      setError(
        allowPdf
          ? "Allowed formats: PNG, JPEG, WebP, or PDF."
          : "Allowed formats: PNG, JPEG, or WebP."
      );
      return;
    }

    setUploading(true);
    onUploadingChange?.(true);

    try {
      const formData = new FormData();
      formData.append("purpose", purpose);
      formData.append("file", file);

      const response = await fetch("/api/admin/upload", {
        method: "POST",
        headers: withAdminCsrfHeaders(),
        body: formData,
      });

      if (response.status === 401) {
        onUnauthorized();
        return;
      }

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Upload failed.");
      }

      onUploaded(data as UploadedAssetMetadata);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      <label
        htmlFor={inputId}
        className={`${styles.uploadZone} ${dragging ? styles.uploadZoneActive : ""} ${uploading || disabled ? styles.uploadZoneDisabled : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploading && !disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!uploading && !disabled) {
            void processFile(e.dataTransfer.files?.[0]);
          }
        }}
      >
        <input
          id={inputId}
          ref={inputRef}
          type="file"
          accept={accept}
          disabled={uploading || disabled}
          style={{ display: "none" }}
          onChange={(e) => {
            void processFile(e.target.files?.[0]);
          }}
        />
        {uploading ? (
          <Loader2
            size={20}
            style={{ color: "#38bdf8", animation: "spin 1s linear infinite" }}
            aria-hidden="true"
          />
        ) : (
          <Upload size={20} style={{ color: "#38bdf8" }} aria-hidden="true" />
        )}
        <span style={{ fontSize: "13px", fontWeight: 600, color: "#f1f5f9" }}>
          {uploading ? "Uploading securely to private storage..." : label}
        </span>
        <span className={styles.fieldHelp}>{helperText}</span>
      </label>

      {error && (
        <div className={styles.bannerError} role="alert">
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
