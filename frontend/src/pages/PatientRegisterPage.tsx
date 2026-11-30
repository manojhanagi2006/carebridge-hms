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
    <Layout title="Patient Registration & Demo Identity Verification" subtitle="Issues a unique Health ID & rotating QR token">
      <div className="card stack-md" style={{ maxWidth: 760, margin: "0 auto" }}>
        <div className="alert alert-info">
          <ShieldCheck size={18} />
          <div>
            <strong>Demo Identity Verification:</strong> Enter fictional details only. Use demo OTP <code className="mono">123456</code> to verify your demo profile and generate your Health ID and secure QR token.
          </div>
        </div>

        {error && <div className="alert alert-danger">{error}</div>}

        <form onSubmit={handleSubmit} className="stack-sm">
          <div className="grid-2">
            <div>
              <label className="field-label">Full Name (Fictional)</label>
              <input className="input" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g., Kiran Rao" />
            </div>
            <div>
              <label className="field-label">Email</label>
              <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="kiran.demo@carebridge.demo" />
            </div>
            <div>
              <label className="field-label">Password</label>
              <input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </div>
            <div>
              <label className="field-label">Date of Birth</label>
              <input className="input" type="date" required value={dob} onChange={(e) => setDob(e.target.value)} />
            </div>
            <div>
              <label className="field-label">Sex</label>
              <select className="select" value={sex} onChange={(e) => setSex(e.target.value)}>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="field-label">Blood Group</label>
              <input className="input" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} placeholder="Optional (e.g., O+)" />
            </div>
            <div>
              <label className="field-label">Phone</label>
              <input className="input" required value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div>
              <label className="field-label">Emergency Contact</label>
              <input className="input" required value={emergencyContact} onChange={(e) => setEmergencyContact(e.target.value)} />
            </div>
            <div>
              <label className="field-label">Primary Hospital</label>
              <select className="select" value={hospitalCode} onChange={(e) => setHospitalCode(e.target.value as "HOSP_A" | "HOSP_B")}>
                <option value="HOSP_A">Northstar General Hospital (Hospital A)</option>
                <option value="HOSP_B">Riverbend Medical Center (Hospital B)</option>
              </select>
            </div>
            <div>
              <label className="field-label">Demo Identity OTP Code (use 123456)</label>
              <input className="input mono" required value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="123456" inputMode="numeric" autoComplete="one-time-code" />
            </div>
          </div>

          <div className="grid-2">
            <div>
              <label className="field-label">Allergies (comma-separated)</label>
              <input className="input" value={allergiesText} onChange={(e) => setAllergiesText(e.target.value)} placeholder="Leave blank if none; separate entries with commas" />
            </div>
            <div>
              <label className="field-label">Chronic Conditions (comma-separated)</label>
              <input className="input" value={conditionsText} onChange={(e) => setConditionsText(e.target.value)} placeholder="e.g., Asthma, Diabetes" />
            </div>
          </div>

          <button className="btn btn-teal" type="submit" disabled={submitting}>
            <UserPlus size={16} /> {submitting ? "Creating Health Profile..." : "Verify Demo Identity & Create Health ID"}
          </button>
        </form>
      </div>
    </Layout>
  );
}
