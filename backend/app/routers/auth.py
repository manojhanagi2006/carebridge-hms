import json
import secrets
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import ConsentGrant, Hospital, Patient, User
from app.schemas import LoginRequest, LoginResponse, PatientRegisterRequest, UserOut
from app.security import (
    create_access_token,
    generate_qr_token,
    get_current_user,
    hash_password,
    verify_password,
)
from app.serializers import serialize_user
from app.services.audit import log_audit_event

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.get("/demo-accounts")
def list_demo_accounts():
    """Return non-production demo credentials for academic prototype evaluation."""
    return {
        "disclaimer": "Fictional demo accounts only — for academic prototype evaluation.",
        "demo_verification_otp": "123456",
        "accounts": [
            {
                "role": "patient",
                "name": "Aarav Mehta (Health ID: CB-HID-20419, Passcode: 4821)",
                "email": "aarav.patient@carebridge.demo",
                "password": "DemoPatient#123",
                "hospital": "Primary: Northstar General (HOSP_A only initially)",
                "login_route": "/login/patient",
            },
            {
                "role": "patient",
                "name": "Priya Nair (Health ID: CB-HID-30842, Passcode: 7392)",
                "email": "priya.patient@carebridge.demo",
                "password": "DemoPatient#123",
                "hospital": "Consented: Hospital A & Hospital B",
                "login_route": "/login/patient",
            },
            {
                "role": "junior_doctor",
                "name": "Dr. Rohan Verma",
                "email": "junior.a@carebridge.demo",
                "password": "DemoStaff#123",
                "hospital": "Northstar General Hospital (Hospital A)",
                "login_route": "/login/junior",
            },
            {
                "role": "senior_doctor",
                "name": "Dr. Kavya Rao",
                "email": "senior.a@carebridge.demo",
                "password": "DemoStaff#123",
                "hospital": "Northstar General Hospital (Hospital A)",
                "login_route": "/login/senior",
            },
            {
                "role": "admin",
                "name": "Sanjay Kulkarni",
                "email": "admin.a@carebridge.demo",
                "password": "DemoAdmin#123",
                "hospital": "Northstar General Hospital (Hospital A)",
                "login_route": "/login/admin",
            },
            {
                "role": "junior_doctor",
                "name": "Dr. Ananya Menon",
                "email": "junior.b@carebridge.demo",
                "password": "DemoStaff#123",
                "hospital": "Riverbend Medical Center (Hospital B)",
                "login_route": "/login/junior",
            },
            {
                "role": "senior_doctor",
                "name": "Dr. Vikram Desai",
                "email": "senior.b@carebridge.demo",
                "password": "DemoStaff#123",
                "hospital": "Riverbend Medical Center (Hospital B)",
                "login_route": "/login/senior",
            },
            {
                "role": "admin",
                "name": "Neha Sharma",
                "email": "admin.b@carebridge.demo",
                "password": "DemoAdmin#123",
                "hospital": "Riverbend Medical Center (Hospital B)",
                "login_route": "/login/admin",
            },
        ],
    }


@router.post("/login", response_model=LoginResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.strip().lower()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated.",
        )
    if payload.expected_role and user.role != payload.expected_role:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This login portal is restricted to '{payload.expected_role}' accounts. Your account role is '{user.role}'.",
        )

    patient_id = user.patient_profile.id if user.patient_profile else None
    patient_health_id = user.patient_profile.health_id if user.patient_profile else None
    token = create_access_token(user, patient_id=patient_id)

    log_audit_event(
        db,
        actor=user,
        action_type="USER_LOGIN",
        target_type="user",
        target_id=user.id,
        patient_id=patient_id,
        hospital_context=user.hospital.name if user.hospital else "Patient Portal",
    )
    db.commit()

    return LoginResponse(
        access_token=token,
        user=serialize_user(user),
        patient_health_id=patient_health_id,
    )


@router.post("/register-patient", response_model=LoginResponse, status_code=status.HTTP_201_CREATED)
def register_patient(payload: PatientRegisterRequest, db: Session = Depends(get_db)):
    if payload.demo_verification_code.strip() != "123456":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Demo identity verification failed. Please enter demo OTP code 123456.",
        )

    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    hospital = db.query(Hospital).filter(Hospital.code == payload.primary_hospital_code).first()
    if not hospital:
        raise HTTPException(status_code=400, detail="Invalid primary hospital code.")

    user = User(
        email=email,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        role="patient",
        hospital_id=None,
        is_demo_account=False,
    )
    db.add(user)
    db.flush()

    while True:
        hid = f"CB-HID-{secrets.randbelow(89999) + 10000}"
        if not db.query(Patient).filter(Patient.health_id == hid).first():
            break

    passcode = f"{secrets.randbelow(8999) + 1000}"
    patient = Patient(
        user_id=user.id,
        health_id=hid,
        qr_token=generate_qr_token(),
        consent_passcode=passcode,
        full_name=payload.full_name.strip(),
        date_of_birth=payload.date_of_birth,
        sex=payload.sex,
        blood_group=payload.blood_group,
        phone=payload.phone,
        emergency_contact=payload.emergency_contact,
        allergies_json=json.dumps(payload.allergies),
        chronic_conditions_json=json.dumps(payload.chronic_conditions),
        identity_verified=True,
        verification_method="demo_otp_verified",
        primary_hospital_id=hospital.id,
    )
    db.add(patient)
    db.flush()

    grant = ConsentGrant(
        patient_id=patient.id,
        hospital_id=hospital.id,
        granted_by_user_id=user.id,
        grant_type="standard_consent",
        status="active",
        reason="Initial patient portal registration consent",
        authorized_by_role="patient",
    )
    db.add(grant)

    log_audit_event(
        db,
        actor=user,
        action_type="PATIENT_REGISTERED",
        target_type="patient",
        target_id=patient.health_id,
        patient_id=patient.id,
        hospital_context=hospital.name,
        reason="Verified demo identity and issued Health ID + opaque QR token.",
    )
    db.commit()
    db.refresh(user)

    token = create_access_token(user, patient_id=patient.id)
    return LoginResponse(
        access_token=token,
        user=serialize_user(user),
        patient_health_id=patient.health_id,
    )


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return serialize_user(current_user)
