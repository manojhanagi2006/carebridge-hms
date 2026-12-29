import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldCheck, UserPlus } from "lucide-react";
import { Layout } from "../components/Layout";
import { apiRequest } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type { User } from "../types";

export function PatientRegisterPage() {
  const navigate = useNavigate();
  const { setSessionFromAuthResponse } = useAuth();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [dob, setDob] = useState("");
  const [sex, setSex] = useState("Female");
  const [bloodGroup, setBloodGroup] = useState("");
  const [phone, setPhone] = useState("");
  const [emergencyContact, setEmergencyContact] = useState("");
  const [allergiesText, setAllergiesText] = useState("");
  const [conditionsText, setConditionsText] = useState("");
  const [hospitalCode, setHospitalCode] = useState<"HOSP_A" | "HOSP_B">("HOSP_A");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ access_token: string; user: User; patient_health_id?: string | null }>(
        "/api/auth/register-patient",
        {
          method: "POST",
          body: JSON.stringify({
            full_name: fullName,
            email,
            password,
            date_of_birth: dob,
            sex,
            blood_group: bloodGroup,
            phone,
            emergency_contact: emergencyContact,
            allergies: allergiesText.split(",").map((s) => s.trim()).filter(Boolean),
            chronic_conditions: conditionsText.split(",").map((s) => s.trim()).filter(Boolean),
            primary_hospital_code: hospitalCode,
            demo_verification_code: otp,
          }),
        }
      );
      setSessionFromAuthResponse(res);
      navigate("/patient");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Layout title="Patient Registration" subtitle="Create a secure patient profile and Health ID">
      <div className="pr-layout">
        <aside className="pr-intro-panel">
          <div className="pr-intro-mark"><ShieldCheck size={23} /></div>
          <div className="pr-eyebrow">CareBridge patient portal</div>
          <h1>Your care,<br />connected.</h1>
          <p>Create a patient profile to keep your health information and care history together.</p>
          <div className="pr-benefits">
            <div><span>01</span><p><strong>A unique Health ID</strong><small>A simple way to find your patient profile.</small></p></div>
            <div><span>02</span><p><strong>One place for your records</strong><small>Review documents and follow-ups in your portal.</small></p></div>
            <div><span>03</span><p><strong>Sharing under your control</strong><small>Manage hospital access from your account.</small></p></div>
          </div>
          <div className="pr-demo-note"><ShieldCheck size={16} /><span><strong>Demo environment</strong><small>Use fictional details only. This form uses the demo verification code.</small></span></div>
          <div className="pr-decoration pr-decoration-one" />
          <div className="pr-decoration pr-decoration-two" />
        </aside>

        <section className="pr-form-card">
          <div className="pr-form-heading">
            <div className="pr-eyebrow">New patient profile</div>
            <h2>Create your account</h2>
            <p>Enter the details below to set up your profile and verify your demo identity.</p>
          </div>

          {error && <div className="alert alert-danger">{error}</div>}

          <form onSubmit={handleSubmit} className="pr-form">
            <section className="pr-form-section">
              <div className="pr-section-heading"><span>1</span><div><h3>Personal details</h3><p>Basic information for your patient profile</p></div></div>
              <div className="pr-fields-grid">
                <div className="pr-field pr-field-wide">
                  <label className="field-label">Full Name <span>(fictional)</span></label>
                  <input className="input" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g., Kiran Rao" />
                </div>
                <div className="pr-field">
                  <label className="field-label">Email</label>
                  <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="kiran.demo@carebridge.demo" />
                </div>
                <div className="pr-field">
                  <label className="field-label">Password</label>
                  <input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
                </div>
                <div className="pr-field">
                  <label className="field-label">Date of birth</label>
                  <input className="input" type="date" required value={dob} onChange={(e) => setDob(e.target.value)} />
                </div>
                <div className="pr-field">
                  <label className="field-label">Sex</label>
                  <select className="select" value={sex} onChange={(e) => setSex(e.target.value)}>
                    <option value="Female">Female</option><option value="Male">Male</option><option value="Other">Other</option>
                  </select>
                </div>
              </div>
            </section>

            <section className="pr-form-section">
              <div className="pr-section-heading"><span>2</span><div><h3>Care information</h3><p>Contact and health details for your record</p></div></div>
              <div className="pr-fields-grid">
                <div className="pr-field">
                  <label className="field-label">Blood group <span>(optional)</span></label>
                  <input className="input" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} placeholder="e.g., O+" />
                </div>
                <div className="pr-field">
                  <label className="field-label">Phone</label>
                  <input className="input" required value={phone} onChange={(e) => setPhone(e.target.value)} />
                </div>
                <div className="pr-field">
                  <label className="field-label">Emergency contact</label>
                  <input className="input" required value={emergencyContact} onChange={(e) => setEmergencyContact(e.target.value)} />
                </div>
                <div className="pr-field">
                  <label className="field-label">Primary hospital</label>
                  <select className="select" value={hospitalCode} onChange={(e) => setHospitalCode(e.target.value as "HOSP_A" | "HOSP_B")}>
                    <option value="HOSP_A">Northstar General Hospital (Hospital A)</option>
                    <option value="HOSP_B">Riverbend Medical Center (Hospital B)</option>
                  </select>
                </div>
                <div className="pr-field">
                  <label className="field-label">Allergies <span>(comma-separated)</span></label>
                  <input className="input" value={allergiesText} onChange={(e) => setAllergiesText(e.target.value)} placeholder="Leave blank if none" />
                </div>
                <div className="pr-field">
                  <label className="field-label">Chronic conditions <span>(comma-separated)</span></label>
                  <input className="input" value={conditionsText} onChange={(e) => setConditionsText(e.target.value)} placeholder="e.g., Asthma, Diabetes" />
                </div>
              </div>
            </section>

            <section className="pr-verify-section">
              <div className="pr-section-heading"><span>3</span><div><h3>Verify your demo identity</h3><p>Enter the demo code shown in the verification note</p></div></div>
              <label className="field-label" htmlFor="demo-otp">Demo identity code</label>
              <input id="demo-otp" className="input mono pr-otp" required value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="Enter 6-digit code" inputMode="numeric" autoComplete="one-time-code" />
              <div className="pr-otp-hint">Demo code <code className="mono">123456</code></div>
            </section>

            <button className="btn btn-teal pr-submit" type="submit" disabled={submitting}>
              <UserPlus size={16} /> {submitting ? "Creating Health Profile..." : "Verify and create Health ID"}
            </button>
            <div className="pr-form-foot"><ShieldCheck size={14} /> Your profile is created in the CareBridge demo environment.</div>
          </form>
        </section>
      </div>
    </Layout>
  );
}
