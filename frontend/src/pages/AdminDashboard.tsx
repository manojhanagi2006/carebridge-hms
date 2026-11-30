import { useEffect, useState } from "react";
import { Building2, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import { Layout } from "../components/Layout";
import { apiRequest } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type { AuditEvent, ConsentGrant, Hospital, User } from "../types";
import { HospitalBadge } from "../components/StatusBadge";

interface AILogMeta {
  id: string;
  user_role: string;
  task_mode: string;
  provider_mode: string;
  model_name: string;
  status: string;
  authorized_record_count: number;
  citation_count: number;
  latency_ms: number;
  created_at: string;
}

export function AdminDashboard() {
  const { user } = useAuth();
  const [tab, setTab] = useState<"audit" | "staff" | "protocols" | "consents" | "ailogs">("audit");
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [consents, setConsents] = useState<ConsentGrant[]>([]);
  const [audits, setAudits] = useState<AuditEvent[]>([]);
  const [aiLogs, setAiLogs] = useState<AILogMeta[]>([]);

  const [emergencyOnly, setEmergencyOnly] = useState(false);
  const [healthFilter, setHealthFilter] = useState("");
  const [checklistText, setChecklistText] = useState("");
  const [protocolSummary, setProtocolSummary] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const [hList, uList, cList, aList, aiList] = await Promise.all([
        apiRequest<Hospital[]>("/api/admin/hospitals"),
        apiRequest<User[]>("/api/admin/users"),
        apiRequest<ConsentGrant[]>("/api/admin/consents"),
        apiRequest<AuditEvent[]>(
          `/api/admin/audit-logs?emergency_only=${emergencyOnly}&patient_health_id=${encodeURIComponent(healthFilter)}`
        ),
        apiRequest<AILogMeta[]>("/api/admin/ai-logs"),
      ]);
      setHospitals(hList);
      setUsers(uList);
      setConsents(cList);
      setAudits(aList);
      setAiLogs(aiList);
      const myHosp = hList.find((h) => h.id === user?.hospital_id);
      if (myHosp && !checklistText) {
        setChecklistText(myHosp.required_doc_checklist.join("\n"));
        setProtocolSummary(myHosp.emergency_protocol_summary);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin data");
    }
  };

  useEffect(() => {
    void loadAll();
  }, [emergencyOnly, healthFilter]);

  const handleToggleStaffAvailability = async (target: User) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/users/${target.id}/availability`, {
        method: "PATCH",
        body: JSON.stringify({ is_available: !target.is_available, is_on_call: target.is_on_call }),
      });
      setNotice(`Updated availability for ${target.full_name}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update availability");
    }
  };

  const handleSaveHospitalChecklist = async () => {
    if (!user?.hospital_id) return;
    setError(null);
    setNotice(null);
    try {
      const items = checklistText.split("\n").map((s) => s.trim()).filter(Boolean);
      await apiRequest(`/api/admin/hospitals/${user.hospital_id}/checklist`, {
        method: "PATCH",
        body: JSON.stringify({
          required_doc_checklist: items,
          emergency_protocol_summary: protocolSummary,
        }),
      });
      setNotice("Hospital checklist and emergency protocol updated.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update protocol");
    }
  };

  return (
    <Layout
      title="Administrator Portal"
      subtitle={user?.hospital_name ? `${user.hospital_name} • Access Governance & Audit Trail` : "System Admin"}
    >
      <div className="stack-md">
        {error && <div className="alert alert-danger">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        <div className="tabs">
          <button className={`tab-btn ${tab === "audit" ? "active" : ""}`} onClick={() => setTab("audit")}>
            Audit Log ({audits.length})
          </button>
          <button className={`tab-btn ${tab === "staff" ? "active" : ""}`} onClick={() => setTab("staff")}>
            Staff & Senior Availability ({users.length})
          </button>
          <button className={`tab-btn ${tab === "protocols" ? "active" : ""}`} onClick={() => setTab("protocols")}>
            Hospital Protocols & Checklists
          </button>
          <button className={`tab-btn ${tab === "consents" ? "active" : ""}`} onClick={() => setTab("consents")}>
            Consent & Override Grants ({consents.length})
          </button>
          <button className={`tab-btn ${tab === "ailogs" ? "active" : ""}`} onClick={() => setTab("ailogs")}>
            AI Metadata Logs ({aiLogs.length})
          </button>
        </div>

        {tab === "audit" && (
          <div className="card stack-sm">
            <div className="row-between">
              <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                <ShieldCheck size={18} /> Immutable Audit Log
              </h3>
              <div className="row-wrap">
                <input
                  className="input"
                  style={{ width: 200 }}
                  placeholder="Filter Health ID (CB-HID-...)"
                  value={healthFilter}
                  onChange={(e) => setHealthFilter(e.target.value)}
                />
                <label style={{ fontSize: "0.84rem", display: "flex", gap: 6, alignItems: "center" }}>
                  <input
                    type="checkbox"
                    checked={emergencyOnly}
                    onChange={(e) => setEmergencyOnly(e.target.checked)}
                  />
                  Emergency Overrides Only
                </label>
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Patient</th>
                    <th>Hospital Context</th>
                    <th>Reason / Details</th>
                  </tr>
                </thead>
                <tbody>
                  {audits.map((ev) => (
                    <tr key={ev.id} style={ev.is_emergency_override ? { background: "#fff5f5" } : undefined}>
                      <td style={{ whiteSpace: "nowrap" }}>{new Date(ev.created_at).toLocaleString()}</td>
                      <td>{ev.actor_name} <span className="badge badge-neutral">{ev.actor_role}</span></td>
                      <td>
                        <span className="mono">{ev.action_type}</span>
                        {ev.is_emergency_override && (
                          <div style={{ marginTop: 4 }}>
                            <span className="badge badge-danger"><ShieldAlert size={11} /> Emergency Override</span>
                          </div>
                        )}
                      </td>
                      <td className="mono">{ev.patient_health_id || "-"}</td>
                      <td>{ev.hospital_context || "-"}</td>
                      <td>{ev.reason || JSON.stringify(ev.details)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "staff" && (
          <div className="card stack-sm">
            <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <Users size={18} /> Demo Users & Senior Availability Controls
            </h3>
            <p style={{ margin: 0, fontSize: "0.84rem", color: "#475569" }}>
              Admins can toggle availability for senior doctors within their own hospital to demonstrate the Junior Doctor on-call escalation workflow.
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Hospital</th>
                    <th>Availability</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td><strong>{u.full_name}</strong><div className="mono" style={{ fontSize: "0.75rem" }}>{u.email}</div></td>
                      <td>{u.role}</td>
                      <td><HospitalBadge hospitalName={u.hospital_name} hospitalCode={u.hospital_code} /></td>
                      <td>
                        {u.role === "senior_doctor" ? (
                          <span className={`badge ${u.is_available ? "badge-signed" : "badge-danger"}`}>
                            {u.is_available ? "Available" : "Unavailable"} {u.is_on_call ? "(On-Call)" : ""}
                          </span>
                        ) : (
                          <span className="badge badge-neutral">Active</span>
                        )}
                      </td>
                      <td>
                        {u.role === "senior_doctor" && u.hospital_id === user?.hospital_id && (
                          <button className="btn btn-outline btn-sm" onClick={() => handleToggleStaffAvailability(u)}>
                            Toggle Availability
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "protocols" && (
          <div className="grid-2">
            <div className="card stack-sm">
              <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                <Building2 size={18} /> Configure My Hospital Checklist & Protocol
              </h3>
              <div>
                <label className="field-label">Required Document Checklist (one item per line)</label>
                <textarea className="textarea" rows={5} value={checklistText} onChange={(e) => setChecklistText(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Emergency Protocol Summary</label>
                <textarea className="textarea" rows={4} value={protocolSummary} onChange={(e) => setProtocolSummary(e.target.value)} />
              </div>
              <button className="btn btn-primary btn-sm" onClick={handleSaveHospitalChecklist}>
                Save Hospital Configuration
              </button>
            </div>

            <div className="card stack-sm">
              <h3 style={{ margin: 0 }}>Simulated Hospitals Directory</h3>
              {hospitals.map((h) => (
                <div key={h.id} className="card-subtle stack-xs">
                  <div className="row-between">
                    <HospitalBadge hospitalName={h.name} hospitalCode={h.code} />
                    <span className="mono" style={{ fontSize: "0.78rem" }}>{h.emergency_phone}</span>
                  </div>
                  <div style={{ fontSize: "0.82rem" }}>{h.emergency_protocol_summary}</div>
                  <div style={{ fontSize: "0.78rem", color: "#475569" }}>
                    <strong>Checklist:</strong> {h.required_doc_checklist.join(" • ")}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "consents" && (
          <div className="card stack-sm">
            <h3 style={{ margin: 0 }}>Patient Consent Grants & Emergency Overrides</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Hospital</th>
                    <th>Grant Type</th>
                    <th>Status</th>
                    <th>Reason</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {consents.map((c) => (
                    <tr key={c.id}>
                      <td>{c.patient_name} (<code className="mono">{c.patient_health_id}</code>)</td>
                      <td><HospitalBadge hospitalName={c.hospital_name} hospitalCode={c.hospital_code} /></td>
                      <td>{c.grant_type}</td>
                      <td>
                        <span className={`badge ${c.grant_type === "emergency_override" ? "badge-danger" : c.status === "active" ? "badge-signed" : "badge-neutral"}`}>
                          {c.status}
                        </span>
                      </td>
                      <td>{c.reason}</td>
                      <td>{new Date(c.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "ailogs" && (
          <div className="card stack-sm">
            <h3 style={{ margin: 0 }}>AI Service Request Metadata Log (No Raw Clinical Text Duplicated)</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Role</th>
                    <th>Task Mode</th>
                    <th>Provider / Model</th>
                    <th>Status</th>
                    <th>Authorized Records</th>
                    <th>Citations</th>
                    <th>Latency</th>
                  </tr>
                </thead>
                <tbody>
                  {aiLogs.map((l) => (
                    <tr key={l.id}>
                      <td>{new Date(l.created_at).toLocaleString()}</td>
                      <td>{l.user_role}</td>
                      <td className="mono">{l.task_mode}</td>
                      <td>{l.provider_mode} ({l.model_name})</td>
                      <td>{l.status}</td>
                      <td>{l.authorized_record_count}</td>
                      <td>{l.citation_count}</td>
                      <td>{l.latency_ms} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
