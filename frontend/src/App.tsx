import React from "react";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import { ArrowLeft, LoaderCircle, ShieldAlert } from "lucide-react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { LandingPage } from "./pages/LandingPage";
import { RoleLoginPage } from "./pages/RoleLoginPage";
import { PatientRegisterPage } from "./pages/PatientRegisterPage";
import { PatientDashboard } from "./pages/PatientDashboard";
import { JuniorDashboard } from "./pages/JuniorDashboard";
import { SeniorDashboard } from "./pages/SeniorDashboard";
import { AdminDashboard } from "./pages/AdminDashboard";
import type { RoleType } from "./types";

function RequireRole({ role, children }: { role: RoleType; children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <main className="route-state-wrap" aria-live="polite">
        <section className="route-state-card route-loading-card">
          <div className="route-state-icon"><LoaderCircle size={21} /></div>
          <div className="route-state-eyebrow">Secure access</div>
          <h1>Checking your session</h1>
          <p>Confirming your account and role before opening the portal.</p>
          <div className="route-progress" aria-hidden="true"><span /></div>
        </section>
      </main>
    );
  }
  if (!user) {
    const loginMap: Record<RoleType, string> = {
      patient: "/login/patient",
      junior_doctor: "/login/junior",
      senior_doctor: "/login/senior",
      admin: "/login/admin",
    };
    return <Navigate to={loginMap[role]} replace />;
  }
  if (user.role !== role) {
    return (
      <main className="route-state-wrap">
        <section className="route-state-card route-denied-card">
          <div className="route-state-icon is-warning"><ShieldAlert size={21} /></div>
          <div className="route-state-eyebrow">Portal access</div>
          <h1>This account is for another portal</h1>
          <p>
            You’re signed in as <strong>{user.role.replace("_", " ")}</strong>. That account can’t open the{" "}
            <strong>{role.replace("_", " ")}</strong> portal.
          </p>
          <div className="route-role-summary">
            <div><span>Current account</span><strong>{user.role.replace("_", " ")}</strong></div>
            <span className="route-role-arrow">→</span>
            <div><span>Requested portal</span><strong>{role.replace("_", " ")}</strong></div>
          </div>
          <Link to="/" className="btn btn-primary route-return"><ArrowLeft size={15} /> Return to portal directory</Link>
        </section>
      </main>
    );
  }
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/register/patient" element={<PatientRegisterPage />} />
          <Route path="/login/patient" element={<RoleLoginPage role="patient" />} />
          <Route path="/login/junior" element={<RoleLoginPage role="junior_doctor" />} />
          <Route path="/login/senior" element={<RoleLoginPage role="senior_doctor" />} />
          <Route path="/login/admin" element={<RoleLoginPage role="admin" />} />

          <Route
            path="/patient"
            element={
              <RequireRole role="patient">
                <PatientDashboard />
              </RequireRole>
            }
          />
          <Route
            path="/junior"
            element={
              <RequireRole role="junior_doctor">
                <JuniorDashboard />
              </RequireRole>
            }
          />
          <Route
            path="/senior"
            element={
              <RequireRole role="senior_doctor">
                <SeniorDashboard />
              </RequireRole>
            }
          />
          <Route
            path="/admin"
            element={
              <RequireRole role="admin">
                <AdminDashboard />
              </RequireRole>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
