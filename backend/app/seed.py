import json
from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session
from app.config import get_settings
from app.models import (
    AuditEvent,
    ClinicalNote,
    ConsentGrant,
    Document,
    Encounter,
    Hospital,
    MedicationReminder,
    Patient,
    Prescription,
    ReportClassification,
    TreatmentPlan,
    User,
)
from app.security import generate_qr_token, hash_password
from app.services.document_processor import sha256_bytes
from app.services.pdf_builder import create_sample_clinical_pdf


def _dt(days_ago: int = 0, hours_ago: int = 0) -> datetime:
    return datetime.now(timezone.utc) - timedelta(days=days_ago, hours=hours_ago)


def seed_database(db: Session) -> None:
    """Populate fictional hospitals, demo users, patients, documents, encounters, and signed plans if DB is empty."""
    if db.query(Hospital).count() > 0:
        return

    settings = get_settings()
    upload_root = settings.upload_path

    # 1. Two Simulated Hospitals
    hosp_a = Hospital(
        id="hosp-a-northstar",
        code="HOSP_A",
        name="Northstar General Hospital",
        city="Bengaluru (Simulated)",
        emergency_phone="+91-80-5550-0101",
        emergency_protocol_summary=(
            "ED Triage Protocol A1: Record vital signs within 5 minutes, verify allergies, "
            "stabilize airway/breathing/circulation, upload prior reports, submit junior assessment to senior on duty. "
            "If senior is unavailable, escalate immediately to On-Call Senior Consultant or Regional Transfer Desk."
        ),
        on_call_policy="On-Call Senior Escalation Desk responds within 10 minutes; transfer protocol activates if unstable.",
        required_doc_checklist_json=json.dumps([
            "Initial Vitals & Triage Sheet",
            "Recent Lab Report (CBC / Metabolic Panel)",
            "ECG or Diagnostic Imaging Report",
            "Current Medication & Allergy Summary",
        ]),
    )
    hosp_b = Hospital(
        id="hosp-b-riverbend",
        code="HOSP_B",
        name="Riverbend Medical Center",
        city="Mysuru (Simulated)",
        emergency_phone="+91-80-5550-0202",
        emergency_protocol_summary=(
            "ED Triage Protocol B2: Scan Health ID or secure QR token, verify cross-hospital consent or log emergency override, "
            "review prior external signed plans without overwriting them, record new hospital encounter, escalate to senior consultant."
        ),
        on_call_policy="Cross-Campus On-Call Senior Physician notified via Riverbend ED Hotline; ICU transfer available.",
        required_doc_checklist_json=json.dumps([
            "Initial Vitals & Triage Sheet",
            "Recent Lab Report (CBC / Metabolic Panel)",
            "Prior Hospital Discharge or Signed Plan",
            "ECG or Diagnostic Imaging Report",
        ]),
    )
    db.add_all([hosp_a, hosp_b])
    db.flush()

    # 2. Demo Users (Patients, Junior Doctors, Senior Doctors, Admins across Hospital A & B)
    u_aarav = User(
        id="user-patient-aarav",
        email="aarav.patient@carebridge.demo",
        password_hash=hash_password("DemoPatient#123"),
        full_name="Aarav Mehta",
        role="patient",
        hospital_id=None,
        is_demo_account=True,
    )
    u_priya = User(
        id="user-patient-priya",
        email="priya.patient@carebridge.demo",
        password_hash=hash_password("DemoPatient#123"),
        full_name="Priya Nair",
        role="patient",
        hospital_id=None,
        is_demo_account=True,
    )

    u_junior_a = User(
        id="user-junior-a",
        email="junior.a@carebridge.demo",
        password_hash=hash_password("DemoStaff#123"),
        full_name="Dr. Rohan Verma",
        role="junior_doctor",
        hospital_id=hosp_a.id,
        specialty="Emergency Medicine Resident",
        staff_badge_id="NGH-JR-104",
        is_available=True,
        is_demo_account=True,
    )
    u_senior_a = User(
        id="user-senior-a",
        email="senior.a@carebridge.demo",
        password_hash=hash_password("DemoStaff#123"),
        full_name="Dr. Kavya Rao",
        role="senior_doctor",
        hospital_id=hosp_a.id,
        specialty="Senior Consultant, Emergency & Internal Medicine",
        staff_badge_id="NGH-SR-012",
        is_available=True,
        is_on_call=True,
        is_demo_account=True,
    )
    u_admin_a = User(
        id="user-admin-a",
        email="admin.a@carebridge.demo",
        password_hash=hash_password("DemoAdmin#123"),
        full_name="Sanjay Kulkarni",
        role="admin",
        hospital_id=hosp_a.id,
        specialty="Hospital Operations & Access Governance",
        staff_badge_id="NGH-ADM-01",
        is_demo_account=True,
    )

    u_junior_b = User(
        id="user-junior-b",
        email="junior.b@carebridge.demo",
        password_hash=hash_password("DemoStaff#123"),
        full_name="Dr. Ananya Menon",
        role="junior_doctor",
        hospital_id=hosp_b.id,
        specialty="Emergency Medicine Resident",
        staff_badge_id="RMC-JR-209",
        is_available=True,
        is_demo_account=True,
    )
    u_senior_b = User(
        id="user-senior-b",
        email="senior.b@carebridge.demo",
        password_hash=hash_password("DemoStaff#123"),
        full_name="Dr. Vikram Desai",
        role="senior_doctor",
        hospital_id=hosp_b.id,
        specialty="Senior Consultant, Acute Care & Cardiology",
        staff_badge_id="RMC-SR-008",
        is_available=True,
        is_on_call=True,
        is_demo_account=True,
    )
    u_admin_b = User(
        id="user-admin-b",
        email="admin.b@carebridge.demo",
        password_hash=hash_password("DemoAdmin#123"),
        full_name="Neha Sharma",
        role="admin",
        hospital_id=hosp_b.id,
        specialty="Hospital Operations & Access Governance",
        staff_badge_id="RMC-ADM-02",
        is_demo_account=True,
    )
    db.add_all([u_aarav, u_priya, u_junior_a, u_senior_a, u_admin_a, u_junior_b, u_senior_b, u_admin_b])
    db.flush()

    # 3. Patients (Health ID + Opaque QR Token)
    p_aarav = Patient(
        id="pat-aarav-mehta",
        user_id=u_aarav.id,
        health_id="CB-HID-20419",
        qr_token="cbqr_aarav_demo_9f8e7d6c5b4a",
        consent_passcode="4821",
        full_name="Aarav Mehta",
        date_of_birth="1984-06-14",
        sex="Male",
        blood_group="O+",
        phone="+91-98801-00419",
        emergency_contact="Meera Mehta (Spouse) +91-98801-00420",
        allergies_json=json.dumps(["Penicillin (rash)", "Sulfonamides"]),
        chronic_conditions_json=json.dumps(["Essential Hypertension", "Mild Hyperlipidemia"]),
        identity_verified=True,
        verification_method="demo_otp_verified",
        primary_hospital_id=hosp_a.id,
        created_at=_dt(days_ago=45),
    )
    p_priya = Patient(
        id="pat-priya-nair",
        user_id=u_priya.id,
        health_id="CB-HID-30842",
        qr_token="cbqr_priya_demo_3a2b1c4d5e6f",
        consent_passcode="7392",
        full_name="Priya Nair",
        date_of_birth="1992-11-03",
        sex="Female",
        blood_group="A+",
        phone="+91-98802-00842",
        emergency_contact="Karthik Nair (Brother) +91-98802-00843",
        allergies_json=json.dumps(["Ibuprofen / NSAIDs (bronchospasm)"]),
        chronic_conditions_json=json.dumps(["Mild Persistent Asthma"]),
        identity_verified=True,
        verification_method="demo_otp_verified",
        primary_hospital_id=hosp_a.id,
        created_at=_dt(days_ago=60),
    )
    db.add_all([p_aarav, p_priya])
    db.flush()

    # 4. Consent Grants
    # Aarav consents to Hospital A ONLY initially (ideal to demo Hospital B consent gate / emergency override!)
    g_aarav_a = ConsentGrant(
        id="grant-aarav-hosp-a",
        patient_id=p_aarav.id,
        hospital_id=hosp_a.id,
        granted_by_user_id=u_aarav.id,
        grant_type="standard_consent",
        status="active",
        reason="Primary hospital registration consent",
        authorized_by_role="patient",
        created_at=_dt(days_ago=45),
    )
    # Priya consents to BOTH Hospital A and Hospital B (ideal to demo pre-authorized cross-hospital care!)
    g_priya_a = ConsentGrant(
        id="grant-priya-hosp-a",
        patient_id=p_priya.id,
        hospital_id=hosp_a.id,
        granted_by_user_id=u_priya.id,
        grant_type="standard_consent",
        status="active",
        reason="Primary hospital registration consent",
        authorized_by_role="patient",
        created_at=_dt(days_ago=60),
    )
    g_priya_b = ConsentGrant(
        id="grant-priya-hosp-b",
        patient_id=p_priya.id,
        hospital_id=hosp_b.id,
        granted_by_user_id=u_priya.id,
        grant_type="cross_hospital_consent",
        status="active",
        reason="Patient authorized cross-hospital sharing with Riverbend Medical Center",
        authorized_by_role="patient",
        created_at=_dt(days_ago=10),
    )
    db.add_all([g_aarav_a, g_priya_a, g_priya_b])
    db.flush()

    # 5. Historical Encounters & Signed Treatment Plans at Hospital A
    enc_aarav_hist = Encounter(
        id="enc-aarav-hospa-01",
        patient_id=p_aarav.id,
        hospital_id=hosp_a.id,
        created_by_junior_id=u_junior_a.id,
        assigned_senior_id=u_senior_a.id,
        encounter_type="emergency",
        status="approved",
        triage_level="Urgent",
        chief_complaint="Morning occipital headache and elevated home blood pressure (168/102 mmHg)",
        triage_vitals_json=json.dumps({
            "BP": "166/100 mmHg",
            "HR": "86 bpm",
            "SpO2": "98%",
            "Temp": "36.8 C",
            "RR": "18 /min",
        }),
        initial_assessment="Alert, oriented x3. No focal neurological deficits. Reports skipping blood pressure medication for 4 days while traveling.",
        protocol_actions_json=json.dumps([
            "Recorded baseline vitals within 5 minutes",
            "Verified Penicillin & Sulfonamide allergies",
            "Rested patient in quiet triage bay and obtained 12-lead ECG",
        ]),
        arrival_at=_dt(days_ago=14, hours_ago=4),
        submitted_at=_dt(days_ago=14, hours_ago=3),
        approved_at=_dt(days_ago=14, hours_ago=2),
        created_at=_dt(days_ago=14, hours_ago=4),
    )

    # Aarav current follow-up case in more_info_requested so Junior Doctor sees Senior Feedback flow
    enc_aarav_moreinfo = Encounter(
        id="enc-aarav-hospa-02",
        patient_id=p_aarav.id,
        hospital_id=hosp_a.id,
        created_by_junior_id=u_junior_a.id,
        assigned_senior_id=u_senior_a.id,
        encounter_type="emergency",
        status="more_info_requested",
        triage_level="Urgent",
        chief_complaint="Brief lightheadedness upon standing after morning dose",
        triage_vitals_json=json.dumps({
            "BP": "112/72 mmHg (seated)",
            "HR": "88 bpm",
            "SpO2": "99%",
            "Temp": "36.7 C",
            "RR": "16 /min",
        }),
        initial_assessment="Mild postural dizziness without syncope or chest pain. Seated BP lower than prior baseline.",
        protocol_actions_json=json.dumps([
            "Recorded seated triage vitals",
            "Fall-risk precautions applied",
        ]),
        senior_feedback="Please record lying-to-standing orthostatic blood pressure readings and upload repeat 12-lead ECG tracing before final plan approval.",
        arrival_at=_dt(hours_ago=6),
        submitted_at=_dt(hours_ago=5),
        created_at=_dt(hours_ago=6),
    )

    # Priya historical completed encounter
    enc_priya_hist = Encounter(
        id="enc-priya-hospa-01",
        patient_id=p_priya.id,
        hospital_id=hosp_a.id,
        created_by_junior_id=u_junior_a.id,
        assigned_senior_id=u_senior_a.id,
        encounter_type="outpatient",
        status="approved",
        triage_level="Standard",
        chief_complaint="Persistent dry cough and mild nocturnal wheeze for 5 days",
        triage_vitals_json=json.dumps({
            "BP": "116/74 mmHg",
            "HR": "82 bpm",
            "SpO2": "97%",
            "Temp": "37.1 C",
            "RR": "18 /min",
        }),
        initial_assessment="Bilateral mild expiratory wheeze; peak flow 82% personal best. Confirmed NSAID/Ibuprofen allergy.",
        protocol_actions_json=json.dumps([
            "Checked SpO2 and peak expiratory flow",
            "Verified NSAID allergy warning",
        ]),
        arrival_at=_dt(days_ago=30),
        submitted_at=_dt(days_ago=30),
        approved_at=_dt(days_ago=30),
        created_at=_dt(days_ago=30),
    )

    # Priya active emergency encounter waiting for Senior Doctor review at Hospital A!
    enc_priya_pending = Encounter(
        id="enc-priya-hospa-02",
        patient_id=p_priya.id,
        hospital_id=hosp_a.id,
        created_by_junior_id=u_junior_a.id,
        assigned_senior_id=u_senior_a.id,
        encounter_type="emergency",
        status="pending_senior_review",
        triage_level="Urgent",
        chief_complaint="Acute shortness of breath and audible wheezing triggered by dust exposure",
        triage_vitals_json=json.dumps({
            "BP": "124/78 mmHg",
            "HR": "106 bpm",
            "SpO2": "93%",
            "Temp": "37.0 C",
            "RR": "24 /min",
        }),
        initial_assessment=(
            "Patient speaks in full sentences with audible bilateral wheezes. Initiated humidified O2 per ED protocol A1 "
            "and nebulized bronchodilator support as ordered by protocol checklist. Needs senior plan sign-off."
        ),
        protocol_actions_json=json.dumps([
            "Recorded baseline vitals within 5 minutes",
            "Verified Ibuprofen/NSAID allergy",
            "Initiated pulse oximetry monitoring & ED airway comfort protocol",
        ]),
        arrival_at=_dt(hours_ago=2),
        submitted_at=_dt(hours_ago=1),
        created_at=_dt(hours_ago=2),
    )

    db.add_all([enc_aarav_hist, enc_aarav_moreinfo, enc_priya_hist, enc_priya_pending])
    db.flush()

    # 6. Clinical Notes (distinguishing AI Draft vs Confirmed vs Signed)
    n_aarav_hist = ClinicalNote(
        id="note-aarav-01",
        encounter_id=enc_aarav_hist.id,
        patient_id=p_aarav.id,
        hospital_id=hosp_a.id,
        author_id=u_junior_a.id,
        author_role="junior_doctor",
        note_type="junior_reviewed",
        title="Emergency Assessment Note (Clinician Reviewed)",
        content=(
            "S: 42M with hypertension presents with morning occipital headache after 4 days of missed antihypertensive doses.\n"
            "O: BP 166/100 mmHg, HR 86 bpm, SpO2 98%, afebrile. Neuro exam intact.\n"
            "A/P: Symptomatic elevated blood pressure without acute end-organ red flags on initial exam. Submitted for senior review."
        ),
        is_ai_generated=True,
        ai_provider_mode="deterministic_demo",
        status="signed_by_senior",
        source_references_json=json.dumps([
            {"source_type": "encounter", "source_id": enc_aarav_hist.id, "title": "ED Triage Vitals", "date": _dt(days_ago=14).strftime("%Y-%m-%d")}
        ]),
        created_at=_dt(days_ago=14, hours_ago=3),
    )
    n_priya_pending_ai = ClinicalNote(
        id="note-priya-02-draft",
        encounter_id=enc_priya_pending.id,
        patient_id=p_priya.id,
        hospital_id=hosp_a.id,
        author_id=u_junior_a.id,
        author_role="junior_doctor",
        note_type="junior_reviewed",
        title="Emergency Triage Note (Junior Reviewed)",
        content=(
            "S: 34F with known mild asthma arrived with acute wheezing and dyspnea post dust exposure.\n"
            "O: BP 124/78 mmHg, HR 106 bpm, RR 24/min, SpO2 93% on room air. Bilateral wheezing.\n"
            "A/P: Acute asthma exacerbation, moderate. Avoid NSAIDs (documented Ibuprofen allergy). Escalated for Senior treatment plan approval."
        ),
        is_ai_generated=True,
        ai_provider_mode="deterministic_demo",
        status="confirmed",
        source_references_json=json.dumps([
            {"source_type": "encounter", "source_id": enc_priya_pending.id, "title": "ED Vitals & Initial Assessment", "date": _dt(hours_ago=2).strftime("%Y-%m-%d")}
        ]),
        missing_info_checklist_json=json.dumps([
            {"item": "Peak Expiratory Flow Rate (PEFR) reading post-nebulizer", "status": "suggested_missing", "note": "Suggested documentation item — not a clinical fact."},
            {"item": "Repeat SpO2 reading after supplemental oxygen", "status": "suggested_missing", "note": "Helps track response prior to senior review."},
        ]),
        created_at=_dt(hours_ago=1),
    )
    db.add_all([n_aarav_hist, n_priya_pending_ai])
    db.flush()

    # 7. Signed Treatment Plans & Prescriptions & Medication Reminders
    tp_aarav = TreatmentPlan(
        id="tp-aarav-01",
        encounter_id=enc_aarav_hist.id,
        patient_id=p_aarav.id,
        hospital_id=hosp_a.id,
        authored_by_senior_id=u_senior_a.id,
        diagnosis_impression="Essential hypertension flare secondary to temporary medication interruption; lipid follow-up.",
        clinical_plan=(
            "1. Resume daily antihypertensive therapy and continue lipid-lowering regimen.\n"
            "2. Low-sodium diet counseling and twice-daily home blood pressure log.\n"
            "3. Seek immediate emergency care for severe headache, chest pain, or visual disturbance."
        ),
        monitoring_instructions="Recheck seated blood pressure in 1 hour prior to discharge; home BP log twice daily for 14 days.",
        follow_up_instructions="Outpatient internal medicine follow-up in 7 days with home BP chart.",
        status="signed_by_senior",
        senior_signature_name="Dr. Kavya Rao (NGH-SR-012)",
        signed_at=_dt(days_ago=14, hours_ago=2),
        created_at=_dt(days_ago=14, hours_ago=2),
    )
    tp_priya = TreatmentPlan(
        id="tp-priya-01",
        encounter_id=enc_priya_hist.id,
        patient_id=p_priya.id,
        hospital_id=hosp_a.id,
        authored_by_senior_id=u_senior_a.id,
        diagnosis_impression="Mild persistent asthma flare; strict NSAID avoidance confirmed.",
        clinical_plan="Maintain controller inhaler adherence, spacer technique review, and trigger avoidance.",
        monitoring_instructions="Track rescue inhaler usage frequency.",
        follow_up_instructions="Pulmonology review in 4 weeks or earlier if SpO2 < 94%.",
        status="signed_by_senior",
        senior_signature_name="Dr. Kavya Rao (NGH-SR-012)",
        signed_at=_dt(days_ago=30),
        created_at=_dt(days_ago=30),
    )
    db.add_all([tp_aarav, tp_priya])
    db.flush()

    rx_aarav_1 = Prescription(
        id="rx-aarav-01",
        encounter_id=enc_aarav_hist.id,
        treatment_plan_id=tp_aarav.id,
        patient_id=p_aarav.id,
        hospital_id=hosp_a.id,
        prescribed_by_senior_id=u_senior_a.id,
        medication_name="Amlodipine",
        dosage="5 mg",
        frequency="Once daily (Morning)",
        route="Oral",
        duration_days=30,
        instructions="Take after breakfast with water. Do not skip doses abruptly.",
        schedule_times_json=json.dumps(["08:00 AM"]),
        status="active_signed",
        signed_at=_dt(days_ago=14, hours_ago=2),
    )
    rx_aarav_2 = Prescription(
        id="rx-aarav-02",
        encounter_id=enc_aarav_hist.id,
        treatment_plan_id=tp_aarav.id,
        patient_id=p_aarav.id,
        hospital_id=hosp_a.id,
        prescribed_by_senior_id=u_senior_a.id,
        medication_name="Atorvastatin",
        dosage="20 mg",
        frequency="Once daily (Bedtime)",
        route="Oral",
        duration_days=30,
        instructions="Take at night before sleep.",
        schedule_times_json=json.dumps(["09:30 PM"]),
        status="active_signed",
        signed_at=_dt(days_ago=14, hours_ago=2),
    )
    rx_priya_1 = Prescription(
        id="rx-priya-01",
        encounter_id=enc_priya_hist.id,
        treatment_plan_id=tp_priya.id,
        patient_id=p_priya.id,
        hospital_id=hosp_a.id,
        prescribed_by_senior_id=u_senior_a.id,
        medication_name="Budesonide/Formoterol Inhaler",
        dosage="200/6 mcg (1 puff)",
        frequency="Twice daily",
        route="Inhalation",
        duration_days=30,
        instructions="Rinse mouth after inhalation.",
        schedule_times_json=json.dumps(["08:00 AM", "08:00 PM"]),
        status="active_signed",
        signed_at=_dt(days_ago=30),
    )
    db.add_all([rx_aarav_1, rx_aarav_2, rx_priya_1])
    db.flush()

    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    reminders = [
        MedicationReminder(
            id="rem-aarav-1",
            prescription_id=rx_aarav_1.id,
            patient_id=p_aarav.id,
            schedule_time_label="08:00 AM",
            scheduled_date=today_str,
            status="taken",
            last_acknowledged_at=_dt(hours_ago=3),
            patient_note="Taken after breakfast",
        ),
        MedicationReminder(
            id="rem-aarav-2",
            prescription_id=rx_aarav_2.id,
            patient_id=p_aarav.id,
            schedule_time_label="09:30 PM",
            scheduled_date=today_str,
            status="upcoming",
        ),
        MedicationReminder(
            id="rem-priya-1",
            prescription_id=rx_priya_1.id,
            patient_id=p_priya.id,
            schedule_time_label="08:00 AM",
            scheduled_date=today_str,
            status="taken",
            last_acknowledged_at=_dt(hours_ago=2),
        ),
        MedicationReminder(
            id="rem-priya-2",
            prescription_id=rx_priya_1.id,
            patient_id=p_priya.id,
            schedule_time_label="08:00 PM",
            scheduled_date=today_str,
            status="upcoming",
        ),
    ]
    db.add_all(reminders)
    db.flush()

    # 8. Real Sample PDF Documents stored privately under storage/uploads/
    doc1_rel = f"{p_aarav.id}/aarav_lipid_cbc_lab_report.pdf"
    doc1_lines = [
        "Hospital: Northstar General Hospital (Hospital A) - Clinical Laboratory",
        "Patient: Aarav Mehta | Health ID: CB-HID-20419 | Report Date: 2026-11-13",
        "Test Panel: Complete Blood Count (CBC) & Fasting Lipid Profile",
        "Hemoglobin: 14.2 g/dL (Reference Range: 13.5 - 17.5 g/dL)",
        "WBC Count: 7,400 /uL (Reference Range: 4,000 - 11,000 /uL)",
        "Platelets: 245,000 /uL (Reference Range: 150,000 - 450,000 /uL)",
        "Total Cholesterol: 224 mg/dL (Borderline High; Ref < 200 mg/dL)",
        "LDL Cholesterol: 148 mg/dL (Elevated; Target < 100 mg/dL)",
        "HDL Cholesterol: 44 mg/dL (Reference >= 40 mg/dL)",
        "Serum Creatinine: 0.94 mg/dL (Normal; Ref 0.7 - 1.3 mg/dL)",
        "Laboratory Impression: Mildly elevated LDL cholesterol; renal function normal.",
    ]
    doc1_path = upload_root / doc1_rel
    doc1_size = create_sample_clinical_pdf(doc1_path, "Northstar General Hospital — Laboratory Report", doc1_lines)
    doc1_bytes = doc1_path.read_bytes()

    doc2_rel = f"{p_aarav.id}/aarav_prior_clinic_discharge.pdf"
    doc2_lines = [
        "Document: Patient Uploaded Clinic Discharge Summary",
        "Patient: Aarav Mehta | Health ID: CB-HID-20419 | Date: 2026-10-18",
        "Diagnosis Summary: Uncomplicated Hypertension Review",
        "Allergies Noted: Penicillin (maculopapular rash), Sulfonamides",
        "Medication History: Amlodipine 5 mg once daily; Atorvastatin 20 mg bedtime",
        "Follow-up Advice: Monitor home blood pressure twice weekly.",
    ]
    doc2_path = upload_root / doc2_rel
    doc2_size = create_sample_clinical_pdf(doc2_path, "Prior Outpatient Clinic Summary", doc2_lines)
    doc2_bytes = doc2_path.read_bytes()

    doc3_rel = f"{p_priya.id}/priya_spirometry_chest_note.pdf"
    doc3_lines = [
        "Hospital: Northstar General Hospital (Hospital A) - Pulmonary Diagnostics",
        "Patient: Priya Nair | Health ID: CB-HID-30842 | Date: 2026-10-28",
        "Study: Chest Radiograph & Baseline Spirometry Summary",
        "Findings: Lung fields clear, no focal consolidation or pneumothorax.",
        "Impression: Mild reversible airway obstruction consistent with mild asthma.",
        "Allergy Alert: Documented bronchospasm with Ibuprofen / NSAIDs.",
    ]
    doc3_path = upload_root / doc3_rel
    doc3_size = create_sample_clinical_pdf(doc3_path, "Northstar General Hospital — Pulmonary & Imaging Report", doc3_lines)
    doc3_bytes = doc3_path.read_bytes()

    d1 = Document(
        id="doc-aarav-lab-01",
        patient_id=p_aarav.id,
        encounter_id=enc_aarav_hist.id,
        hospital_id=hosp_a.id,
        uploaded_by_user_id=u_junior_a.id,
        source_origin="staff_upload",
        title="CBC & Fasting Lipid Panel (Hospital A)",
        original_filename="aarav_lipid_cbc_lab_report.pdf",
        stored_rel_path=doc1_rel,
        mime_type="application/pdf",
        file_size=doc1_size,
        sha256_hash=sha256_bytes(doc1_bytes),
        ocr_status="text_extracted",
        ocr_confidence=0.96,
        ocr_provider="pypdf_text_extractor",
        extracted_text="\n".join(doc1_lines),
        extracted_fields_json=json.dumps({
            "Hemoglobin": "14.2 g/dL",
            "LDL Cholesterol": "148 mg/dL (Elevated)",
            "Serum Creatinine": "0.94 mg/dL (Normal)",
            "Report Date": "2026-11-13",
        }),
        patient_confirmation_status="confirmed",
        uploaded_at=_dt(days_ago=14),
        confirmed_at=_dt(days_ago=14),
    )
    d2 = Document(
        id="doc-aarav-patient-02",
        patient_id=p_aarav.id,
        encounter_id=None,
        hospital_id=None,
        uploaded_by_user_id=u_aarav.id,
        source_origin="patient_upload",
        title="Uploaded Prior Clinic Discharge Summary",
        original_filename="aarav_prior_clinic_discharge.pdf",
        stored_rel_path=doc2_rel,
        mime_type="application/pdf",
        file_size=doc2_size,
        sha256_hash=sha256_bytes(doc2_bytes),
        ocr_status="text_extracted",
        ocr_confidence=0.92,
        ocr_provider="pypdf_text_extractor",
        extracted_text="\n".join(doc2_lines),
        extracted_fields_json=json.dumps({
            "Diagnosis Summary": "Uncomplicated Hypertension Review",
            "Allergies Noted": "Penicillin (maculopapular rash), Sulfonamides",
            "Date": "2026-10-18",
        }),
        patient_confirmation_status="needs_review",
        uploaded_at=_dt(days_ago=2),
    )
    d3 = Document(
        id="doc-priya-img-01",
        patient_id=p_priya.id,
        encounter_id=enc_priya_hist.id,
        hospital_id=hosp_a.id,
        uploaded_by_user_id=u_junior_a.id,
        source_origin="staff_upload",
        title="Chest Radiograph & Spirometry Summary (Hospital A)",
        original_filename="priya_spirometry_chest_note.pdf",
        stored_rel_path=doc3_rel,
        mime_type="application/pdf",
        file_size=doc3_size,
        sha256_hash=sha256_bytes(doc3_bytes),
        ocr_status="text_extracted",
        ocr_confidence=0.95,
        ocr_provider="pypdf_text_extractor",
        extracted_text="\n".join(doc3_lines),
        extracted_fields_json=json.dumps({
            "Findings": "Lung fields clear, no focal consolidation",
            "Allergy Alert": "Ibuprofen / NSAIDs",
            "Date": "2026-10-28",
        }),
        patient_confirmation_status="confirmed",
        uploaded_at=_dt(days_ago=30),
        confirmed_at=_dt(days_ago=30),
    )
    db.add_all([d1, d2, d3])
    db.flush()

    rc1 = ReportClassification(
        id="rc-aarav-01",
        document_id=d1.id,
        proposed_category="lab_report",
        confidence=0.94,
        rationale="Matched laboratory analytes, reference ranges, and lipid panel terms.",
        status="confirmed",
        confirmed_category="lab_report",
        reviewed_by_user_id=u_junior_a.id,
        reviewed_at=_dt(days_ago=14),
    )
    rc2 = ReportClassification(
        id="rc-aarav-02",
        document_id=d2.id,
        proposed_category="discharge_summary",
        confidence=0.84,
        rationale="Matched discharge summary and medication history headings.",
        status="ai_proposed",
    )
    rc3 = ReportClassification(
        id="rc-priya-01",
        document_id=d3.id,
        proposed_category="imaging_report",
        confidence=0.89,
        rationale="Matched chest radiograph and diagnostic imaging findings.",
        status="confirmed",
        confirmed_category="imaging_report",
        reviewed_by_user_id=u_junior_a.id,
        reviewed_at=_dt(days_ago=30),
    )
    db.add_all([rc1, rc2, rc3])

    # 9. Initial Audit Trail Events
    audits = [
        AuditEvent(
            id="aud-seed-01",
            actor_user_id=u_senior_a.id,
            actor_role="senior_doctor",
            actor_hospital_id=hosp_a.id,
            patient_id=p_aarav.id,
            encounter_id=enc_aarav_hist.id,
            action_type="TREATMENT_PLAN_SIGNED",
            target_type="treatment_plan",
            target_id=tp_aarav.id,
            hospital_context=hosp_a.name,
            reason="Signed emergency hypertension management plan and active prescriptions.",
            details_json=json.dumps({"prescriptions_count": 2}),
            created_at=_dt(days_ago=14, hours_ago=2),
        ),
        AuditEvent(
            id="aud-seed-02",
            actor_user_id=u_junior_a.id,
            actor_role="junior_doctor",
            actor_hospital_id=hosp_a.id,
            patient_id=p_priya.id,
            encounter_id=enc_priya_pending.id,
            action_type="ENCOUNTER_SUBMITTED_FOR_REVIEW",
            target_type="encounter",
            target_id=enc_priya_pending.id,
            hospital_context=hosp_a.name,
            reason="Submitted acute asthma emergency case for senior doctor review.",
            details_json=json.dumps({"triage_level": "Urgent"}),
            created_at=_dt(hours_ago=1),
        ),
        AuditEvent(
            id="aud-seed-03",
            actor_user_id=u_priya.id,
            actor_role="patient",
            patient_id=p_priya.id,
            action_type="CROSS_HOSPITAL_CONSENT_GRANTED",
            target_type="consent_grant",
            target_id=g_priya_b.id,
            hospital_context=hosp_b.name,
            reason="Patient authorized cross-hospital record access for Riverbend Medical Center.",
            details_json=json.dumps({"hospital_code": "HOSP_B"}),
            created_at=_dt(days_ago=10),
        ),
    ]
    db.add_all(audits)
    db.commit()
