import React, { useState } from "react";
import { KeyRound, QrCode, Search, ShieldAlert, ShieldCheck } from "lucide-react";
import { apiRequest } from "../api/client";
import type { ConsentGrant, StaffLookupResult } from "../types";

export function StaffPatientLookup({
  onPatientAuthorized,
}: {
  onPatientAuthorized: (healthId: string) => void;
}) {
  const [identifier, setIdentifier] = useState("CB-HID-20419");
  const [lookup, setLookup] = useState<StaffLookupResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [passcode, setPasscode] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [confirmUnconscious, setConfirmUnconscious] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const runLookup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const val = identifier.trim();
    if (!val) return;
    setLoading(true);
    setError(null);
    setActionMsg(null);
    try {
      const param = val.startsWith("cbqr_")
        ? `qr_token=${encodeURIComponent(val)}`
        : `health_id=${encodeURIComponent(val)}`;
      const res = await apiRequest<StaffLookupResult>(`/api/patients/lookup?${param}`);
      setLookup(res);
      if (res.access_authorized) {
        onPatientAuthorized(res.health_id);
      }
    } catch (err) {
      setLookup(null);
      setError(err instanceof Error ? err.message : "Lookup failed");
    } finally {
      setLoading(false);
    }
  };

  const handlePasscodeGrant = async () => {
    if (!lookup) return;
    setError(null);
    try {
      await apiRequest<ConsentGrant>("/api/patients/consent-passcode-grant", {
        method: "POST",
        body: JSON.stringify({
          health_id: lookup.health_id,
          consent_passcode: passcode,
          reason: "Patient consented and provided verification passcode at hospital desk",
        }),
      });
      setActionMsg("Patient consent verified and granted.");
      await runLookup();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Passcode verification failed");
    }
  };

  const handleEmergencyOverride = async () => {
    if (!lookup) return;
    setError(null);
    try {
      await apiRequest<ConsentGrant>("/api/patients/emergency-override", {
        method: "POST",
        body: JSON.stringify({
          health_id: lookup.health_id,
          reason: overrideReason,
          confirm_patient_cannot_consent: confirmUnconscious,
        }),
      });
      setActionMsg("Emergency override authorized and recorded in the audit log.");
      await runLookup();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Emergency override failed");
    }
  };

  return (
    <div className="card stack-sm">
      <div className="row-between">
        <div>
          <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
            <QrCode size={18} /> Emergency Patient Lookup (Health ID or Secure QR Token)
          </h3>
          <div style={{ fontSize: "0.82rem", color: "#475569" }}>
            Try <code className="mono">CB-HID-20419</code> (Aarav), <code className="mono">CB-HID-30842</code> (Priya), or paste a rotating <code className="mono">cbqr_...</code> token.
          </div>
        </div>
      </div>

      <form onSubmit={runLookup} className="row-wrap">
        <input
          className="input"
          style={{ flex: 1, minWidth: 260 }}
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          placeholder="Enter Health ID (CB-HID-...) or QR Token (cbqr_...)"
          aria-label="Patient Health ID or QR Token"
        />
        <button className="btn btn-primary" type="submit" disabled={loading}>
          <Search size={15} /> {loading ? "Searching..." : "Identify Patient"}
        </button>
      </form>

      {error && <div className="alert alert-danger">{error}</div>}
      {actionMsg && <div className="alert alert-success">{actionMsg}</div>}

      {lookup && (
        <div className="card-subtle stack-sm">
          <div className="row-between">
            <div>
              <strong style={{ fontSize: "1rem" }}>{lookup.full_name}</strong>{" "}
              <span className="mono badge badge-neutral">{lookup.health_id}</span>
            </div>
            {lookup.access_authorized ? (
              <span className="badge badge-signed">
                <ShieldCheck size={13} /> Access Authorized ({lookup.active_grant_type})
              </span>
            ) : (
              <span className="badge badge-danger">
                <ShieldAlert size={13} /> Consent Required
              </span>
            )}
          </div>

          <div style={{ fontSize: "0.84rem", color: "#334155" }}>
            DOB: {lookup.date_of_birth} • Sex: {lookup.sex} • Blood Group: {lookup.blood_group} • Primary Hospital: {lookup.primary_hospital_name || "N/A"} • Lookup via <code className="mono">{lookup.lookup_method}</code>
          </div>

          <div className={`alert ${lookup.access_authorized ? "alert-success" : "alert-warning"}`}>
            <span>{lookup.consent_message}</span>
          </div>

          {!lookup.access_authorized && (
            <div className="grid-2">
              <div className="card" style={{ padding: 14 }}>
                <div className="field-label" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <KeyRound size={14} /> Option A: Patient Grants Consent via Passcode
                </div>
                <p style={{ fontSize: "0.8rem", color: "#475569", margin: "4px 0 8px" }}>
                  If the patient can consent, ask for their 4-digit portal consent passcode (Aarav demo: <code className="mono">4821</code>) or have them grant consent in their portal.
                </p>
                <div className="row-wrap">
                  <input
                    className="input"
                    style={{ width: 140 }}
                    placeholder="4-digit code"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                  />
                  <button className="btn btn-teal btn-sm" type="button" onClick={handlePasscodeGrant}>
                    Verify & Grant Access
                  </button>
                </div>
              </div>

              <div className="card" style={{ padding: 14, borderColor: "#fca5a5" }}>
                <div className="field-label" style={{ color: "#991b1b", display: "flex", alignItems: "center", gap: 6 }}>
                  <ShieldAlert size={14} /> Option B: Emergency Access Override (Break-Glass)
                </div>
                <p style={{ fontSize: "0.8rem", color: "#7f1d1d", margin: "4px 0 8px" }}>
                  Authorized clinical staff only. Recorded in immutable audit log & visible to senior reviewers and patient.
                </p>
                <div className="stack-xs">
                  <textarea
                    className="textarea"
                    rows={2}
                    placeholder="Document emergency reason (min 10 chars, e.g., Unresponsive arrival in ED)..."
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                  />
                  <label style={{ fontSize: "0.8rem", display: "flex", alignItems: "center", gap: 6 }}>
                    <input
                      type="checkbox"
                      checked={confirmUnconscious}
                      onChange={(e) => setConfirmUnconscious(e.target.checked)}
                    />
                    I attest the patient cannot currently provide consent under ED policy.
                  </label>
                  <button
                    className="btn btn-danger btn-sm"
                    type="button"
                    disabled={overrideReason.trim().length < 10 || !confirmUnconscious}
                    onClick={handleEmergencyOverride}
                  >
                    Authorize Audited Emergency Override
                  </button>
                </div>
              </div>
            </div>
          )}

          {lookup.access_authorized && (
            <div>
              <button className="btn btn-primary btn-sm" type="button" onClick={() => onPatientAuthorized(lookup.health_id)}>
                Load Authorized Patient Record & History
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
