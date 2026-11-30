import { Calendar, FileText, Stethoscope } from "lucide-react";
import type { ClinicalDocument, Encounter } from "../types";
import { HospitalBadge, StatusBadge } from "./StatusBadge";

interface TimelineEntry {
  kind: "encounter" | "document";
  dateIso: string;
  encounter?: Encounter;
  document?: ClinicalDocument;
}

export function PatientTimeline({
  encounters,
  documents,
  onOpenDocument,
}: {
  encounters: Encounter[];
  documents: ClinicalDocument[];
  onOpenDocument?: (doc: ClinicalDocument) => void;
}) {
  const entries: TimelineEntry[] = [
    ...encounters.map((enc) => ({ kind: "encounter" as const, dateIso: enc.arrival_at, encounter: enc })),
    ...documents.map((doc) => ({ kind: "document" as const, dateIso: doc.uploaded_at, document: doc })),
  ].sort((a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime());

  if (!entries.length) {
    return <p style={{ color: "#475569", fontSize: "0.9rem" }}>No longitudinal records recorded yet.</p>;
  }

  return (
    <div className="stack-xs">
      {entries.map((entry) => {
        if (entry.kind === "encounter" && entry.encounter) {
          const enc = entry.encounter;
          return (
            <div key={`enc-${enc.id}`} className="timeline-item">
              <div className="card-subtle">
                <div className="row-between">
                  <div className="row-wrap">
                    <Stethoscope size={15} color="#0f4c81" />
                    <strong>{enc.encounter_type.toUpperCase()} Encounter: {enc.chief_complaint}</strong>
                  </div>
                  <div className="row-wrap">
                    <HospitalBadge hospitalName={enc.hospital_name} hospitalCode={enc.hospital_code} />
                    <StatusBadge status={enc.status} />
                  </div>
                </div>
                <div style={{ fontSize: "0.78rem", color: "#475569", marginTop: 4 }}>
                  <Calendar size={12} style={{ verticalAlign: "text-bottom", marginRight: 4 }} />
                  {new Date(enc.arrival_at).toLocaleString()} • Junior Clinician: {enc.created_by_junior_name}
                  {enc.assigned_senior_name ? ` • Senior Reviewer: ${enc.assigned_senior_name}` : ""}
                </div>
                {enc.initial_assessment && (
                  <p style={{ margin: "8px 0 0", fontSize: "0.86rem" }}>
                    <strong>Initial Assessment:</strong> {enc.initial_assessment}
                  </p>
                )}
                {enc.treatment_plan && (
                  <div style={{ marginTop: 10, padding: 10, background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 8 }}>
                    <div className="row-between">
                      <strong style={{ fontSize: "0.84rem", color: "#14532d" }}>
                        Signed Treatment Plan — {enc.treatment_plan.senior_signature_name}
                      </strong>
                      <StatusBadge status={enc.treatment_plan.status} />
                    </div>
                    <div style={{ fontSize: "0.84rem", marginTop: 4 }}>
                      <div><strong>Impression:</strong> {enc.treatment_plan.diagnosis_impression}</div>
                      <div style={{ whiteSpace: "pre-line", marginTop: 4 }}>{enc.treatment_plan.clinical_plan}</div>
                      {enc.treatment_plan.follow_up_instructions && (
                        <div style={{ marginTop: 4 }}><strong>Follow-up:</strong> {enc.treatment_plan.follow_up_instructions}</div>
                      )}
                    </div>
                  </div>
                )}
                {enc.prescriptions.length > 0 && (
                  <div style={{ marginTop: 8, fontSize: "0.82rem" }}>
                    <strong>Clinician-Signed Prescriptions:</strong>{" "}
                    {enc.prescriptions.map((rx) => `${rx.medication_name} ${rx.dosage} (${rx.frequency})`).join(" • ")}
                  </div>
                )}
              </div>
            </div>
          );
        }

        if (entry.kind === "document" && entry.document) {
          const doc = entry.document;
          const cat = doc.classification?.confirmed_category || doc.classification?.proposed_category || "other";
          return (
            <div key={`doc-${doc.id}`} className="timeline-item">
              <div className="card-subtle">
                <div className="row-between">
                  <div className="row-wrap">
                    <FileText size={15} color="#0d9488" />
                    <strong>Document: {doc.title}</strong>
                    <span className="badge badge-neutral">{cat}</span>
                  </div>
                  <div className="row-wrap">
                    <HospitalBadge hospitalName={doc.hospital_name} />
                    <StatusBadge status={doc.patient_confirmation_status} />
                    {onOpenDocument && (
                      <button className="btn btn-outline btn-sm" onClick={() => onOpenDocument(doc)}>
                        Inspect File
                      </button>
                    )}
                  </div>
                </div>
                <div style={{ fontSize: "0.78rem", color: "#475569", marginTop: 4 }}>
                  {new Date(doc.uploaded_at).toLocaleString()} • Source: {doc.uploaded_by_name} ({doc.source_origin}) • Extraction: {doc.ocr_status}
                </div>
              </div>
            </div>
          );
        }
        return null;
      })}
    </div>
  );
}
