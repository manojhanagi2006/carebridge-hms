import { useState } from "react";
import { BookOpen, ChevronDown, ChevronUp, FileText } from "lucide-react";
import type { AICitation } from "../types";
import { HospitalBadge, StatusBadge } from "./StatusBadge";

export function CitationList({
  citations,
  onOpenDocumentId,
}: {
  citations: AICitation[];
  onOpenDocumentId?: (docId: string) => void;
}) {
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);

  if (!citations.length) {
    return (
      <div className="card-subtle" style={{ fontSize: "0.82rem", color: "#475569" }}>
        No supporting record citations attached for this response.
      </div>
    );
  }

  return (
    <div className="stack-xs">
      <div className="field-label" style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
        <BookOpen size={13} /> Grounded Source Links ({citations.length})
      </div>
      {citations.map((cit, idx) => {
        const isOpen = expandedIdx === idx;
        return (
          <div key={`${cit.source_id}-${idx}`} className="card-subtle" style={{ padding: "8px 12px" }}>
            <div className="row-between">
              <div className="row-wrap" style={{ fontSize: "0.82rem" }}>
                <strong>{cit.title}</strong>
                <span className="mono" style={{ fontSize: "0.75rem", color: "#475569" }}>{cit.date}</span>
                {cit.hospital_name && <HospitalBadge hospitalName={cit.hospital_name} />}
                <StatusBadge status={cit.record_status} />
              </div>
              <div className="row-wrap">
                {cit.source_type === "document" && onOpenDocumentId && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => onOpenDocumentId(cit.source_id)}
                  >
                    <FileText size={12} /> Open File
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setExpandedIdx(isOpen ? null : idx)}
                >
                  {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  {isOpen ? "Hide Excerpt" : "Inspect Source"}
                </button>
              </div>
            </div>
            {isOpen && (
              <div style={{ marginTop: 8, fontSize: "0.8rem", color: "#334155", borderTop: "1px solid #dbe3ef", paddingTop: 8 }}>
                <div><strong>Section:</strong> {cit.section} | <strong>Author:</strong> {cit.author || "N/A"}</div>
                <div style={{ marginTop: 4, background: "#fff", padding: 8, borderRadius: 6, border: "1px solid #e2e8f0" }}>
                  {cit.excerpt}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
