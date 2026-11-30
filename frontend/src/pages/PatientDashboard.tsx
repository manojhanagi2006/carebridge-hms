import React, { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  AlertTriangle,
  Bot,
  CalendarClock,
  CheckCircle2,
  Copy,
  FileText,
  PhoneCall,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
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
  MedicationReminder,
  PatientProfile,
  Prescription,
} from "../types";
import { HospitalBadge, StatusBadge } from "../components/StatusBadge";
import { DocumentViewerModal } from "../components/DocumentViewerModal";
import { CitationList } from "../components/CitationList";
import { PatientTimeline } from "../components/PatientTimeline";

interface DashboardData {
  profile: PatientProfile;
  consent_grants: ConsentGrant[];
  documents: ClinicalDocument[];
  encounters: Encounter[];
  prescriptions: Prescription[];
  reminders: MedicationReminder[];
  hospitals: Hospital[];
}

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  aiMeta?: AIResponse;
}

const DOC_CATEGORIES = [
  "lab_report",
  "prescription",
  "discharge_summary",
  "imaging_report",
  "referral",
  "other",
] as const;

export function PatientDashboard() {
  const [tab, setTab] = useState<"overview" | "documents" | "meds" | "timeline" | "assistant" | "consent">("assistant");
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [viewerDoc, setViewerDoc] = useState<ClinicalDocument | null>(null);

  // Document upload state
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [manualFallbackText, setManualFallbackText] = useState("");
  const [replaceDocId, setReplaceDocId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const assistantDocumentInputRef = useRef<HTMLInputElement | null>(null);

  // Document review edit state
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [editCategory, setEditCategory] = useState<string>("other");

  // AI chat state
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatDocumentId, setChatDocumentId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      text: "Hello! I am the CareBridge Patient Record Assistant. I can explain terms and answer questions using only your authorized records. I cannot diagnose, prescribe, or change doses. If you need urgent medical help, please contact hospital staff or emergency services immediately.",
    },
  ]);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<DashboardData>("/api/patients/me/dashboard");
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load patient dashboard");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  const handleRotateQr = async () => {
    setNotice(null);
    try {
      await apiRequest("/api/patients/me/rotate-qr", { method: "POST" });
      setNotice("Rotating secure QR token refreshed.");
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rotate QR token");
    }
  };

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile || !uploadTitle.trim()) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("file", uploadFile);
      form.append("title", uploadTitle.trim());
      if (replaceDocId) form.append("replace_document_id", replaceDocId);
      if (manualFallbackText.trim()) form.append("manual_text_note", manualFallbackText.trim());

      const uploaded = await apiRequest<ClinicalDocument>("/api/documents/upload", {
        method: "POST",
        body: form,
      });
      setUploadTitle("");
      setUploadFile(null);
      setManualFallbackText("");
      setReplaceDocId(null);
      setChatDocumentId(uploaded.id);
      setNotice(`Document "${uploaded.title}" uploaded privately (status: ${uploaded.ocr_status}). Review its extracted text, then choose Explain with AI in the document list.`);
      setEditingDocId(uploaded.id);
      setEditText(uploaded.extracted_text);
      setEditCategory(uploaded.classification?.proposed_category || "other");
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmDocument = async (doc: ClinicalDocument, status: "confirmed" | "needs_correction") => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/documents/${doc.id}/confirm`, {
        method: "POST",
        body: JSON.stringify({
          extracted_text: editingDocId === doc.id ? editText : doc.extracted_text,
          confirmed_category: editingDocId === doc.id ? editCategory : (doc.classification?.confirmed_category || doc.classification?.proposed_category || "other"),
          confirmation_status: status,
        }),
      });
      setEditingDocId(null);
      setNotice(status === "confirmed" ? "Document details confirmed and linked to your record." : "Document marked as needing correction.");
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Confirmation failed");
    }
  };

  const handleAcknowledgeReminder = async (remId: string, status: "taken" | "skipped") => {
    setError(null);
    try {
      await apiRequest(`/api/patients/me/reminders/${remId}/acknowledge`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update reminder");
    }
  };

  const handleGrantConsent = async (hospitalCode: "HOSP_A" | "HOSP_B") => {
    setError(null);
    try {
      await apiRequest("/api/patients/me/consents", {
        method: "POST",
        body: JSON.stringify({
          hospital_code: hospitalCode,
          reason: `Patient granted ${hospitalCode} record access via Patient Portal`,
        }),
      });
      setNotice(`Access granted for ${hospitalCode}.`);
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to grant consent");
    }
  };

  const handleRevokeConsent = async (grantId: string) => {
    setError(null);
    try {
      await apiRequest(`/api/patients/me/consents/${grantId}/revoke`, { method: "POST" });
      setNotice("Consent grant revoked.");
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke consent");
    }
  };

  const sendAiMessage = async (questionText?: string, documentIdOverride?: string) => {
    const q = (questionText ?? chatInput).trim();
    if (!q || chatLoading) return;
    setChatInput("");
    setMessages((prev) => [...prev, { role: "user", text: q }]);
    setChatLoading(true);
    try {
      const res = await apiRequest<AIResponse>("/api/ai/execute", {
        method: "POST",
        body: JSON.stringify({
          task_mode: "patient_explain",
          question: q,
          document_id: documentIdOverride ?? (chatDocumentId || undefined),
          draft_context: {
            conversation_history: messages.slice(-8).map(({ role, text }) => ({ role, text })),
          },
        }),
      });
      setMessages((prev) => [...prev, { role: "assistant", text: res.answer_or_draft, aiMeta: res }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: err instanceof Error ? err.message : "Unable to reach AI service." },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleAssistantDocumentUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("title", file.name.replace(/\.[^.]+$/, "") || file.name);
      const uploaded = await apiRequest<ClinicalDocument>("/api/documents/upload", {
        method: "POST",
        body: form,
      });
      setChatDocumentId(uploaded.id);
      setNotice(`Uploaded "${uploaded.title}". The assistant will explain it if readable text was extracted.`);
      await loadDashboard();

      if (uploaded.extracted_text.trim()) {
        await sendAiMessage(
          "Please explain this uploaded document in simple everyday language. Summarize its main findings and any flags printed on it. Explain medical terms. For each readable lab value, compare it only with the reference range printed on this report and explain that an out-of-range result alone is not a diagnosis. Repeat values and units exactly as written. Do not invent missing information or diagnose me. Suggest a few questions I can ask my clinician.",
          uploaded.id,
        );
      } else {
        setMessages((previous) => [
          ...previous,
          {
            role: "assistant",
            text: "I couldn't read text from this upload, so I can't explain it yet. Open Documents & OCR Review to enter or correct the text, save it, then select this document in the assistant and ask again.",
          },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Document upload failed");
    } finally {
      setUploading(false);
    }
  };

  if (loading && !data) {
    return (
      <Layout title="Patient Portal">
        <div className="card">Loading patient dashboard...</div>
      </Layout>
    );
  }

  if (!data) {
    return (
      <Layout title="Patient Portal">
        <div className="alert alert-danger">{error || "Unable to load dashboard."}</div>
      </Layout>
    );
  }

  const { profile, consent_grants, documents, encounters, prescriptions, reminders } = data;
  const activeEmergencyOverrides = consent_grants.filter(
    (g) => g.status === "active" && g.grant_type === "emergency_override"
  );
  const unconfirmedDocs = documents.filter((d) => d.patient_confirmation_status !== "confirmed");

  return (
    <Layout
      title="Patient Portal"
      subtitle={`Health ID: ${profile.health_id} • ${profile.full_name}`}
    >
      <div className="stack-md">
        {error && <div className="alert alert-danger">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        {activeEmergencyOverrides.map((ov) => (
          <div key={ov.id} className="alert alert-danger">
            <ShieldAlert size={18} style={{ flexShrink: 0 }} />
            <div>
              <strong>Emergency Access Recorded:</strong> {ov.hospital_name} accessed your records under emergency policy ({ov.reason}). Created {new Date(ov.created_at).toLocaleString()}.
            </div>
          </div>
        ))}

        {unconfirmedDocs.length > 0 && (
          <div className="alert alert-warning">
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <div>
              <strong>Action Needed:</strong> You have {unconfirmedDocs.length} uploaded document(s) waiting for your review before being treated as confirmed record data.{" "}
              <button className="btn btn-outline btn-sm" onClick={() => setTab("documents")}>
                Review Documents
              </button>
            </div>
          </div>
        )}

        <div className="tabs" role="tablist">
          <button className={`tab-btn ${tab === "assistant" ? "active" : ""}`} onClick={() => setTab("assistant")}>
            Patient AI Assistant
          </button>
          <button className={`tab-btn ${tab === "overview" ? "active" : ""}`} onClick={() => setTab("overview")}>
            Overview & QR ID
          </button>
          <button className={`tab-btn ${tab === "documents" ? "active" : ""}`} onClick={() => setTab("documents")}>
            Documents & OCR Review ({documents.length})
          </button>
          <button className={`tab-btn ${tab === "meds" ? "active" : ""}`} onClick={() => setTab("meds")}>
            Medications & Reminders ({reminders.length})
          </button>
          <button className={`tab-btn ${tab === "timeline" ? "active" : ""}`} onClick={() => setTab("timeline")}>
            Timeline & Signed Plans ({encounters.length})
          </button>
          <button className={`tab-btn ${tab === "consent" ? "active" : ""}`} onClick={() => setTab("consent")}>
            Consent & Hospital Sharing
          </button>
        </div>

        {tab === "overview" && (
          <div className="grid-2">
            <div className="card stack-sm">
              <div className="row-between">
                <h2 style={{ margin: 0, fontSize: "1.12rem" }}>Patient Health Profile</h2>
                <span className="badge badge-signed">
                  <ShieldCheck size={13} /> Identity Verified ({profile.verification_method})
                </span>
              </div>
              <div className="grid-2" style={{ fontSize: "0.88rem" }}>
                <div><strong>Name:</strong> {profile.full_name}</div>
                <div><strong>Health ID:</strong> <code className="mono">{profile.health_id}</code></div>
                <div><strong>DOB / Sex:</strong> {profile.date_of_birth} ({profile.sex})</div>
                <div><strong>Blood Group:</strong> {profile.blood_group}</div>
                <div><strong>Phone:</strong> {profile.phone}</div>
                <div><strong>Emergency Contact:</strong> {profile.emergency_contact}</div>
                <div><strong>Primary Hospital:</strong> {profile.primary_hospital_name || "N/A"}</div>
                <div><strong>Consent Passcode:</strong> <code className="mono">{profile.consent_passcode}</code></div>
              </div>
              <div className="card-subtle">
                <div style={{ fontSize: "0.85rem" }}>
                  <strong>Allergies:</strong> {profile.allergies.length ? profile.allergies.join(", ") : "None recorded"}
                </div>
                <div style={{ fontSize: "0.85rem", marginTop: 4 }}>
                  <strong>Chronic Conditions:</strong> {profile.chronic_conditions.length ? profile.chronic_conditions.join(", ") : "None recorded"}
                </div>
              </div>
            </div>

            <div className="card stack-sm">
              <div className="row-between">
                <h3 style={{ margin: 0, fontSize: "1.05rem" }}>Secure QR Lookup Token</h3>
                <button className="btn btn-outline btn-sm" onClick={handleRotateQr}>
                  <RefreshCw size={14} /> Rotate QR Token
                </button>
              </div>
              <p style={{ margin: 0, fontSize: "0.82rem", color: "#475569" }}>
                Hospital staff can scan this rotating opaque token instead of exposing a raw database ID. Token lookup only identifies your card; record access still requires consent or audited emergency authorization.
              </p>
              <div className="row-wrap" style={{ alignItems: "center", gap: 18 }}>
                <div style={{ padding: 10, background: "#fff", border: "1px solid #dbe3ef", borderRadius: 10 }}>
                  <QRCodeSVG value={profile.qr_token} size={116} />
                </div>
                <div className="stack-xs" style={{ flex: 1 }}>
                  <div className="field-label">Opaque QR Token</div>
                  <code className="mono" style={{ fontSize: "0.78rem", wordBreak: "break-all", background: "#f8fafc", padding: 8, borderRadius: 6, border: "1px solid #dbe3ef" }}>
                    {profile.qr_token}
                  </code>
                  <button
                    className="btn btn-outline btn-sm"
                    style={{ width: "fit-content" }}
                    onClick={() => {
                      void navigator.clipboard.writeText(profile.qr_token);
                      setNotice("QR token copied to clipboard.");
                    }}
                  >
                    <Copy size={13} /> Copy QR Token
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "documents" && (
          <div className="stack-md">
            <div className="card stack-sm">
              <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                <Upload size={18} /> {replaceDocId ? "Re-Upload Replacement Document" : "Upload Medical Document (PDF, Image, or Text)"}
              </h3>
              <p style={{ margin: 0, fontSize: "0.83rem", color: "#475569" }}>
                Files are stored privately via the FastAPI backend (never public). PDF text is extracted when available; if OCR is unavailable for an image/scan, you can enter text manually (clearly labeled as manually entered).
              </p>
              <form onSubmit={handleUploadDocument} className="stack-sm">
                <div className="grid-2">
                  <div>
                    <label className="field-label">Document Title</label>
                    <input
                      className="input"
                      required
                      value={uploadTitle}
                      onChange={(e) => setUploadTitle(e.target.value)}
                      placeholder="e.g., Outside Cardiology Lipid Panel"
                    />
                  </div>
                  <div>
                    <label className="field-label">Select File (.pdf, .png, .jpg, .txt)</label>
                    <input
                      className="input"
                      type="file"
                      required
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv"
                      onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                    />
                  </div>
                </div>
                <div>
                  <label className="field-label">Optional Manual Text Entry (used only if OCR/extraction is unavailable)</label>
                  <textarea
                    className="textarea"
                    rows={2}
                    value={manualFallbackText}
                    onChange={(e) => setManualFallbackText(e.target.value)}
                    placeholder="If uploading a photo/scan when OCR is unavailable, type key report values here..."
                  />
                </div>
                <div className="row-wrap">
                  <button className="btn btn-primary" type="submit" disabled={uploading}>
                    <Upload size={15} /> {uploading ? "Processing..." : "Upload & Scan Document"}
                  </button>
                  {replaceDocId && (
                    <button type="button" className="btn btn-outline" onClick={() => setReplaceDocId(null)}>
                      Cancel Re-upload
                    </button>
                  )}
                </div>
              </form>
            </div>

            <div className="stack-sm">
              {documents.map((doc) => {
                const isEditing = editingDocId === doc.id;
                const needsManual = doc.ocr_status === "ocr_unavailable_manual_required";
                return (
                  <div key={doc.id} className="card stack-sm">
                    <div className="row-between">
                      <div>
                        <div className="row-wrap">
                          <FileText size={16} color="#0f4c81" />
                          <strong>{doc.title}</strong>
                          <StatusBadge status={doc.patient_confirmation_status} />
                          <span className="badge badge-neutral">Extraction: {doc.ocr_status}</span>
                          {doc.classification && (
                            <span className="badge badge-ai">
                              Suggested: {doc.classification.proposed_category} ({Math.round(doc.classification.confidence * 100)}%)
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: "0.78rem", color: "#475569", marginTop: 4 }}>
                          File: {doc.original_filename} • Uploaded: {new Date(doc.uploaded_at).toLocaleString()} • Source: {doc.uploaded_by_name} ({doc.source_origin}) • Provider: {doc.ocr_provider}
                        </div>
                      </div>
                      <div className="row-wrap">
                        <button
                          className="btn btn-teal btn-sm"
                          disabled={!doc.extracted_text.trim() || chatLoading}
                          title={!doc.extracted_text.trim() ? "Review or enter readable text before asking the assistant." : "Open the assistant and explain this document."}
                          onClick={() => {
                            const question = "Please explain this uploaded document in simple everyday language. Summarize its main findings and any flags printed on it. Explain medical terms. For each readable lab value, compare it only with the reference range printed on this report and explain that an out-of-range result alone is not a diagnosis. Repeat values and units exactly as written. Do not invent missing information or diagnose me. Suggest a few questions I can ask my clinician.";
                            setChatDocumentId(doc.id);
                            setTab("assistant");
                            void sendAiMessage(question, doc.id);
                          }}
                        >
                          Explain with AI
                        </button>
                        <button className="btn btn-outline btn-sm" onClick={() => setViewerDoc(doc)}>
                          View Original & Details
                        </button>
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            setReplaceDocId(doc.id);
                            setUploadTitle(doc.title);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          Re-upload
                        </button>
                      </div>
                    </div>

                    {needsManual && (
                      <div className="alert alert-warning">
                        <AlertTriangle size={16} />
                        <span>
                          <strong>OCR Unavailable:</strong> Automated OCR could not extract text from this file ({doc.ocr_provider}). Please enter the text manually below — it will be saved as <em>Manually entered</em>.
                        </span>
                      </div>
                    )}

                    {isEditing ? (
                      <div className="card-subtle stack-sm">
                        <div>
                          <label className="field-label">Document Category (Confirm or Correct)</label>
                          <select className="select" value={editCategory} onChange={(e) => setEditCategory(e.target.value)}>
                            {DOC_CATEGORIES.map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="field-label">Review / Edit Extracted or Manual Text</label>
                          <textarea
                            className="textarea"
                            rows={4}
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            placeholder="Enter or correct extracted text..."
                          />
                        </div>
                        <div className="row-wrap">
                          <button className="btn btn-teal btn-sm" onClick={() => handleConfirmDocument(doc, "confirmed")}>
                            <CheckCircle2 size={14} /> Confirm as Verified Record Data
                          </button>
                          <button className="btn btn-outline btn-sm" onClick={() => handleConfirmDocument(doc, "needs_correction")}>
                            Flag Needs Correction
                          </button>
                          <button className="btn btn-outline btn-sm" onClick={() => setEditingDocId(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="card-subtle">
                        <div className="row-between">
                          <div style={{ fontSize: "0.82rem", color: "#334155", whiteSpace: "pre-wrap", flex: 1 }}>
                            {doc.extracted_text ? doc.extracted_text.slice(0, 320) + (doc.extracted_text.length > 320 ? "..." : "") : "No text entered yet."}
                          </div>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              setEditingDocId(doc.id);
                              setEditText(doc.extracted_text);
                              setEditCategory(doc.classification?.confirmed_category || doc.classification?.proposed_category || "other");
                            }}
                          >
                            {doc.patient_confirmation_status === "confirmed" ? "Edit / Re-review" : "Review & Confirm"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === "meds" && (
          <div className="stack-md">
            <div className="alert alert-info">
              <CalendarClock size={18} />
              <div>
                <strong>Clinician-Entered Medications Only:</strong> All prescriptions and reminder schedules below originate from signed senior doctor treatment plans. The AI assistant never creates prescriptions or alters dosages.
              </div>
            </div>

            <div className="card stack-sm">
              <h3 style={{ margin: 0 }}>Today's Medication Reminders</h3>
              {reminders.length === 0 ? (
                <p style={{ color: "#475569" }}>No active medication reminders.</p>
              ) : (
                <div className="grid-2">
                  {reminders.map((rem) => (
                    <div key={rem.id} className="card-subtle stack-xs">
                      <div className="row-between">
                        <strong>{rem.medication_name} — {rem.dosage}</strong>
                        <span className={`badge ${rem.status === "taken" ? "badge-signed" : rem.status === "skipped" ? "badge-danger" : "badge-review"}`}>
                          {rem.schedule_time_label} • {rem.status}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.82rem", color: "#475569" }}>
                        {rem.frequency} • Prescribed by {rem.prescribed_by_senior_name} ({rem.hospital_name})
                      </div>
                      {rem.instructions && <div style={{ fontSize: "0.8rem" }}>{rem.instructions}</div>}
                      <div className="row-wrap" style={{ marginTop: 4 }}>
                        <button className="btn btn-teal btn-sm" onClick={() => handleAcknowledgeReminder(rem.id, "taken")}>
                          Mark Taken
                        </button>
                        <button className="btn btn-outline btn-sm" onClick={() => handleAcknowledgeReminder(rem.id, "skipped")}>
                          Mark Skipped
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card stack-sm">
              <h3 style={{ margin: 0 }}>Active Clinician-Signed Prescriptions</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Medication</th>
                      <th>Dosage & Frequency</th>
                      <th>Prescribing Senior</th>
                      <th>Hospital</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prescriptions.map((rx) => (
                      <tr key={rx.id}>
                        <td><strong>{rx.medication_name}</strong><div style={{ fontSize: "0.78rem", color: "#475569" }}>{rx.instructions}</div></td>
                        <td>{rx.dosage} • {rx.frequency} ({rx.route}, {rx.duration_days}d)</td>
                        <td>{rx.prescribed_by_senior_name}</td>
                        <td><HospitalBadge hospitalName={rx.hospital_name} /></td>
                        <td><StatusBadge status="signed_by_senior" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === "timeline" && (
          <div className="card stack-sm">
            <h3 style={{ margin: 0 }}>Longitudinal Patient Timeline (Cross-Hospital)</h3>
            <PatientTimeline encounters={encounters} documents={documents} onOpenDocument={setViewerDoc} />
          </div>
        )}

        {tab === "assistant" && (
          <div className="grid-2" style={{ gridTemplateColumns: "minmax(0, 1.5fr) minmax(260px, 0.7fr)" }}>
            <div className="card stack-sm">
              <div className="row-between">
                <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                  <Bot size={18} /> Patient AI Assistant
                </h3>
                <span className="badge badge-ai">Health chat + your records</span>
              </div>

              <div className="row-wrap">
                {[
                  "Explain my cholesterol / lipid lab report",
                  "What medications am I currently prescribed?",
                  "What does creatinine mean?",
                  "What can I do at home for a mild cold?",
                  "Find a nearby medical shop",
                  "Do I have any MRI brain scans in my records?",
                  "I have chest pain and need urgent help",
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => sendAiMessage(sample)}
                  >
                    {sample}
                  </button>
                ))}
              </div>

              <label className="stack-xs" htmlFor="assistant-document">
                <span style={{ fontSize: "0.85rem", fontWeight: 600 }}>Ask about a specific uploaded document (optional)</span>
                <select
                  id="assistant-document"
                  className="input"
                  value={chatDocumentId}
                  onChange={(e) => setChatDocumentId(e.target.value)}
                  disabled={documents.length === 0}
                >
                  <option value="">Use the most relevant records</option>
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.title} ({doc.patient_confirmation_status})
                    </option>
                  ))}
                </select>
                {chatDocumentId && !documents.find((doc) => doc.id === chatDocumentId)?.extracted_text.trim() && (
                  <span style={{ fontSize: "0.78rem", color: "#92400e" }}>
                    No readable text was extracted. The assistant will tell you if it cannot read this upload.
                  </span>
                )}
              </label>

              <div className="stack-sm" style={{ maxHeight: 430, overflowY: "auto", padding: 6 }}>
                {messages.map((m, idx) => (
                  <div
                    key={idx}
                    className="card-subtle"
                    style={{
                      background: m.role === "user" ? "#eff6ff" : "#f8fafc",
                      borderColor: m.role === "user" ? "#bfdbfe" : "#dbe3ef",
                    }}
                  >
                    <div className="row-between" style={{ marginBottom: 4 }}>
                      <strong style={{ fontSize: "0.8rem" }}>{m.role === "user" ? "You" : "CareBridge AI Assistant"}</strong>
                      {m.aiMeta && (
                        <div className="row-wrap">
                          <span className="badge badge-ai">
                            {m.aiMeta.is_demo_mode ? "Deterministic Demo AI" : `Model: ${m.aiMeta.model_name}`}
                          </span>
                          <span className="badge badge-neutral">{m.aiMeta.status}</span>
                        </div>
                      )}
                    </div>
                    {m.aiMeta?.emergency_escalation_triggered && m.aiMeta.emergency_banner && (
                      <div className="alert alert-danger" style={{ marginBottom: 8 }}>
                        <PhoneCall size={16} style={{ flexShrink: 0 }} />
                        <div>{m.aiMeta.emergency_banner}</div>
                      </div>
                    )}
                    <div style={{ whiteSpace: "pre-wrap", fontSize: "0.88rem" }}>{m.text}</div>
                    {m.aiMeta && (
                      <div style={{ marginTop: 10 }} className="stack-xs">
                        <CitationList
                          citations={m.aiMeta.citations}
                          onOpenDocumentId={(docId) => {
                            const found = documents.find((d) => d.id === docId);
                            if (found) setViewerDoc(found);
                          }}
                        />
                        <div style={{ fontSize: "0.75rem", color: "#475569" }}>{m.aiMeta.disclaimer}</div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendAiMessage();
                }}
                className="row-wrap"
              >
                <input
                  ref={assistantDocumentInputRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,application/pdf,image/*,text/plain"
                  style={{ display: "none" }}
                  onChange={(e) => void handleAssistantDocumentUpload(e)}
                />
                <button
                  className="btn btn-outline"
                  type="button"
                  disabled={uploading || chatLoading}
                  onClick={() => assistantDocumentInputRef.current?.click()}
                >
                  <Upload size={15} /> {uploading ? "Uploading..." : "Attach report"}
                </button>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 180 }}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask a question or attach a report to explain..."
                />
                <button className="btn btn-primary" type="submit" disabled={chatLoading || uploading}>
                  <Send size={15} /> {chatLoading ? "Checking..." : "Ask Assistant"}
                </button>
              </form>
              <div style={{ fontSize: "0.76rem", color: "#64748b" }}>
                Attach a PDF, image, or text report. The assistant explains extracted text; unreadable scans need text review first.
              </div>
              <div className="alert alert-info" style={{ margin: 0, fontSize: "0.78rem" }}>
                For this academic prototype, use fictional or de-identified reports when possible. Remove names, addresses, and health IDs before uploading.
              </div>
            </div>

            <div className="card stack-sm" style={{ borderColor: "#fca5a5", background: "#fffafa" }}>
              <h3 style={{ margin: 0, color: "#991b1b", display: "flex", alignItems: "center", gap: 8 }}>
                <PhoneCall size={18} /> Urgent Help & Hospital Contact
              </h3>
              <p style={{ margin: 0, fontSize: "0.85rem", color: "#7f1d1d" }}>
                The AI assistant is NEVER a gatekeeper for emergency care. If you have severe symptoms or need urgent help:
              </p>
              <div className="card-subtle" style={{ background: "#fff" }}>
                <strong>Emergency Ambulance / Helpline:</strong>
                <div className="mono" style={{ fontSize: "1.05rem", color: "#b91c1c" }}>108 / 112 / 911</div>
              </div>
              {data.hospitals.map((h) => (
                <div key={h.id} className="card-subtle" style={{ background: "#fff" }}>
                  <strong>{h.name} ED</strong>
                  <div className="mono" style={{ fontSize: "0.86rem" }}>{h.emergency_phone}</div>
                  <div style={{ fontSize: "0.76rem", color: "#475569" }}>{h.city}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "consent" && (
          <div className="stack-md">
            <div className="card stack-sm">
              <h3 style={{ margin: 0 }}>Manage Cross-Hospital Sharing Permissions</h3>
              <p style={{ margin: 0, fontSize: "0.85rem", color: "#475569" }}>
                Control which simulated hospitals can view your longitudinal records. Your Consent Passcode for staff desk verification is <code className="mono">{profile.consent_passcode}</code>.
              </p>
              <div className="row-wrap">
                <button className="btn btn-primary btn-sm" onClick={() => handleGrantConsent("HOSP_A")}>
                  Authorize Northstar General (Hospital A)
                </button>
                <button className="btn btn-teal btn-sm" onClick={() => handleGrantConsent("HOSP_B")}>
                  Authorize Riverbend Medical (Hospital B)
                </button>
              </div>
            </div>

            <div className="card stack-sm">
              <h3 style={{ margin: 0 }}>Active & Historical Consent Grants</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Hospital</th>
                      <th>Grant Type</th>
                      <th>Status</th>
                      <th>Reason</th>
                      <th>Created</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {consent_grants.map((g) => (
                      <tr key={g.id}>
                        <td><HospitalBadge hospitalName={g.hospital_name} hospitalCode={g.hospital_code} /></td>
                        <td>{g.grant_type}</td>
                        <td>
                          <span className={`badge ${g.status === "active" ? (g.grant_type === "emergency_override" ? "badge-danger" : "badge-signed") : "badge-neutral"}`}>
                            {g.status}
                          </span>
                        </td>
                        <td>{g.reason}</td>
                        <td>{new Date(g.created_at).toLocaleString()}</td>
                        <td>
                          {g.status === "active" && (
                            <button className="btn btn-outline btn-sm" onClick={() => handleRevokeConsent(g.id)}>
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      <DocumentViewerModal document={viewerDoc} onClose={() => setViewerDoc(null)} />
    </Layout>
  );
}
