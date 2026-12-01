import React, { useEffect, useRef } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  HeartPulse,
  PhoneCall,
  Pill,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
} from "lucide-react";
import type {
  AIResponse,
  ClinicalDocument,
  Hospital,
  PatientProfile,
  Prescription,
} from "../types";
import { CitationList } from "./CitationList";

export interface AssistantChatMessage {
  role: "user" | "assistant";
  text: string;
  aiMeta?: AIResponse;
  isError?: boolean;
}

interface StructuredSection {
  section_type: string;
  title: string;
  items: Array<string | { name: string; purpose?: string; note?: string }>;
}

interface PatientAssistantPanelProps {
  profile: PatientProfile;
  prescriptions: Prescription[];
  documents: ClinicalDocument[];
  hospitals: Hospital[];
  messages: AssistantChatMessage[];
  chatInput: string;
  chatLoading: boolean;
  uploading: boolean;
  geminiActiveLabel: string | null;
  onChatInputChange: (value: string) => void;
  onSendMessage: (questionText?: string) => void;
  onAttachFile: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onOpenDocument: (doc: ClinicalDocument) => void;
}

const QUICK_TOPICS: Array<{ label: string; prompt: string }> = [
  {
    label: "Fever & Headache",
    prompt: "Home remedies, symptoms, precautions, and common OTC tablets for mild fever and headache",
  },
  {
    label: "Cold & Sore Throat",
    prompt: "Precautions, symptoms, home remedies, and OTC tablets for cold and sore throat",
  },
  {
    label: "Acidity & Indigestion",
    prompt: "What are the symptoms, precautions, home remedies, and OTC tablets for acidity?",
  },
  {
    label: "My Health Summary",
    prompt: "Review my health summary and give personalized lifestyle and precaution suggestions",
  },
  {
    label: "Explain My Lab Report",
    prompt: "Explain my cholesterol / lipid lab report in simple words",
  },
  {
    label: "My Medications",
    prompt: "What medications am I currently prescribed and what should I keep in mind?",
  },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function renderHighlightedSegments(text: string, keywords: string[]): React.ReactNode {
  const cleanText = text.replace(/\s*\[R\d+(?:\s*,\s*R\d+)*\]/g, "");
  const boldParts = cleanText.split(/(\*\*[^*]+\*\*)/g);
  const validKeywords = keywords
    .map((k) => k.trim())
    .filter((k) => k.length >= 3)
    .sort((a, b) => b.length - a.length);

  const keywordRegex =
    validKeywords.length > 0
      ? new RegExp(`(${validKeywords.map(escapeRegExp).join("|")})`, "gi")
      : null;

  return boldParts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <mark key={`b-${idx}`} className="ai-keyword-mark">
          {part.slice(2, -2)}
        </mark>
      );
    }
    if (!keywordRegex) {
      return <React.Fragment key={`t-${idx}`}>{part}</React.Fragment>;
    }
    const subParts = part.split(keywordRegex);
    return (
      <React.Fragment key={`t-${idx}`}>
        {subParts.map((sub, subIdx) =>
          subIdx % 2 === 1 ? (
            <mark key={`k-${idx}-${subIdx}`} className="ai-keyword-mark">
              {sub}
            </mark>
          ) : (
            <React.Fragment key={`p-${idx}-${subIdx}`}>{sub}</React.Fragment>
          ),
        )}
      </React.Fragment>
    );
  });
}

function parseSections(aiMeta?: AIResponse): {
  keywords: string[];
  sections: StructuredSection[];
} {
  if (!aiMeta?.structured_items?.length) {
    return { keywords: [], sections: [] };
  }
  const sections: StructuredSection[] = [];
  let keywords: string[] = [];

  for (const raw of aiMeta.structured_items) {
    const sectionType = typeof raw.section_type === "string" ? raw.section_type : "";
    const title = typeof raw.title === "string" ? raw.title : "";
    const items = Array.isArray(raw.items) ? raw.items : [];
    if (!sectionType || !items.length) continue;
    if (sectionType === "keywords") {
      keywords = items.filter((item): item is string => typeof item === "string");
      continue;
    }
    sections.push({
      section_type: sectionType,
      title,
      items: items as StructuredSection["items"],
    });
  }
  return { keywords, sections };
}

function sectionMeta(sectionType: string): {
  className: string;
  icon: React.ReactNode;
} {
  switch (sectionType) {
    case "symptoms":
      return { className: "ai-sec-symptoms", icon: <Activity size={15} /> };
    case "precautions":
      return { className: "ai-sec-precautions", icon: <ShieldCheck size={15} /> };
    case "home_remedies":
      return { className: "ai-sec-remedies", icon: <HeartPulse size={15} /> };
    case "tablets":
      return { className: "ai-sec-tablets", icon: <Pill size={15} /> };
    case "summary_suggestions":
      return { className: "ai-sec-summary", icon: <UserCheck size={15} /> };
    case "when_to_seek_care":
      return { className: "ai-sec-warning", icon: <AlertTriangle size={15} /> };
    default:
      return { className: "ai-sec-symptoms", icon: <Sparkles size={15} /> };
  }
}

export function PatientAssistantPanel({
  profile,
  prescriptions,
  documents,
  hospitals,
  messages,
  chatInput,
  chatLoading,
  uploading,
  geminiActiveLabel,
  onChatInputChange,
  onSendMessage,
  onAttachFile,
  onOpenDocument,
}: PatientAssistantPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, chatLoading]);

  return (
    <div className="assistant-workspace">
      <div className="card assistant-main-card">
        <div className="assistant-header">
          <div className="row-wrap" style={{ gap: 12 }}>
            <div className="assistant-avatar">
              <Bot size={20} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: "1.08rem" }}>CareBridge Health Assistant</h2>
              <div style={{ fontSize: "0.79rem", color: "#475569" }}>
                Brief explanations, symptoms, precautions, home remedies, OTC tablets & summary-based tips
              </div>
            </div>
          </div>
          <span className={`badge ${geminiActiveLabel ? "badge-signed" : "badge-review"}`}>
            <Sparkles size={12} /> {geminiActiveLabel || "Live Gemini AI"}
          </span>
        </div>

        <div className="assistant-topics">
          <span style={{ fontSize: "0.74rem", fontWeight: 600, color: "#64748b", marginRight: 4 }}>
            Quick Health Topics:
          </span>
          {QUICK_TOPICS.map((topic) => (
            <button
              key={topic.label}
              type="button"
              className="topic-chip"
              disabled={chatLoading || uploading}
              onClick={() => onSendMessage(topic.prompt)}
            >
              {topic.label}
            </button>
          ))}
        </div>

        <div ref={chatScrollRef} className="assistant-stream">
          {messages.map((m, idx) => {
            if (m.role === "user") {
              return (
                <div key={idx} className="chat-row chat-row-user">
                  <div className="chat-bubble-user">
                    <div className="chat-meta-label">You</div>
                    <div style={{ fontSize: "0.9rem", whiteSpace: "pre-wrap" }}>{m.text}</div>
                  </div>
                </div>
              );
            }

            if (m.isError) {
              return (
                <div key={idx} className="chat-row chat-row-ai">
                  <div className="alert alert-danger" style={{ width: "100%" }}>
                    <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong>Gemini Service Unavailable</strong>
                      <div style={{ fontSize: "0.86rem", marginTop: 2 }}>{m.text}</div>
                    </div>
                  </div>
                </div>
              );
            }

            const { keywords, sections } = parseSections(m.aiMeta);

            return (
              <div key={idx} className="chat-row chat-row-ai">
                <div className="chat-bubble-ai stack-sm">
                  <div className="row-between">
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <strong style={{ fontSize: "0.82rem", color: "#0f4c81" }}>
                        CareBridge Gemini Assistant
                      </strong>
                      {m.aiMeta && (
                        <span className="badge badge-ai" style={{ fontSize: "0.7rem" }}>
                          Gemini • {m.aiMeta.model_name}
                        </span>
                      )}
                    </div>
                    {m.aiMeta?.status === "no_supporting_record" && (
                      <span className="badge badge-neutral" style={{ fontSize: "0.7rem" }}>
                        No matching record
                      </span>
                    )}
                  </div>

                  {m.aiMeta?.emergency_escalation_triggered && m.aiMeta.emergency_banner && (
                    <div className="alert alert-danger">
                      <PhoneCall size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                      <div>{m.aiMeta.emergency_banner}</div>
                    </div>
                  )}

                  {keywords.length > 0 && (
                    <div className="keyword-bar">
                      <span className="keyword-bar-label">Key Highlights:</span>
                      {keywords.map((kw, kwIdx) => (
                        <span key={kwIdx} className="keyword-pill">
                          {kw}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="ai-brief-box">
                    {renderHighlightedSegments(m.text, keywords)}
                  </div>

                  {sections.length > 0 && (
                    <div className="ai-sections-grid">
                      {sections.map((sec, secIdx) => {
                        const meta = sectionMeta(sec.section_type);
                        const isWide =
                          sec.section_type === "tablets" ||
                          sec.section_type === "summary_suggestions" ||
                          sec.section_type === "when_to_seek_care";
                        return (
                          <div
                            key={`${sec.section_type}-${secIdx}`}
                            className={`ai-section-card ${meta.className} ${isWide ? "ai-section-wide" : ""}`}
                          >
                            <div className="ai-section-title">
                              {meta.icon}
                              <span>{sec.title}</span>
                            </div>

                            {sec.section_type === "tablets" ? (
                              <div className="tablet-list">
                                {sec.items.map((item, itemIdx) => {
                                  if (typeof item === "string") {
                                    return (
                                      <div key={itemIdx} className="tablet-item">
                                        {renderHighlightedSegments(item, keywords)}
                                      </div>
                                    );
                                  }
                                  return (
                                    <div key={itemIdx} className="tablet-item">
                                      <div className="row-wrap" style={{ gap: 6 }}>
                                        <span className="tablet-name-badge">{item.name}</span>
                                        {item.purpose && (
                                          <span style={{ fontSize: "0.82rem", fontWeight: 600, color: "#1e293b" }}>
                                            {item.purpose}
                                          </span>
                                        )}
                                      </div>
                                      {item.note && (
                                        <div style={{ fontSize: "0.79rem", color: "#475569", marginTop: 4 }}>
                                          {renderHighlightedSegments(item.note, keywords)}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <ul className="ai-section-list">
                                {sec.items.map((item, itemIdx) => (
                                  <li key={itemIdx}>
                                    {renderHighlightedSegments(
                                      typeof item === "string" ? item : item.name,
                                      keywords,
                                    )}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {m.aiMeta && (
                    <div className="stack-xs" style={{ marginTop: 4 }}>
                      {m.aiMeta.citations.length > 0 && (
                        <CitationList
                          citations={m.aiMeta.citations}
                          onOpenDocumentId={(docId) => {
                            const found = documents.find((d) => d.id === docId);
                            if (found) onOpenDocument(found);
                          }}
                        />
                      )}
                      <div style={{ fontSize: "0.74rem", color: "#64748b" }}>
                        {m.aiMeta.disclaimer}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {chatLoading && (
            <div className="chat-row chat-row-ai">
              <div className="chat-bubble-ai ai-loading-bubble">
                <Sparkles size={15} className="spin-subtle" />
                <span>Consulting Gemini and checking your health summary...</span>
              </div>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSendMessage();
          }}
          className="assistant-composer"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,application/pdf,image/*,text/plain"
            style={{ display: "none" }}
            onChange={onAttachFile}
          />
          <button
            className="btn btn-outline"
            type="button"
            disabled={uploading || chatLoading}
            onClick={() => fileInputRef.current?.click()}
            title="Upload a lab report or medical document to explain"
          >
            <Upload size={15} /> {uploading ? "Uploading..." : "Attach Report"}
          </button>
          <input
            className="input"
            style={{ flex: 1, minWidth: 200 }}
            value={chatInput}
            onChange={(e) => onChatInputChange(e.target.value)}
            placeholder="Ask about symptoms, home remedies, OTC tablets, precautions, or your health records..."
          />
          <button className="btn btn-primary" type="submit" disabled={chatLoading || uploading || !chatInput.trim()}>
            <Send size={15} /> {chatLoading ? "Thinking..." : "Ask Gemini"}
          </button>
        </form>
        <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
          Tip: Ask about any health issue (e.g., fever, cough, acidity, headache) or attach a report. Avoid sharing real personal identifiers in this prototype.
        </div>
      </div>

      <div className="stack-md">
        <div className="card stack-sm" style={{ borderColor: "#bfdbfe", background: "#f8fbff" }}>
          <div className="row-between">
            <h3 style={{ margin: 0, fontSize: "0.98rem", color: "#0f4c81", display: "flex", alignItems: "center", gap: 7 }}>
              <UserCheck size={17} /> Your Active Health Summary
            </h3>
            <span className="badge badge-confirmed">{profile.blood_group}</span>
          </div>
          <p style={{ margin: 0, fontSize: "0.78rem", color: "#475569" }}>
            Gemini automatically checks these recorded details before suggesting home remedies or OTC tablets:
          </p>
          <div className="summary-kv">
            <div>
              <strong>Allergies:</strong>{" "}
              {profile.allergies.length ? (
                <span className="summary-warn-text">{profile.allergies.join(", ")}</span>
              ) : (
                "None recorded"
              )}
            </div>
            <div>
              <strong>Conditions:</strong>{" "}
              {profile.chronic_conditions.length ? profile.chronic_conditions.join(", ") : "None recorded"}
            </div>
            <div>
              <strong>Active Medications:</strong>{" "}
              {prescriptions.length
                ? prescriptions.map((rx) => `${rx.medication_name} (${rx.dosage})`).join(", ")
                : "None recorded"}
            </div>
            <div>
              <strong>Uploaded Reports:</strong> {documents.length} document(s)
            </div>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={chatLoading}
            onClick={() =>
              onSendMessage("Review my health summary and give personalized lifestyle and precaution suggestions")
            }
          >
            <Sparkles size={13} /> Get Summary Suggestions
          </button>
        </div>

        <div className="card stack-sm" style={{ borderColor: "#fca5a5", background: "#fffafa" }}>
          <h3 style={{ margin: 0, fontSize: "0.98rem", color: "#991b1b", display: "flex", alignItems: "center", gap: 7 }}>
            <PhoneCall size={17} /> Urgent Help & Hospital Contact
          </h3>
          <p style={{ margin: 0, fontSize: "0.82rem", color: "#7f1d1d" }}>
            Never wait on chat for severe symptoms (chest pain, trouble breathing, fainting, severe bleeding).
          </p>
          <div className="card-subtle" style={{ background: "#fff", padding: "10px 12px" }}>
            <div style={{ fontSize: "0.78rem", fontWeight: 600 }}>Emergency Ambulance / Helpline</div>
            <div className="mono" style={{ fontSize: "1.02rem", color: "#b91c1c", fontWeight: 700 }}>
              108 / 112 / 911
            </div>
          </div>
          {hospitals.map((h) => (
            <div key={h.id} className="card-subtle" style={{ background: "#fff", padding: "10px 12px" }}>
              <strong style={{ fontSize: "0.84rem" }}>{h.name} ED</strong>
              <div className="mono" style={{ fontSize: "0.82rem", color: "#0f172a" }}>{h.emergency_phone}</div>
              <div style={{ fontSize: "0.74rem", color: "#64748b" }}>{h.city}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
