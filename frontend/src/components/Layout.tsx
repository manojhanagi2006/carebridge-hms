import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { Activity, LogOut } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { HospitalBadge } from "./StatusBadge";

export function Layout({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/");
  };

  return (
    <div className="app-shell">
      <header className="nav-header">
        <div className="brand-group">
          <Link to="/" className="brand-mark" title="CareBridge HMS Home">
            <Activity size={20} />
          </Link>
          <div>
            <div style={{ fontWeight: 700, fontSize: "1.02rem", color: "#0f172a" }}>
              CareBridge HMS {title ? `— ${title}` : ""}
            </div>
            {subtitle && <div style={{ fontSize: "0.8rem", color: "#475569" }}>{subtitle}</div>}
          </div>
        </div>

        {user && (
          <div className="row-wrap">
            <span className="badge badge-neutral" style={{ textTransform: "capitalize" }}>
              {user.role.replace("_", " ")}
            </span>
            {user.hospital_name && (
              <HospitalBadge hospitalName={user.hospital_name} hospitalCode={user.hospital_code} />
            )}
            <span style={{ fontSize: "0.86rem", fontWeight: 600 }}>{user.full_name}</span>
            <button className="btn btn-outline btn-sm" onClick={handleLogout}>
              <LogOut size={14} /> Sign Out
            </button>
          </div>
        )}
      </header>

      <main className="main-container">{children}</main>
    </div>
  );
}
