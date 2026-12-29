import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  PhoneForwarded,
  PlusCircle,
  Search,
  Send,
  Upload,
} from "lucide-react";
import { Layout } from "../components/Layout";
import { apiRequest } from "../api/client";
import type {
  AIResponse,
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
  on_call_seniors: User[];
}

interface AuthorizedPatientRecord {
  patient: PatientProfile;
  active_grant?: ConsentGrant | null;
  encounters: Encounter[];
  documents: ClinicalDocument[];
  prescriptions: Prescription[];
}

const PROTOCOL_STEPS = [
  "Recorded baseline vitals within 5 minutes",
  "Verified documented patient allergies",
  "Applied initial airway / comfort / fall precautions",
  "Obtained ECG or diagnostic sample per ED protocol",
];

const CATEGORIES = [
  "lab_report",
  "prescription",
  "discharge_summary",
  "imaging_report",
  "referral",
  "other",
] as const;

export function JuniorDashboard() {
  const [ctx, setCtx] = useState<HospitalContext | null>(null);
  const [encounters, setEncounters] = useState<Encounter[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [searchTerm, setSearchTerm] = useState("");

  const [selectedPatient, setSelectedPatient] = useState<AuthorizedPatientRecord | null>(null);
  const [selectedEnc, setSelectedEnc] = useState<Encounter | null>(null);
  const [viewerDoc, setViewerDoc] = useState<ClinicalDocument | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create new encounter form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newComplaint, setNewComplaint] = useState("");
  const [newTriage, setNewTriage] = useState<"Critical" | "Urgent" | "Standard">("Urgent");
  const [vitals, setVitals] = useState({ BP: "", HR: "", SpO2: "", Temp: "", RR: "" });
  const [newAssessment, setNewAssessment] = useState("");
  const [checkedProtocols, setCheckedProtocols] = useState<string[]>([]);

  // Active encounter edit fields
  const [editComplaint, setEditComplaint] = useState("");
  const [editAssessment, setEditAssessment] = useState("");
  const [editVitals, setEditVitals] = useState<Record<string, string>>({});
  const [editProtocols, setEditProtocols] = useState<string[]>([]);
  const [executionNotes, setExecutionNotes] = useState("");

  const pendingReviewCount = encounters.filter((enc) =>
    ["pending_senior_review", "more_info_requested", "escalated_on_call"].includes(enc.status)
  ).length;
  const completedCount = encounters.filter((enc) => enc.status === "completed").length;

  // AI Draft & Missing info state
  const [aiNoteResult, setAiNoteResult] = useState<AIResponse | null>(null);
  const [draftNoteText, setDraftNoteText] = useState("");
  const [missingInfoResult, setMissingInfoResult] = useState<AIResponse | null>(null);

  // Escalation prompt when senior unavailable
  const [escalationNeeded, setEscalationNeeded] = useState<{
    on_call_policy: string;
    on_call_senior_name: string;
    emergency_phone: string;
  } | null>(null);
  const [escalationReason, setEscalationReason] = useState("On-duty senior unavailable; escalating under ED emergency protocol.");

  // Encounter report upload
  const [docTitle, setDocTitle] = useState("");
  const [docFile, setDocFile] = useState<File | null>(null);

  const loadContextAndQueue = async () => {
    try {
      const [hCtx, list] = await Promise.all([
        apiRequest<HospitalContext>("/api/encounters/hospital-context"),
        apiRequest<Encounter[]>(
          `/api/encounters?status=${encodeURIComponent(statusFilter)}&search=${encodeURIComponent(searchTerm)}`
        ),
      ]);
      setCtx(hCtx);
      setEncounters(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load junior dashboard");
    }
  };

  useEffect(() => {
    void loadContextAndQueue();
  }, [statusFilter, searchTerm]);

  const loadAuthorizedPatient = async (healthId: string) => {
    setError(null);
    try {
      const rec = await apiRequest<AuthorizedPatientRecord>(`/api/patients/${healthId}/record`);
      setSelectedPatient(rec);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load patient history");
    }
  };

  const openEncounter = async (enc: Encounter) => {
    setError(null);
    setNotice(null);
    setEscalationNeeded(null);
    setAiNoteResult(null);
    setMissingInfoResult(null);
    try {
      const fresh = await apiRequest<Encounter>(`/api/encounters/${enc.id}`);
      setSelectedEnc(fresh);
      setEditComplaint(fresh.chief_complaint);
      setEditAssessment(fresh.initial_assessment);
      setEditVitals(fresh.triage_vitals || {});
      setEditProtocols(fresh.protocol_actions || []);
      setExecutionNotes(fresh.junior_execution_notes || "");
      await loadAuthorizedPatient(fresh.patient_health_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to open encounter");
    }
  };

  const handleCreateEncounter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatient) return;
    setError(null);
    try {
      const created = await apiRequest<Encounter>("/api/encounters", {
        method: "POST",
        body: JSON.stringify({
          health_id: selectedPatient.patient.health_id,
          encounter_type: "emergency",
          triage_level: newTriage,
          chief_complaint: newComplaint,
          triage_vitals: vitals,
          initial_assessment: newAssessment,
          protocol_actions: checkedProtocols,
        }),
      });
      setShowNewForm(false);
      setNewComplaint("");
      setNewAssessment("");
      setVitals({ BP: "", HR: "", SpO2: "", Temp: "", RR: "" });
      setCheckedProtocols([]);
      setNotice(`Emergency encounter created at ${created.hospital_name} without altering external records.`);
      await loadContextAndQueue();
      await openEncounter(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create encounter");
    }
  };

  const handleSaveEncounterAssessment = async () => {
    if (!selectedEnc) return;
    setError(null);
    try {
      const updated = await apiRequest<Encounter>(`/api/encounters/${selectedEnc.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          chief_complaint: editComplaint,
          initial_assessment: editAssessment,
          triage_vitals: editVitals,
          protocol_actions: editProtocols,
        }),
      });
      setSelectedEnc(updated);
      setNotice("Encounter assessment and vitals updated.");
      await loadContextAndQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update encounter");
    }
  };

  const handleGenerateAiNote = async () => {
    if (!selectedEnc) return;
    setError(null);
    try {
      const res = await apiRequest<AIResponse>("/api/ai/execute", {
        method: "POST",
        body: JSON.stringify({
          task_mode: "junior_note_draft",
          patient_health_id: selectedEnc.patient_health_id,
          encounter_id: selectedEnc.id,
          draft_context: {
            chief_complaint: editComplaint,
            triage_vitals: editVitals,
            initial_assessment: editAssessment,
            protocol_actions: editProtocols,
            triage_level: selectedEnc.triage_level,
          },
        }),
      });
      setAiNoteResult(res);
      setDraftNoteText(res.answer_or_draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate AI note draft");
    }
  };

  const handleConfirmAndSaveNote = async () => {
    if (!selectedEnc || !draftNoteText.trim()) return;
    setError(null);
    try {
      await apiRequest(`/api/encounters/${selectedEnc.id}/notes`, {
        method: "POST",
        body: JSON.stringify({
          note_type: "junior_reviewed",
          title: "Junior Clinician Reviewed Emergency Note",
          content: draftNoteText.trim(),
          is_ai_generated: Boolean(aiNoteResult),
          ai_provider_mode: aiNoteResult?.provider_mode || null,
          status: "confirmed",
          source_references: aiNoteResult?.citations || [],
          missing_info_checklist: missingInfoResult?.structured_items || [],
        }),
      });
      setNotice("Clinician-reviewed note confirmed and saved to encounter.");
      await openEncounter(selectedEnc);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save note");
    }
  };

  const handleCheckMissingInfo = async () => {
    if (!selectedEnc) return;
    setError(null);
    try {
      const res = await apiRequest<AIResponse>("/api/ai/execute", {
        method: "POST",
        body: JSON.stringify({
          task_mode: "missing_info",
          patient_health_id: selectedEnc.patient_health_id,
          encounter_id: selectedEnc.id,
          draft_context: {
            triage_vitals: editVitals,
            initial_assessment: editAssessment,
            protocol_actions: editProtocols,
          },
        }),
      });
      setMissingInfoResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run missing-info checker");
    }
  };

  const handleUploadEncounterDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnc || !docFile || !docTitle.trim()) return;
    setError(null);
    try {
      const form = new FormData();
      form.append("file", docFile);
      form.append("title", docTitle.trim());
      form.append("patient_health_id", selectedEnc.patient_health_id);
      form.append("encounter_id", selectedEnc.id);
      await apiRequest("/api/documents/upload", { method: "POST", body: form });
      setDocTitle("");
      setDocFile(null);
      setNotice("Report uploaded privately and classified for review.");
      await openEncounter(selectedEnc);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Document upload failed");
    }
  };

  const handleReviewClassification = async (docId: string, category: string, proposed: string) => {
    if (!selectedEnc) return;
    try {
      await apiRequest(`/api/documents/${docId}/classify`, {
        method: "POST",
        body: JSON.stringify({
          confirmed_category: category,
          status: category === proposed ? "confirmed" : "corrected",
        }),
      });
      setNotice("Document classification updated.");
      await openEncounter(selectedEnc);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to confirm classification");
    }
  };

  const handleSubmitForSenior = async (escalationAction?: "notify_on_call" | "transfer_protocol") => {
    if (!selectedEnc) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        senior_available: boolean;
        escalation_required: boolean;
        escalated?: boolean;
        on_call_policy?: string;
        on_call_senior_name?: string;
        emergency_phone?: string;
        encounter: Encounter;
      }>(`/api/encounters/${selectedEnc.id}/submit-for-review`, {
        method: "POST",
        body: JSON.stringify({
          escalation_action: escalationAction || null,
          escalation_reason: escalationAction ? escalationReason : null,
        }),
      });
      if (!res.senior_available && !res.escalated) {
        setEscalationNeeded({
          on_call_policy: res.on_call_policy || "Notify on-call senior immediately.",
          on_call_senior_name: res.on_call_senior_name || "On-Call Senior",
          emergency_phone: res.emergency_phone || "",
        });
      } else {
        setEscalationNeeded(null);
        setNotice(
          res.escalated
            ? "Case escalated to on-call senior / emergency transfer protocol."
            : "Encounter submitted for senior doctor review."
        );
      }
      await loadContextAndQueue();
      await openEncounter(res.encounter);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit encounter");
    }
  };

  const handleExecuteApprovedPlan = async () => {
    if (!selectedEnc) return;
    setError(null);
    try {
      const res = await apiRequest<Encounter>(`/api/encounters/${selectedEnc.id}/execute`, {
        method: "POST",
        body: JSON.stringify({ junior_execution_notes: executionNotes || "Approved protocol carried out." }),
      });
      setNotice("Approved treatment plan execution recorded and encounter completed.");
      await loadContextAndQueue();
      await openEncounter(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record execution");
    }
  };

  return (
    <Layout
      title="Junior Doctor Portal"
      subtitle={ctx ? `${ctx.hospital.name} • Senior Status: ${ctx.any_senior_available ? "Available" : "Unavailable (On-Call Escalation Active)"}` : "Emergency Intake"}
    >
      <div className="jd-page stack-md">
        <section className="jd-intro">
          <div>
            <div className="jd-eyebrow">Emergency department · Care team workspace</div>
            <h1>Emergency desk</h1>
            <p>Review active cases, document triage and coordinate a clear senior handoff.</p>
          </div>
          <div className="jd-intro-meta">
            <span className={`jd-availability ${ctx?.any_senior_available ? "is-available" : "is-on-call"}`}>
              <span /> {ctx?.any_senior_available ? "Senior coverage available" : "On-call pathway active"}
            </span>
            {ctx && <span className="jd-hospital-name">{ctx.hospital.name}</span>}
          </div>
        </section>

        <section className="jd-stats" aria-label="Encounter queue summary">
          <div className="jd-stat-card"><span className="jd-stat-icon teal"><FileText size={18} /></span><div><span>Open encounters</span><strong>{encounters.filter((enc) => enc.status !== "completed").length}</strong></div></div>
          <div className="jd-stat-card"><span className="jd-stat-icon amber"><PhoneForwarded size={18} /></span><div><span>Senior attention</span><strong>{pendingReviewCount}</strong></div></div>
          <div className="jd-stat-card"><span className={`jd-stat-icon ${ctx?.any_senior_available ? "green" : "blue"}`}><CheckCircle2 size={18} /></span><div><span>Senior coverage</span><strong className="jd-stat-word">{ctx ? (ctx.any_senior_available ? "Available" : "On call") : "Checking"}</strong></div></div>
          <div className="jd-stat-card"><span className="jd-stat-icon slate"><ClipboardCheck size={18} /></span><div><span>Completed cases</span><strong>{completedCount}</strong></div></div>
        </section>

        {ctx && !ctx.any_senior_available && (
          <div className="alert alert-warning">
            <PhoneForwarded size={18} />
            <div>
              <strong>No On-Shift Senior Doctor Currently Available at {ctx.hospital.name}:</strong> Follow hospital protocol ({ctx.hospital.on_call_policy}) — ED Hotline <code className="mono">{ctx.hospital.emergency_phone}</code>. Never delay emergency stabilization.
            </div>
          </div>
        )}

        {error && <div className="alert alert-danger">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        <StaffPatientLookup
          onPatientAuthorized={(hid) => {
            void loadAuthorizedPatient(hid);
            setShowNewForm(true);
          }}
        />

        {selectedPatient && (
          <div className="card stack-sm" style={{ borderLeft: "4px solid #0d9488" }}>
            <div className="row-between">
              <div>
                <h3 style={{ margin: 0 }}>
                  Authorized Patient Context: {selectedPatient.patient.full_name} (<code className="mono">{selectedPatient.patient.health_id}</code>)
                </h3>
                <div style={{ fontSize: "0.82rem", color: "#475569" }}>
                  Allergies: <strong>{selectedPatient.patient.allergies.join(", ") || "None"}</strong> • Grant: {selectedPatient.active_grant?.grant_type}
                </div>
              </div>
              <button className="btn btn-teal btn-sm" onClick={() => setShowNewForm(!showNewForm)}>
                <PlusCircle size={15} /> {showNewForm ? "Hide Intake Form" : "New Emergency Encounter"}
              </button>
            </div>

            {showNewForm && (
              <form onSubmit={handleCreateEncounter} className="card-subtle stack-sm">
                <div className="row-between">
                  <strong>Create New Emergency Encounter at {ctx?.hospital.name}</strong>
                  <span style={{ fontSize: "0.78rem", color: "#475569" }}>Prior external hospital records remain untouched</span>
                </div>
                <div className="grid-2">
                  <div>
                    <label className="field-label">Chief Complaint</label>
                    <input
                      className="input"
                      required
                      value={newComplaint}
                      onChange={(e) => setNewComplaint(e.target.value)}
                      placeholder="e.g., Acute dizziness and palpitations"
                    />
                  </div>
                  <div>
                    <label className="field-label">Triage Priority</label>
                    <select className="select" value={newTriage} onChange={(e) => setNewTriage(e.target.value as "Critical" | "Urgent" | "Standard")}>
                      <option value="Critical">Critical</option>
                      <option value="Urgent">Urgent</option>
                      <option value="Standard">Standard</option>
                    </select>
                  </div>
                </div>
                <div className="grid-4" style={{ gridTemplateColumns: "repeat(5, minmax(0, 1fr))" }}>
                  {(["BP", "HR", "SpO2", "Temp", "RR"] as const).map((k) => (
                    <div key={k}>
                      <label className="field-label">{k}</label>
                      <input
                        className="input"
                        value={vitals[k]}
                        onChange={(e) => setVitals((prev) => ({ ...prev, [k]: e.target.value }))}
                        placeholder={k === "BP" ? "130/84" : k === "SpO2" ? "98%" : ""}
                      />
                    </div>
                  ))}
                </div>
                <div>
                  <label className="field-label">Initial Junior Assessment</label>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={newAssessment}
                    onChange={(e) => setNewAssessment(e.target.value)}
                    placeholder="Record physical exam, symptom onset, and initial triage notes..."
                  />
                </div>
                <div>
                  <div className="field-label">Hospital First-Aid / Initial Support Protocol Steps</div>
                  <div className="grid-2">
                    {PROTOCOL_STEPS.map((step) => (
                      <label key={step} style={{ fontSize: "0.82rem", display: "flex", gap: 6, alignItems: "center" }}>
                        <input
                          type="checkbox"
                          checked={checkedProtocols.includes(step)}
                          onChange={(e) =>
                            setCheckedProtocols((prev) =>
                              e.target.checked ? [...prev, step] : prev.filter((x) => x !== step)
                            )
                          }
                        />
                        {step}
                      </label>
                    ))}
                  </div>
                </div>
                <button className="btn btn-primary" type="submit">
                  Create Emergency Encounter
                </button>
              </form>
            )}

            <details>
              <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: "0.88rem" }}>
                View Permitted Longitudinal History ({selectedPatient.encounters.length} encounters, {selectedPatient.documents.length} documents)
              </summary>
              <div style={{ marginTop: 12 }}>
                <PatientTimeline
                  encounters={selectedPatient.encounters}
                  documents={selectedPatient.documents}
                  onOpenDocument={setViewerDoc}
                />
              </div>
            </details>
          </div>
        )}

        <div className="split-layout">
          <div className="card stack-sm">
            <h3 style={{ margin: 0 }}>Open Hospital Cases</h3>
            <div className="stack-xs">
              <div style={{ position: "relative" }}>
                <input
                  className="input"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search patient or complaint..."
                />
              </div>
              <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All Statuses</option>
                <option value="triage_in_progress">Triage In Progress</option>
                <option value="more_info_requested">More Info Requested</option>
                <option value="pending_senior_review">Pending Senior Review</option>
                <option value="escalated_on_call">Escalated On-Call</option>
                <option value="approved">Approved (Ready to Execute)</option>
                <option value="completed">Completed</option>
              </select>
            </div>

            <div className="stack-xs">
              {encounters.length === 0 ? (
                <p style={{ fontSize: "0.84rem", color: "#475569" }}>No matching cases in this hospital.</p>
              ) : (
                encounters.map((enc) => (
                  <button
                    key={enc.id}
                    type="button"
                    className="card-subtle"
                    onClick={() => void openEncounter(enc)}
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
                  <Search size={15} style={{ verticalAlign: "text-bottom", marginRight: 6 }} />
                  Select an open emergency case on the left, or look up a patient above to create a new encounter.
                </p>
              </div>
            ) : (
              <>
                <div className="card stack-sm">
                  <div className="row-between">
                    <div>
                      <h2 style={{ margin: 0, fontSize: "1.18rem" }}>
                        {selectedEnc.patient_name} (<code className="mono">{selectedEnc.patient_health_id}</code>)
                      </h2>
                      <div className="row-wrap" style={{ marginTop: 6 }}>
                        <HospitalBadge hospitalName={selectedEnc.hospital_name} hospitalCode={selectedEnc.hospital_code} />
                        <StatusBadge status={selectedEnc.status} />
                        <span className="badge badge-neutral">Triage: {selectedEnc.triage_level}</span>
                      </div>
                    </div>
                    {selectedEnc.status !== "approved" && selectedEnc.status !== "completed" && (
                      <button className="btn btn-primary" onClick={() => void handleSubmitForSenior()}>
                        <Send size={15} /> Submit for Senior Review
                      </button>
                    )}
                  </div>

                  {selectedEnc.senior_feedback && (
                    <div className="alert alert-danger">
                      <AlertTriangle size={18} />
                      <div>
                        <strong>Senior Doctor Requested More Information:</strong> {selectedEnc.senior_feedback}
                      </div>
                    </div>
                  )}

                  {escalationNeeded && (
                    <div className="alert alert-warning stack-xs" style={{ flexDirection: "column" }}>
                      <strong>Senior Doctor Unavailable — Follow Hospital On-Call Escalation Protocol:</strong>
                      <span>{escalationNeeded.on_call_policy} (On-Call: {escalationNeeded.on_call_senior_name} • {escalationNeeded.emergency_phone})</span>
                      <input
                        className="input"
                        value={escalationReason}
                        onChange={(e) => setEscalationReason(e.target.value)}
                      />
                      <div className="row-wrap">
                        <button className="btn btn-danger btn-sm" onClick={() => void handleSubmitForSenior("notify_on_call")}>
                          Notify On-Call Senior & Escalate
                        </button>
                        <button className="btn btn-outline btn-sm" onClick={() => void handleSubmitForSenior("transfer_protocol")}>
                          Initiate ED Transfer Protocol
                        </button>
                      </div>
                    </div>
                  )}

                  {selectedEnc.treatment_plan && (
                    <div className="alert alert-success stack-xs" style={{ flexDirection: "column" }}>
                      <div className="row-between" style={{ width: "100%" }}>
                        <strong>Signed Treatment Plan ({selectedEnc.treatment_plan.senior_signature_name})</strong>
                        <StatusBadge status="signed_by_senior" />
                      </div>
                      <div><strong>Impression:</strong> {selectedEnc.treatment_plan.diagnosis_impression}</div>
                      <div style={{ whiteSpace: "pre-line" }}>{selectedEnc.treatment_plan.clinical_plan}</div>
                      {selectedEnc.prescriptions.length > 0 && (
                        <div>
                          <strong>Prescriptions:</strong>{" "}
                          {selectedEnc.prescriptions.map((r) => `${r.medication_name} ${r.dosage} (${r.frequency})`).join(" • ")}
                        </div>
                      )}
                      {selectedEnc.status === "approved" && (
                        <div className="row-wrap" style={{ width: "100%", marginTop: 6 }}>
                          <input
                            className="input"
                            style={{ flex: 1 }}
                            value={executionNotes}
                            onChange={(e) => setExecutionNotes(e.target.value)}
                            placeholder="Record execution of approved plan per hospital protocol..."
                          />
                          <button className="btn btn-teal btn-sm" onClick={handleExecuteApprovedPlan}>
                            <CheckCircle2 size={14} /> Mark Approved Care Completed
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {selectedEnc.status !== "approved" && selectedEnc.status !== "completed" && (
                    <div className="stack-sm">
                      <div className="grid-2">
                        <div>
                          <label className="field-label">Chief Complaint</label>
                          <input className="input" value={editComplaint} onChange={(e) => setEditComplaint(e.target.value)} />
                        </div>
                        <div className="row-wrap">
                          {(["BP", "HR", "SpO2", "Temp", "RR"] as const).map((k) => (
                            <div key={k} style={{ width: 88 }}>
                              <label className="field-label">{k}</label>
                              <input
                                className="input"
                                value={editVitals[k] || ""}
                                onChange={(e) => setEditVitals((p) => ({ ...p, [k]: e.target.value }))}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="field-label">Initial Assessment</label>
                        <textarea className="textarea" rows={3} value={editAssessment} onChange={(e) => setEditAssessment(e.target.value)} />
                      </div>
                      <div className="row-wrap">
                        {PROTOCOL_STEPS.map((st) => (
                          <label key={st} style={{ fontSize: "0.8rem", display: "flex", gap: 5, alignItems: "center" }}>
                            <input
                              type="checkbox"
                              checked={editProtocols.includes(st)}
                              onChange={(e) =>
                                setEditProtocols((prev) => (e.target.checked ? [...prev, st] : prev.filter((x) => x !== st)))
                              }
                            />
                            {st}
                          </label>
                        ))}
                      </div>
                      <div className="row-wrap">
                        <button className="btn btn-outline btn-sm" onClick={handleSaveEncounterAssessment}>
                          Save Triage Updates
                        </button>
                        <button className="btn btn-primary btn-sm" onClick={handleGenerateAiNote}>
                          <Bot size={14} /> Generate AI Clinical Note Draft
                        </button>
                        <button className="btn btn-outline btn-sm" onClick={handleCheckMissingInfo}>
                          <ClipboardCheck size={14} /> Run AI Missing-Info Detector
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {(aiNoteResult || draftNoteText) && (
                  <div className="card stack-sm" style={{ borderColor: "#d8b4fe" }}>
                    <div className="row-between">
                      <h3 style={{ margin: 0 }}>AI Clinical Note Draft (Editable — Must Confirm)</h3>
                      <div className="row-wrap">
                        <StatusBadge status="ai_draft" />
                        {aiNoteResult && (
                          <span className="badge badge-ai">
                            {aiNoteResult.is_demo_mode ? "Deterministic Demo AI" : `Model: ${aiNoteResult.model_name}`}
                          </span>
                        )}
                      </div>
                    </div>
                    <textarea
                      className="textarea"
                      rows={8}
                      value={draftNoteText}
                      onChange={(e) => setDraftNoteText(e.target.value)}
                    />
                    {aiNoteResult && (
                      <CitationList citations={aiNoteResult.citations} />
                    )}
                    <div className="row-wrap">
                      <button className="btn btn-teal btn-sm" onClick={handleConfirmAndSaveNote}>
                        <CheckCircle2 size={14} /> Confirm & Save Reviewed Note
                      </button>
                    </div>
                  </div>
                )}

                {missingInfoResult && (
                  <div className="card stack-sm">
                    <div className="row-between">
                      <h3 style={{ margin: 0 }}>AI Missing-Information Checklist (Suggestions Only)</h3>
                      <span className="badge badge-review">Never Confirmed Clinical Facts</span>
                    </div>
                    {missingInfoResult.structured_items.map((item, i) => (
                      <div key={i} className="card-subtle row-between">
                        <div>
                          <strong>{String(item.item)}</strong>
                          <div style={{ fontSize: "0.78rem", color: "#475569" }}>
                            Basis: {String(item.source_basis)} • {String(item.note)}
                          </div>
                        </div>
                        <span className="badge badge-neutral">{String(item.status)}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="card stack-sm">
                  <h3 style={{ margin: 0 }}>Encounter Documents & Report Classification</h3>
                  <form onSubmit={handleUploadEncounterDoc} className="row-wrap">
                    <input
                      className="input"
                      style={{ flex: 1, minWidth: 200 }}
                      required
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="Report title (e.g., Repeat 12-Lead ECG)"
                    />
                    <input
                      className="input"
                      style={{ width: 240 }}
                      type="file"
                      required
                      accept=".pdf,.png,.jpg,.jpeg,.txt"
                      onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                    />
                    <button className="btn btn-outline btn-sm" type="submit">
                      <Upload size={14} /> Upload Report
                    </button>
                  </form>

                  {selectedEnc.documents.map((doc) => {
                    const cls = doc.classification;
                    return (
                      <div key={doc.id} className="card-subtle row-between">
                        <div>
                          <div className="row-wrap">
                            <FileText size={15} />
                            <strong>{doc.title}</strong>
                            {cls && (
                              <StatusBadge status={cls.status} />
                            )}
                            {cls && (
                              <span className="badge badge-neutral">
                                Proposed: {cls.proposed_category} ({Math.round(cls.confidence * 100)}%)
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: "0.78rem", color: "#475569" }}>
                            {cls?.rationale} • Extraction: {doc.ocr_status}
                          </div>
                        </div>
                        <div className="row-wrap">
                          {cls && (
                            <select
                              className="select"
                              style={{ width: 160, padding: "4px 8px", fontSize: "0.8rem" }}
                              value={cls.confirmed_category || cls.proposed_category}
                              onChange={(e) => void handleReviewClassification(doc.id, e.target.value, cls.proposed_category)}
                            >
                              {CATEGORIES.map((c) => (
                                <option key={c} value={c}>{c}</option>
                              ))}
                            </select>
                          )}
                          <button className="btn btn-outline btn-sm" onClick={() => setViewerDoc(doc)}>
                            Inspect
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {selectedEnc.notes.length > 0 && (
                    <div className="stack-xs" style={{ marginTop: 6 }}>
                      <div className="field-label">Saved Clinical Notes History</div>
                      {selectedEnc.notes.map((n) => (
                        <div key={n.id} className="card-subtle">
                          <div className="row-between">
                            <strong>{n.title} (v{n.version})</strong>
                            <StatusBadge status={n.status} />
                          </div>
                          <div style={{ fontSize: "0.76rem", color: "#475569" }}>
                            {n.author_name} ({n.author_role}) • {new Date(n.created_at).toLocaleString()}
                          </div>
                          <pre style={{ margin: "6px 0 0", whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: "0.84rem" }}>
                            {n.content}
                          </pre>
                        </div>
                      ))}
                    </div>
                  )}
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
