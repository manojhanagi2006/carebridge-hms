import React, { useEffect, useState } from "react";
import {
  Bot,
  CheckCircle2,
  ClipboardList,
  FileSearch,
  History,
  MessageSquareWarning,
  Plus,
  ShieldAlert,
  ToggleLeft,
  ToggleRight,
  Trash2,
} from "lucide-react";
import { Layout } from "../components/Layout";
import { apiRequest } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type {
  AIResponse,
  AuditEvent,
  ClinicalDocument,
  ConsentGrant,
  Encounter,
  Hospital,
  PatientProfile,
  Prescription,
  User,
} from "../types";
import { HospitalBadge, StatusBadge } from "../components/StatusBadge";
import { StaffPatientLookup } from "../components/StaffPatientLookup";
import { PatientTimeline } from "../components/PatientTimeline";
import { DocumentViewerModal } from "../components/DocumentViewerModal";
import { CitationList } from "../components/CitationList";

interface HospitalContext {
  hospital: Hospital;
  seniors: User[];
  any_senior_available: boolean;
}

interface AuthorizedPatientRecord {
  patient: PatientProfile;
  active_grant?: ConsentGrant | null;
  encounters: Encounter[];
  documents: ClinicalDocument[];
  prescriptions: Prescription[];
}

interface RxDraft {
  medication_name: string;
  dosage: string;
  frequency: string;
  route: string;
  duration_days: number;
  instructions: string;
  schedule_times_text: string;
}

export function SeniorDashboard() {
  const { user, refreshUser } = useAuth();
  const [ctx, setCtx] = useState<HospitalContext | null>(null);
  const [encounters, setEncounters] = useState<Encounter[]>([]);
  const [queueFilter, setQueueFilter] = useState<string>("waiting");
  const [searchTerm, setSearchTerm] = useState("");

  const [selectedEnc, setSelectedEnc] = useState<Encounter | null>(null);
  const [patientRecord, setPatientRecord] = useState<AuthorizedPatientRecord | null>(null);
  const [provenance, setProvenance] = useState<AuditEvent[]>([]);
  const [viewerDoc, setViewerDoc] = useState<ClinicalDocument | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Senior AI Workbench state
  const [aiTab, setAiTab] = useState<"summary" | "copilot" | "source" | "checklist">("summary");
  const [summaryRes, setSummaryRes] = useState<AIResponse | null>(null);
  const [copilotRes, setCopilotRes] = useState<AIResponse | null>(null);
  const [copilotDraft, setCopilotDraft] = useState("");
  const [copilotQuestion, setCopilotQuestion] = useState("");
  const [sourceRes, setSourceRes] = useState<AIResponse | null>(null);
  const [sourceQuery, setSourceQuery] = useState("");
  const [checklistRes, setChecklistRes] = useState<AIResponse | null>(null);

  // Senior Actions
  const [moreInfoFeedback, setMoreInfoFeedback] = useState("");
  const [diagImpression, setDiagImpression] = useState("");
  const [clinicalPlan, setClinicalPlan] = useState("");
  const [monitoringInst, setMonitoringInst] = useState("");
  const [followUpInst, setFollowUpInst] = useState("");
  const [attestReviewed, setAttestReviewed] = useState(false);
  const [rxDrafts, setRxDrafts] = useState<RxDraft[]>([]);

  const loadQueue = async () => {
    try {
      const [hCtx, allEncs] = await Promise.all([
        apiRequest<HospitalContext>("/api/encounters/hospital-context"),
        apiRequest<Encounter[]>(`/api/encounters?search=${encodeURIComponent(searchTerm)}`),
      ]);
      setCtx(hCtx);
      setEncounters(allEncs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load senior queue");
    }
  };

  useEffect(() => {
    void loadQueue();
  }, [searchTerm]);

  const filteredEncounters = encounters.filter((e) => {
    if (queueFilter === "waiting") {
      return e.status === "pending_senior_review" || e.status === "escalated_on_call";
    }
    if (queueFilter === "more_info") {
      return e.status === "more_info_requested";
    }
    return true;
  });
  const waitingReviewCount = encounters.filter((enc) =>
    enc.status === "pending_senior_review" || enc.status === "escalated_on_call"
  ).length;
  const moreInfoCount = encounters.filter((enc) => enc.status === "more_info_requested").length;
  const completedCount = encounters.filter((enc) => enc.status === "completed").length;

  const openCase = async (enc: Encounter) => {
    setError(null);
    setNotice(null);
    setSummaryRes(null);
    setCopilotRes(null);
    setCopilotDraft("");
    setSourceRes(null);
    setChecklistRes(null);
    setAttestReviewed(false);
    try {
      const [fresh, rec, prov] = await Promise.all([
        apiRequest<Encounter>(`/api/encounters/${enc.id}`),
        apiRequest<AuthorizedPatientRecord>(`/api/patients/${enc.patient_health_id}/record`),
        apiRequest<{ audit_events: AuditEvent[] }>(`/api/encounters/${enc.id}/provenance`),
      ]);
      setSelectedEnc(fresh);
      setPatientRecord(rec);
      setProvenance(prov.audit_events);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load case details");
    }
  };

  const handleToggleAvailability = async () => {
    if (!user) return;
    try {
      await apiRequest("/api/encounters/me/availability", {
        method: "PATCH",
        body: JSON.stringify({ is_available: !user.is_available, is_on_call: true }),
      });
      await refreshUser();
      await loadQueue();
      setNotice(`Shift availability set to ${!user.is_available ? "Available on Shift" : "Unavailable (On-Call Escalation Active)"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to toggle availability");
    }
  };

  const runSeniorAi = async (mode: "senior_summary" | "senior_copilot" | "source_verify" | "doc_availability") => {
    if (!selectedEnc) return;
    setError(null);
    try {
      const res = await apiRequest<AIResponse>("/api/ai/execute", {
        method: "POST",
        body: JSON.stringify({
          task_mode: mode,
          patient_health_id: selectedEnc.patient_health_id,
          encounter_id: selectedEnc.id,
          question: mode === "senior_copilot" ? copilotQuestion : mode === "source_verify" ? sourceQuery : undefined,
        }),
      });
      if (mode === "senior_summary") setSummaryRes(res);
      if (mode === "senior_copilot") {
        setCopilotRes(res);
        setCopilotDraft(res.answer_or_draft);
      }
      if (mode === "source_verify") setSourceRes(res);
      if (mode === "doc_availability") setChecklistRes(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI execution failed");
    }
  };

  const handleSaveCopilotNote = async () => {
    if (!selectedEnc || !copilotDraft.trim()) return;
    try {
      await apiRequest(`/api/encounters/${selectedEnc.id}/notes`, {
        method: "POST",
        body: JSON.stringify({
          note_type: "senior_review_note",
          title: "Senior Clinician Edited Review Note",
          content: copilotDraft.trim(),
          is_ai_generated: Boolean(copilotRes),
          ai_provider_mode: copilotRes?.provider_mode || null,
          status: "confirmed",
          source_references: copilotRes?.citations || [],
        }),
      });
      setNotice("Senior review note saved (confirmed).");
      await openCase(selectedEnc);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save note");
    }
  };

  const handleRequestMoreInfo = async () => {
    if (!selectedEnc || moreInfoFeedback.trim().length < 5) return;
    setError(null);
    try {
      const updated = await apiRequest<Encounter>(`/api/encounters/${selectedEnc.id}/request-more-info`, {
        method: "POST",
        body: JSON.stringify({ feedback: moreInfoFeedback.trim() }),
      });
      setMoreInfoFeedback("");
      setNotice("Requested additional information from junior doctor.");
      await loadQueue();
      await openCase(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to request more information");
    }
  };

  const addPrescriptionRow = () => {
    setRxDrafts((prev) => [
      ...prev,
      {
        medication_name: "",
        dosage: "",
        frequency: "Twice daily",
        route: "Oral",
        duration_days: 7,
        instructions: "",
        schedule_times_text: "08:00 AM, 08:00 PM",
      },
    ]);
  };

  const handleSignTreatmentPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnc) return;
    setError(null);
    try {
      const formattedRx = rxDrafts
        .filter((r) => r.medication_name.trim() && r.dosage.trim())
        .map((r) => ({
          medication_name: r.medication_name.trim(),
          dosage: r.dosage.trim(),
          frequency: r.frequency.trim(),
          route: r.route.trim(),
          duration_days: Number(r.duration_days) || 7,
          instructions: r.instructions.trim(),
          schedule_times: r.schedule_times_text.split(",").map((s) => s.trim()).filter(Boolean),
        }));

      const signed = await apiRequest<Encounter>(`/api/encounters/${selectedEnc.id}/sign-plan`, {
        method: "POST",
        body: JSON.stringify({
          diagnosis_impression: diagImpression,
          clinical_plan: clinicalPlan,
          monitoring_instructions: monitoringInst,
          follow_up_instructions: followUpInst,
          prescriptions: formattedRx,
          attest_clinician_reviewed: attestReviewed,
        }),
      });
      setNotice("Treatment plan signed and clinician prescriptions issued to patient timeline.");
      setDiagImpression("");
      setClinicalPlan("");
      setMonitoringInst("");
      setFollowUpInst("");
      setRxDrafts([]);
      await loadQueue();
      await openCase(signed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sign treatment plan");
    }
  };

  return (
    <Layout
      title="Senior Doctor Portal"
      subtitle={ctx ? `${ctx.hospital.name} • Clinical Sign-Off & Source Verification` : "Senior Review"}
    >
      <div className="sd-page stack-md">
        <section className="sd-intro">
          <div>
            <div className="sd-eyebrow">Clinical team · Care review workspace</div>
            <h1>Senior review desk</h1>
            <p>Verify source records, guide the care team and sign off when your review is complete.</p>
          </div>
          <div className="sd-intro-hospital">
            <span className={`sd-coverage-dot ${user?.is_available ? "available" : "on-call"}`} />
            <span><strong>{ctx?.hospital.name || "Hospital review queue"}</strong><small>{user?.is_available ? "Available for immediate review" : "On-call escalation active"}</small></span>
          </div>
        </section>

        <div className="sd-shift-card card row-between">
          <div>
            <strong>Senior Shift Availability:</strong>{" "}
            <span className={`badge ${user?.is_available ? "badge-signed" : "badge-danger"}`}>
              {user?.is_available ? "Available for Immediate Review" : "Unavailable (Junior Escalates On-Call)"}
            </span>
          </div>
          <button className="btn btn-outline btn-sm" onClick={handleToggleAvailability}>
            {user?.is_available ? <ToggleRight size={18} color="#15803d" /> : <ToggleLeft size={18} color="#b91c1c" />}
            Toggle My Availability
          </button>
        </div>

        <section className="sd-stats" aria-label="Senior review summary">
          <div className="sd-stat-card"><span className="sd-stat-icon amber"><ClipboardList size={18} /></span><div><small>Waiting review</small><strong>{waitingReviewCount}</strong><em>Cases in your queue</em></div></div>
          <div className="sd-stat-card"><span className="sd-stat-icon blue"><MessageSquareWarning size={18} /></span><div><small>More information</small><strong>{moreInfoCount}</strong><em>Returned for updates</em></div></div>
          <div className="sd-stat-card"><span className={`sd-stat-icon ${user?.is_available ? "green" : "slate"}`}><CheckCircle2 size={18} /></span><div><small>Shift status</small><strong className="sd-stat-word">{user?.is_available ? "Available" : "On call"}</strong><em>Set by your availability</em></div></div>
          <div className="sd-stat-card"><span className="sd-stat-icon teal"><History size={18} /></span><div><small>Completed cases</small><strong>{completedCount}</strong><em>In current queue</em></div></div>
        </section>

        {error && <div className="alert alert-danger">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        <StaffPatientLookup
          onPatientAuthorized={(hid) => {
            void apiRequest<AuthorizedPatientRecord>(`/api/patients/${hid}/record`)
              .then(setPatientRecord)
              .catch((err) => setError(err instanceof Error ? err.message : "Failed to load patient"));
          }}
        />

        <div className="split-layout sd-workspace">
          <div className="card stack-sm sd-queue-panel">
            <h3 style={{ margin: 0 }}>Review Queues</h3>
            <div className="row-wrap">
              <button
                className={`btn btn-sm ${queueFilter === "waiting" ? "btn-primary" : "btn-outline"}`}
                onClick={() => setQueueFilter("waiting")}
              >
                Waiting Review
              </button>
              <button
                className={`btn btn-sm ${queueFilter === "more_info" ? "btn-primary" : "btn-outline"}`}
                onClick={() => setQueueFilter("more_info")}
              >
                More Info Requested
              </button>
              <button
                className={`btn btn-sm ${queueFilter === "all" ? "btn-primary" : "btn-outline"}`}
                onClick={() => setQueueFilter("all")}
              >
                All Cases
              </button>
            </div>
            <input
              className="input"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search patient or Health ID..."
            />

            <div className="stack-xs">
              {filteredEncounters.length === 0 ? (
                <p style={{ fontSize: "0.84rem", color: "#475569" }}>No cases in this queue.</p>
              ) : (
                filteredEncounters.map((enc) => (
                  <button
                    key={enc.id}
                    type="button"
                    className="card-subtle"
                    onClick={() => void openCase(enc)}
                    style={{
                      textAlign: "left",
                      cursor: "pointer",
                      borderColor: selectedEnc?.id === enc.id ? "#0f4c81" : "#dbe3ef",
                      background: selectedEnc?.id === enc.id ? "#eff6ff" : "#f8fafc",
                    }}
                  >
                    <div className="row-between">
                      <strong>{enc.patient_name}</strong>
                      <StatusBadge status={enc.status} />
                    </div>
                    <div className="mono" style={{ fontSize: "0.75rem", color: "#475569" }}>
                      {enc.patient_health_id} • {enc.triage_level}
                    </div>
                    <div style={{ fontSize: "0.82rem", marginTop: 4 }}>{enc.chief_complaint}</div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="stack-md">
            {!selectedEnc ? (
              <div className="card">
                <p style={{ margin: 0, color: "#475569" }}>
                  Select a case from the review queue to inspect source records, run Senior AI verification tools, request additional information, or sign a treatment plan.
                </p>
              </div>
            ) : (
              <>
                <div className="card stack-sm sd-case-panel">
                  <div className="row-between">
                    <div>
                      <h2 style={{ margin: 0, fontSize: "1.18rem" }}>
                        {selectedEnc.patient_name} (<code className="mono">{selectedEnc.patient_health_id}</code>)
                      </h2>
                      <div className="row-wrap" style={{ marginTop: 6 }}>
                        <HospitalBadge hospitalName={selectedEnc.hospital_name} hospitalCode={selectedEnc.hospital_code} />
                        <StatusBadge status={selectedEnc.status} />
                        <span className="badge badge-neutral">Junior: {selectedEnc.created_by_junior_name}</span>
                      </div>
                    </div>
                  </div>

                  {patientRecord?.active_grant?.grant_type === "emergency_override" && (
                    <div className="alert alert-danger">
                      <ShieldAlert size={18} />
                      <div>
                        <strong>Emergency Override Access Active:</strong> {patientRecord.active_grant.reason} (Authorized by {patientRecord.active_grant.authorized_by_role}). Review access propriety in audit log.
                      </div>
                    </div>
                  )}

                  <div className="card-subtle">
                    <div><strong>Chief Complaint:</strong> {selectedEnc.chief_complaint}</div>
                    <div style={{ fontSize: "0.84rem", marginTop: 4 }}>
                      <strong>Vitals:</strong>{" "}
                      {Object.entries(selectedEnc.triage_vitals || {}).map(([k, v]) => `${k}: ${v}`).join(" • ") || "None"}
                    </div>
                    <div style={{ fontSize: "0.84rem", marginTop: 4 }}>
                      <strong>Junior Assessment:</strong> {selectedEnc.initial_assessment}
                    </div>
                    {patientRecord && (
                      <div style={{ fontSize: "0.84rem", marginTop: 4, color: "#991b1b" }}>
                        <strong>Documented Allergies:</strong> {patientRecord.patient.allergies.join(", ") || "None recorded"}
                      </div>
                    )}
                  </div>
                </div>

                <div className="card stack-sm">
                  <div className="row-between">
                    <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                      <Bot size={18} /> Senior AI Review & Source Verification Workbench
                    </h3>
                    <span className="badge badge-ai">Draft / Support Only</span>
                  </div>

                  <div className="sd-tabs" role="tablist" aria-label="Senior AI review tools">
                    <button className={`sd-tab ${aiTab === "summary" ? "active" : ""}`} aria-selected={aiTab === "summary"} role="tab" onClick={() => setAiTab("summary")}>
                      AI History Summarizer
                    </button>
                    <button className={`sd-tab ${aiTab === "copilot" ? "active" : ""}`} aria-selected={aiTab === "copilot"} role="tab" onClick={() => setAiTab("copilot")}>
                      AI Doctor Copilot
                    </button>
                    <button className={`sd-tab ${aiTab === "source" ? "active" : ""}`} aria-selected={aiTab === "source"} role="tab" onClick={() => setAiTab("source")}>
                      Source Verification View
                    </button>
                    <button className={`sd-tab ${aiTab === "checklist" ? "active" : ""}`} aria-selected={aiTab === "checklist"} role="tab" onClick={() => setAiTab("checklist")}>
                      Document Availability Checker
                    </button>
                  </div>

                  {aiTab === "summary" && (
                    <div className="stack-sm">
                      <button className="btn btn-primary btn-sm" style={{ width: "fit-content" }} onClick={() => void runSeniorAi("senior_summary")}>
                        Generate Chronological History Summary
                      </button>
                      {summaryRes && (
                        <div className="card-subtle stack-sm">
                          <div className="row-between">
                            <StatusBadge status="ai_draft" />
                            <span className="badge badge-ai">
                              {summaryRes.is_demo_mode ? "Deterministic Demo AI" : `Model: ${summaryRes.model_name}`}
                            </span>
                          </div>
                          <div style={{ whiteSpace: "pre-wrap", fontSize: "0.86rem" }}>{summaryRes.answer_or_draft}</div>
                          <CitationList
                            citations={summaryRes.citations}
                            onOpenDocumentId={(docId) => {
                              const found = patientRecord?.documents.find((d) => d.id === docId);
                              if (found) setViewerDoc(found);
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {aiTab === "copilot" && (
                    <div className="stack-sm">
                      <div className="row-wrap">
                        <input
                          className="input"
                          style={{ flex: 1 }}
                          value={copilotQuestion}
                          onChange={(e) => setCopilotQuestion(e.target.value)}
                          placeholder="Optional copilot focus (e.g., Check medication allergies vs prior treatment plans)..."
                        />
                        <button className="btn btn-primary btn-sm" onClick={() => void runSeniorAi("senior_copilot")}>
                          Run AI Doctor Copilot
                        </button>
                      </div>
                      {copilotRes && (
                        <div className="card-subtle stack-sm">
                          <div className="row-between">
                            <strong>Editable Copilot Draft (Edit or Reject — Never Auto-Signs)</strong>
                            <div className="row-wrap">
                              <StatusBadge status="ai_draft" />
                              <span className="badge badge-ai">
                                {copilotRes.is_demo_mode ? "Deterministic Demo AI" : `Model: ${copilotRes.model_name}`}
                              </span>
                            </div>
                          </div>
                          <textarea
                            className="textarea"
                            rows={7}
                            value={copilotDraft}
                            onChange={(e) => setCopilotDraft(e.target.value)}
                          />
                          <div className="row-wrap">
                            <button className="btn btn-teal btn-sm" onClick={handleSaveCopilotNote}>
                              Confirm & Save Review Note
                            </button>
                            <button
                              className="btn btn-outline btn-sm"
                              onClick={() => {
                                setCopilotRes(null);
                                setCopilotDraft("");
                              }}
                            >
                              Reject AI Draft
                            </button>
                          </div>
                          <CitationList citations={copilotRes.citations} />
                        </div>
                      )}
                    </div>
                  )}

                  {aiTab === "source" && (
                    <div className="stack-sm">
                      <div className="alert alert-warning">
                        <FileSearch size={18} />
                        <span>
                          <strong>Clinical Verification Warning:</strong> Source verification inspects raw stored text side-by-side. Presence of a source record does NOT guarantee clinical accuracy.
                        </span>
                      </div>
                      <div className="row-wrap">
                        <input
                          className="input"
                          style={{ flex: 1 }}
                          value={sourceQuery}
                          onChange={(e) => setSourceQuery(e.target.value)}
                          placeholder="Filter underlying records by keyword (e.g., LDL, allergy, wheezing)..."
                        />
                        <button className="btn btn-primary btn-sm" onClick={() => void runSeniorAi("source_verify")}>
                          Inspect Source Records
                        </button>
                      </div>
                      {sourceRes && (
                        <div className="stack-xs">
                          {sourceRes.structured_items.map((item, idx) => (
                            <div key={idx} className="card-subtle">
                              <div className="row-between">
                                <strong>{String(item.title)}</strong>
                                <div className="row-wrap">
                                  <HospitalBadge hospitalName={String(item.hospital_name || "")} />
                                  <StatusBadge status={String(item.record_status)} />
                                </div>
                              </div>
                              <div style={{ fontSize: "0.76rem", color: "#475569" }}>
                                {String(item.date)} • {String(item.section)}
                              </div>
                              <pre style={{ margin: "6px 0 0", whiteSpace: "pre-wrap", fontSize: "0.8rem", background: "#fff", padding: 8, borderRadius: 6, border: "1px solid #dbe3ef" }}>
                                {String(item.raw_excerpt)}
                              </pre>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {aiTab === "checklist" && (
                    <div className="stack-sm">
                      <button className="btn btn-primary btn-sm" style={{ width: "fit-content" }} onClick={() => void runSeniorAi("doc_availability")}>
                        <ClipboardList size={14} /> Check Documents Against Hospital Checklist
                      </button>
                      {checklistRes && (
                        <div className="stack-xs">
                          {checklistRes.structured_items.map((item, idx) => {
                            const found = item.availability === "found_in_record";
                            return (
                              <div key={idx} className="card-subtle row-between">
                                <div>
                                  <strong>{String(item.checklist_item)}</strong>
                                  <div style={{ fontSize: "0.78rem", color: "#475569" }}>{String(item.label)}</div>
                                </div>
                                <span className={`badge ${found ? "badge-signed" : "badge-review"}`}>
                                  {found ? "Found in record" : "Not found in this record"}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {patientRecord && (
                  <div className="card stack-sm">
                    <h3 style={{ margin: 0 }}>Permitted Patient History & Original Documents</h3>
                    <PatientTimeline
                      encounters={patientRecord.encounters}
                      documents={patientRecord.documents}
                      onOpenDocument={setViewerDoc}
                    />
                  </div>
                )}

                {selectedEnc.status !== "approved" && selectedEnc.status !== "completed" && (
                  <div className="grid-2">
                    <div className="card stack-sm">
                      <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                        <MessageSquareWarning size={18} color="#b45309" /> Request More Information
                      </h3>
                      <textarea
                        className="textarea"
                        rows={4}
                        value={moreInfoFeedback}
                        onChange={(e) => setMoreInfoFeedback(e.target.value)}
                        placeholder="Specify missing vitals, repeat labs, or clarifications needed from junior doctor..."
                      />
                      <button
                        className="btn btn-outline"
                        disabled={moreInfoFeedback.trim().length < 5}
                        onClick={handleRequestMoreInfo}
                      >
                        Send Back to Junior Doctor
                      </button>
                    </div>

                    <form onSubmit={handleSignTreatmentPlan} className="card stack-sm" style={{ borderColor: "#86efac" }}>
                      <h3 style={{ margin: 0, color: "#14532d", display: "flex", alignItems: "center", gap: 8 }}>
                        <CheckCircle2 size={18} /> Sign & Approve Treatment Plan (Senior Only)
                      </h3>
                      <div>
                        <label className="field-label">Clinical Impression / Working Diagnosis</label>
                        <input
                          className="input"
                          required
                          value={diagImpression}
                          onChange={(e) => setDiagImpression(e.target.value)}
                          placeholder="e.g., Acute mild-moderate asthma exacerbation"
                        />
                      </div>
                      <div>
                        <label className="field-label">Approved Clinical Plan</label>
                        <textarea
                          className="textarea"
                          rows={3}
                          required
                          value={clinicalPlan}
                          onChange={(e) => setClinicalPlan(e.target.value)}
                          placeholder="Detail approved treatment steps, precautions, and discharge criteria..."
                        />
                      </div>
                      <div className="grid-2">
                        <div>
                          <label className="field-label">Monitoring Instructions</label>
                          <input className="input" value={monitoringInst} onChange={(e) => setMonitoringInst(e.target.value)} />
                        </div>
                        <div>
                          <label className="field-label">Follow-up Instructions</label>
                          <input className="input" value={followUpInst} onChange={(e) => setFollowUpInst(e.target.value)} />
                        </div>
                      </div>

                      <div className="stack-xs">
                        <div className="row-between">
                          <span className="field-label" style={{ margin: 0 }}>Clinician-Entered Prescriptions (Generates Patient Reminders)</span>
                          <button type="button" className="btn btn-outline btn-sm" onClick={addPrescriptionRow}>
                            <Plus size={13} /> Add Prescription
                          </button>
                        </div>
                        {rxDrafts.map((rx, idx) => (
                          <div key={idx} className="card-subtle stack-xs">
                            <div className="grid-3">
                              <input
                                className="input"
                                placeholder="Medication"
                                value={rx.medication_name}
                                onChange={(e) => setRxDrafts((p) => p.map((x, i) => (i === idx ? { ...x, medication_name: e.target.value } : x)))}
                              />
                              <input
                                className="input"
                                placeholder="Dosage (e.g. 5 mg)"
                                value={rx.dosage}
                                onChange={(e) => setRxDrafts((p) => p.map((x, i) => (i === idx ? { ...x, dosage: e.target.value } : x)))}
                              />
                              <input
                                className="input"
                                placeholder="Frequency"
                                value={rx.frequency}
                                onChange={(e) => setRxDrafts((p) => p.map((x, i) => (i === idx ? { ...x, frequency: e.target.value } : x)))}
                              />
                            </div>
                            <div className="row-wrap">
                              <input
                                className="input"
                                style={{ flex: 1 }}
                                placeholder="Reminder times (e.g. 08:00 AM, 08:00 PM)"
                                value={rx.schedule_times_text}
                                onChange={(e) => setRxDrafts((p) => p.map((x, i) => (i === idx ? { ...x, schedule_times_text: e.target.value } : x)))}
                              />
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => setRxDrafts((p) => p.filter((_, i) => i !== idx))}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <label style={{ fontSize: "0.82rem", display: "flex", gap: 6, alignItems: "center" }}>
                        <input
                          type="checkbox"
                          checked={attestReviewed}
                          onChange={(e) => setAttestReviewed(e.target.checked)}
                        />
                        I attest I have reviewed the source records and authorize this signed treatment plan.
                      </label>

                      <button className="btn btn-teal" type="submit" disabled={!attestReviewed}>
                        <CheckCircle2 size={15} /> Sign & Approve Treatment Plan
                      </button>
                    </form>
                  </div>
                )}

                <div className="card stack-sm">
                  <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                    <History size={17} /> Case Provenance & Review History
                  </h3>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Timestamp</th>
                          <th>Actor</th>
                          <th>Action</th>
                          <th>Details / Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {provenance.map((ev) => (
                          <tr key={ev.id}>
                            <td style={{ whiteSpace: "nowrap" }}>{new Date(ev.created_at).toLocaleString()}</td>
                            <td>{ev.actor_name} ({ev.actor_role})</td>
                            <td><span className="mono">{ev.action_type}</span></td>
                            <td>{ev.reason || JSON.stringify(ev.details)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <DocumentViewerModal document={viewerDoc} onClose={() => setViewerDoc(null)} />
    </Layout>
  );
}
