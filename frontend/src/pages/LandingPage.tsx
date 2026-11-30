import { Link } from "react-router-dom";
import { ArrowRight, Building2, ShieldCheck, Stethoscope, UserCheck, UserPlus, Users } from "lucide-react";
import { Layout } from "../components/Layout";

type PortalAction = {
  label: string;
  to: string;
  style: "primary" | "secondary";
  icon?: typeof UserPlus;
};

type Portal = {
  title: string;
  description: string;
  icon: typeof Users;
  tone: "teal" | "blue" | "green" | "purple";
  actions: PortalAction[];
};

const portals: Portal[] = [
  {
    title: "Patient Portal",
    description: "View your health profile, reports, care history, consent settings, and medication reminders.",
    icon: Users,
    tone: "teal",
    actions: [
      { label: "Patient login", to: "/login/patient", style: "primary" },
      { label: "Create account", to: "/register/patient", style: "secondary", icon: UserPlus },
    ],
  },
  {
    title: "Junior Doctor",
    description: "Look up patients, record triage and encounters, prepare notes, and send cases for review.",
    icon: Stethoscope,
    tone: "blue",
    actions: [{ label: "Junior doctor login", to: "/login/junior", style: "primary" }],
  },
  {
    title: "Senior Doctor",
    description: "Review cases, verify source records, request updates, and approve clinician-entered plans.",
    icon: UserCheck,
    tone: "green",
    actions: [{ label: "Senior doctor login", to: "/login/senior", style: "primary" }],
  },
  {
    title: "Administrator",
    description: "Manage hospital settings, review access activity, and inspect audit records.",
    icon: Building2,
    tone: "purple",
    actions: [{ label: "Administrator login", to: "/login/admin", style: "primary" }],
  },
];

export function LandingPage() {
  return (
    <Layout title="Care Portal" subtitle="Patient and clinical services">
      <div className="landing-page">
        <section className="landing-hero">
          <div className="landing-hero-copy">
            <span className="landing-eyebrow">CAREBRIDGE HOSPITAL MANAGEMENT</span>
            <h1>Connected care starts here.</h1>
            <p>Choose a secure portal to manage patient care, clinical reviews, or hospital operations.</p>
          </div>
          <div className="landing-hero-mark" aria-hidden="true">
            <ShieldCheck size={38} strokeWidth={1.7} />
          </div>
        </section>

        <section aria-labelledby="portal-heading">
          <div className="portal-section-heading">
            <div>
              <h2 id="portal-heading">Choose your portal</h2>
              <p>Select the option that matches your role.</p>
            </div>
          </div>

          <div className="portal-grid">
            {portals.map(({ title, description, icon: Icon, tone, actions }) => (
              <article className={`portal-card portal-${tone}`} key={title}>
                <div className="portal-card-heading">
                  <span className="portal-icon"><Icon size={22} strokeWidth={1.8} /></span>
                  <span className="portal-role-label">{title === "Patient Portal" ? "PATIENTS" : title.includes("Doctor") ? "CLINICAL TEAM" : "OPERATIONS"}</span>
                </div>
                <h3>{title}</h3>
                <p>{description}</p>
                <div className="portal-actions">
                  {actions.map(({ label, to, style, icon: ActionIcon }) => (
                    <Link className={`portal-link portal-link-${style}`} to={to} key={to}>
                      {ActionIcon && <ActionIcon size={16} />}
                      {label}
                      {style === "primary" && <ArrowRight size={16} />}
                    </Link>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>

        <div className="landing-safety-note">
          <ShieldCheck size={18} />
          <p><strong>Clinician-led care:</strong> AI assists with explanations and drafts. Doctors review and approve all clinical plans.</p>
        </div>
      </div>
    </Layout>
  );
}
