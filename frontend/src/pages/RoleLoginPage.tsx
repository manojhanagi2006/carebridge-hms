import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { KeyRound, LogIn } from "lucide-react";
import { Layout } from "../components/Layout";
import { useAuth } from "../context/AuthContext";
import { apiRequest } from "../api/client";
import type { RoleType } from "../types";

interface DemoAccount {
  role: RoleType;
  name: string;
  email: string;
  password: string;
  hospital: string;
}

const ROLE_META: Record<RoleType, { title: string; subtitle: string; redirect: string }> = {
  patient: {
    title: "Patient Portal Login",
    subtitle: "Access your Health ID, QR sharing token, documents, reminders, and AI record assistant.",
    redirect: "/patient",
  },
  junior_doctor: {
    title: "Junior Doctor Portal Login",
    subtitle: "Emergency intake, triage assessment, AI note drafting, and senior escalation.",
    redirect: "/junior",
  },
  senior_doctor: {
    title: "Senior Doctor Portal Login",
    subtitle: "Case review, AI history summarization, source verification, and treatment plan sign-off.",
    redirect: "/senior",
  },
  admin: {
    title: "Hospital Administrator Login",
    subtitle: "Manage hospital protocols, staff shift availability, consent grants, and audit trails.",
    redirect: "/admin",
  },
};

export function RoleLoginPage({ role }: { role: RoleType }) {
  const meta = ROLE_META[role];
  const { login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => {
    setError(null);
    setEmail("");
    setPassword("");
    apiRequest<{ accounts: DemoAccount[] }>("/api/auth/demo-accounts")
      .then((res) => setDemoAccounts(res.accounts.filter((a) => a.role === role)))
      .catch(() => null);
  }, [role]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login(email, password, role);
      navigate(meta.redirect);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Layout title={meta.title} subtitle={meta.subtitle}>
      <div className="grid-2" style={{ maxWidth: 940, margin: "12px auto" }}>
        <div className="card stack-md">
          <div>
            <h2 style={{ margin: "0 0 6px" }}>{meta.title}</h2>
            <p style={{ margin: 0, fontSize: "0.86rem", color: "#475569" }}>{meta.subtitle}</p>
          </div>

          {error && <div className="alert alert-danger">{error}</div>}

          <form onSubmit={handleSubmit} className="stack-sm">
            <div>
              <label className="field-label" htmlFor="login-email">Email</label>
              <input
                id="login-email"
                className="input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@carebridge.demo"
              />
            </div>
            <div>
              <label className="field-label" htmlFor="login-password">Password</label>
              <input
                id="login-password"
                className="input"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
              />
            </div>
            <button className="btn btn-primary" type="submit" disabled={submitting}>
              <LogIn size={16} /> {submitting ? "Signing in..." : `Sign In as ${role.replace("_", " ")}`}
            </button>
          </form>

          {role === "patient" && (
            <div style={{ fontSize: "0.86rem", color: "#475569" }}>
              New fictional patient? <Link to="/register/patient">Register & verify demo identity</Link>
            </div>
          )}
        </div>

        <div className="card stack-sm">
          <div className="row-wrap">
            <KeyRound size={18} color="#0f4c81" />
            <h3 style={{ margin: 0 }}>Demo Accounts for This Portal</h3>
          </div>
          <p style={{ margin: 0, fontSize: "0.82rem", color: "#475569" }}>
            Click a demo profile below to populate credentials. Backend still validates password and enforces role permissions on every API call.
          </p>
          {demoAccounts.map((acc) => (
            <div key={acc.email} className="card-subtle row-between">
              <div>
                <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{acc.name}</div>
                <div style={{ fontSize: "0.78rem", color: "#475569" }}>{acc.hospital}</div>
                <div className="mono" style={{ fontSize: "0.75rem", color: "#334155" }}>{acc.email}</div>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setEmail(acc.email);
                  setPassword(acc.password);
                }}
              >
                Use Demo Account
              </button>
            </div>
          ))}
        </div>
      </div>
    </Layout>
  );
}
