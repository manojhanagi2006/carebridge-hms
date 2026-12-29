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
      <div className={`rl-layout role-${role}`}>
        <aside className="rl-welcome">
          <div className="rl-mark"><KeyRound size={20} /></div>
          <div className="rl-eyebrow">CareBridge · Secure access</div>
          <h1>{meta.title.replace(" Login", "")}</h1>
          <p>{meta.subtitle}</p>
          <div className="rl-checklist">
            <div><span>✓</span><p><strong>Your role, your workspace</strong><small>Sign in to the tools designed for your portal.</small></p></div>
            <div><span>✓</span><p><strong>Protected access</strong><small>Role permissions are checked across the application.</small></p></div>
          </div>
          <div className="rl-welcome-foot"><span className="rl-status-dot" /> CareBridge environment</div>
          <div className="rl-ring rl-ring-one" />
          <div className="rl-ring rl-ring-two" />
        </aside>

        <div className="rl-content">
          <section className="rl-card rl-login-card">
            <div className="rl-card-heading">
              <div className="rl-card-icon"><LogIn size={18} /></div>
              <div><div className="rl-card-kicker">Welcome back</div><h2>Sign in to continue</h2></div>
            </div>
            {error && <div className="alert alert-danger">{error}</div>}
            <form onSubmit={handleSubmit} className="rl-form">
              <div className="rl-field">
                <label className="field-label" htmlFor="login-email">Email address</label>
                <input id="login-email" className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@carebridge.demo" autoComplete="username" />
              </div>
              <div className="rl-field">
                <label className="field-label" htmlFor="login-password">Password</label>
                <input id="login-password" className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" autoComplete="current-password" />
              </div>
              <button className="btn btn-primary rl-submit" type="submit" disabled={submitting}>
                <LogIn size={16} /> {submitting ? "Signing in..." : `Sign in as ${role.replace("_", " ")}`}
              </button>
            </form>
            {role === "patient" && (
              <div className="rl-register">New patient? <Link to="/register/patient">Create and verify your account <span>→</span></Link></div>
            )}
          </section>

          <section className="rl-card rl-demo-card">
            <div className="rl-demo-heading">
              <div className="rl-card-icon is-key"><KeyRound size={17} /></div>
              <div><h3>Demo accounts</h3><p>Choose a profile to fill the sign-in form.</p></div>
              <span className="rl-demo-count">{demoAccounts.length}</span>
            </div>
            <div className="rl-account-list">
              {demoAccounts.length === 0 ? (
                <div className="rl-empty-accounts">No demo accounts are available for this portal right now.</div>
              ) : demoAccounts.map((acc) => (
                <div key={acc.email} className="rl-account">
                  <div className="rl-account-avatar">{acc.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</div>
                  <div className="rl-account-info">
                    <strong>{acc.name}</strong>
                    <small>{acc.hospital}</small>
                    <code className="mono">{acc.email}</code>
                  </div>
                  <button type="button" className="btn btn-outline btn-sm rl-use-account" onClick={() => { setEmail(acc.email); setPassword(acc.password); }}>
                    Use account
                  </button>
                </div>
              ))}
            </div>
            <div className="rl-demo-foot">Passwords are validated by the demo backend for this role.</div>
          </section>
        </div>
      </div>
    </Layout>
  );
}
