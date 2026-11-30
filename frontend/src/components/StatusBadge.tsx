import { AlertTriangle, CheckCircle2, Clock, FileCheck2, ShieldAlert, Sparkles } from "lucide-react";

export function StatusBadge({ status }: { status: string }) {
  const s = (status || "").toLowerCase();
  if (s === "ai_draft" || s === "ai_proposed") {
    return (
      <span className="badge badge-ai">
        <Sparkles size={12} /> AI draft
      </span>
    );
  }
  if (s === "needs_review" || s === "pending_senior_review" || s === "triage_in_progress") {
    const label =
      s === "pending_senior_review"
        ? "Needs senior review"
        : s === "triage_in_progress"
        ? "Needs review (Triage)"
        : "Needs review";
    return (
      <span className="badge badge-review">
        <Clock size={12} /> {label}
      </span>
    );
  }
  if (s === "more_info_requested" || s === "needs_correction") {
    return (
      <span className="badge badge-danger">
        <AlertTriangle size={12} /> {s === "more_info_requested" ? "More info requested" : "Needs correction"}
      </span>
    );
  }
  if (s === "escalated_on_call") {
    return (
      <span className="badge badge-danger">
        <ShieldAlert size={12} /> Escalated On-Call
      </span>
    );
  }
  if (s === "confirmed" || s === "corrected" || s === "active_signed") {
    return (
      <span className="badge badge-confirmed">
        <FileCheck2 size={12} /> {s === "corrected" ? "Confirmed (Corrected)" : "Confirmed"}
      </span>
    );
  }
  if (s === "signed_by_senior" || s === "approved" || s === "completed") {
    const label =
      s === "completed" ? "Signed & Completed" : "Signed by senior doctor";
    return (
      <span className="badge badge-signed">
        <CheckCircle2 size={12} /> {label}
      </span>
    );
  }
  return <span className="badge badge-neutral">{status}</span>;
}

export function HospitalBadge({ hospitalName, hospitalCode }: { hospitalName?: string | null; hospitalCode?: string | null }) {
  if (!hospitalName) {
    return <span className="badge badge-neutral">Patient Upload</span>;
  }
  const isB = hospitalCode === "HOSP_B" || hospitalName.toLowerCase().includes("riverbend");
  return (
    <span className={`badge ${isB ? "badge-hosp-b" : "badge-hosp-a"}`}>
      {hospitalName}
    </span>
  );
}
