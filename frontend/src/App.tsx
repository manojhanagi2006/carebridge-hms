import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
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
    return <div style={{ padding: 32 }}>Checking session...</div>;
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
      <div style={{ padding: 32, maxWidth: 640, margin: "40px auto" }} className="card">
        <h2>Unauthorized Portal Access</h2>
        <p>
          You are currently signed in as <strong>{user.role.replace("_", " ")}</strong>, which cannot open the{" "}
          <strong>{role.replace("_", " ")}</strong> portal.
        </p>
        <a href="/" className="btn btn-primary btn-sm">Return to Role Portal Directory</a>
      </div>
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
