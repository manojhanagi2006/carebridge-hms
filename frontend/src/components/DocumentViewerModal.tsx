import { useEffect, useState } from "react";
import { AlertCircle, ExternalLink, FileText, X } from "lucide-react";
import { fetchAuthorizedFileBlobUrl } from "../api/client";
import type { ClinicalDocument } from "../types";
import { HospitalBadge, StatusBadge } from "./StatusBadge";

export function DocumentViewerModal({
  document,
  onClose,
}: {
  document: ClinicalDocument | null;
  onClose: () => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!document) return;
    let active = true;
    let currentUrl: string | null = null;
    setLoading(true);
    setError(null);
    fetchAuthorizedFileBlobUrl(document.id)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        currentUrl = url;
        setBlobUrl(url);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load protected file");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [document?.id]);

  if (!document) return null;

  const isPdf = document.mime_type === "application/pdf" || document.original_filename.toLowerCase().endsWith(".pdf");
  const isImage = document.mime_type.startsWith("image/");

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Document Preview">
      <div className="modal-panel">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div>
            <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <FileText size={18} /> {document.title}
            </h3>
            <div className="row-wrap" style={{ marginTop: 6 }}>
              <HospitalBadge hospitalName={document.hospital_name} />
              <StatusBadge status={document.patient_confirmation_status} />
              <span className="badge badge-neutral">OCR: {document.ocr_status}</span>
              {document.classification && (
                <span className="badge badge-confirmed">
                  Category: {document.classification.confirmed_category || document.classification.proposed_category}
                </span>
              )}
            </div>
          </div>
          <button className="btn btn-outline btn-sm" onClick={onClose} aria-label="Close document preview">
            <X size={16} /> Close
          </button>
        </div>

        <div className="grid-2" style={{ marginBottom: 14 }}>
          <div className="card-subtle">
            <div className="field-label">Original Private File Preview</div>
            {loading && <p style={{ fontSize: "0.86rem" }}>Loading authenticated file stream...</p>}
            {error && (
              <div className="alert alert-danger">
                <AlertCircle size={16} /> {error}
              </div>
            )}
            {blobUrl && isPdf && (
              <iframe
                src={blobUrl}
                title={document.original_filename}
                style={{ width: "100%", height: 340, border: "1px solid #cbd5e1", borderRadius: 8 }}
              />
            )}
            {blobUrl && isImage && (
              <img
                src={blobUrl}
                alt={document.original_filename}
                style={{ maxWidth: "100%", maxHeight: 340, borderRadius: 8, border: "1px solid #cbd5e1" }}
              />
            )}
            {blobUrl && !isPdf && !isImage && (
              <p style={{ fontSize: "0.85rem" }}>
                Binary/text document stored securely on backend ({document.original_filename}).
              </p>
            )}
            {blobUrl && (
              <div style={{ marginTop: 8 }}>
                <a className="btn btn-outline btn-sm" href={blobUrl} download={document.original_filename}>
                  <ExternalLink size={13} /> Download Original ({document.original_filename})
                </a>
              </div>
            )}
          </div>

          <div className="card-subtle stack-sm">
            <div>
              <div className="field-label">Provenance & Extraction Metadata</div>
              <div style={{ fontSize: "0.82rem", color: "#334155" }}>
                <div><strong>Uploaded:</strong> {new Date(document.uploaded_at).toLocaleString()}</div>
                <div><strong>Uploaded By:</strong> {document.uploaded_by_name} ({document.source_origin})</div>
                <div><strong>Provider / Status:</strong> {document.ocr_provider} ({document.ocr_status})</div>
                {document.ocr_confidence !== null && document.ocr_confidence !== undefined && (
                  <div><strong>Extraction Confidence:</strong> {Math.round(document.ocr_confidence * 100)}%</div>
                )}
                <div className="mono" style={{ fontSize: "0.72rem", marginTop: 4 }}>
                  SHA-256: {document.sha256_hash.slice(0, 24)}...
                </div>
              </div>
            </div>

            <div>
              <div className="field-label">Stored Extracted / Confirmed Text</div>
              <pre
                style={{
                  margin: 0,
                  background: "#fff",
                  border: "1px solid #dbe3ef",
                  borderRadius: 8,
                  padding: 10,
                  fontSize: "0.8rem",
                  whiteSpace: "pre-wrap",
                  maxHeight: 230,
                  overflowY: "auto",
                }}
              >
                {document.extracted_text || "No extracted text stored (OCR unavailable / manual entry pending)."}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
