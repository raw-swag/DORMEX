import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  User, 
  Phone, 
  MapPin, 
  CheckCircle, 
  AlertCircle, 
  ArrowRight, 
  Calendar,
  Lock,
  LogOut
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';

interface MandatoryOnboardingViewProps {
  onOnboardingCompleted: () => void;
}

export const MandatoryOnboardingView: React.FC<MandatoryOnboardingViewProps> = ({ 
  onOnboardingCompleted,
}) => {
  const { session, logout } = useAuth();
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);
  const [missingFields, setMissingFields] = useState<string[]>([]);
  const [correctionReason, setCorrectionReason] = useState<string | null>(null);

  // Form Fields
  const [studentPhone, setStudentPhone] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState<'MALE' | 'FEMALE' | 'OTHER'>('MALE');

  const [parentName, setParentName] = useState('');
  const [parentRelationship, setParentRelationship] = useState('Father');
  const [parentPhone, setParentPhone] = useState('');

  const [permanentAddress, setPermanentAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('Karnataka');
  const [pincode, setPincode] = useState('');

  const [localGuardianName, setLocalGuardianName] = useState('');
  const [localGuardianRelationship, setLocalGuardianRelationship] = useState('');
  const [localGuardianPhone, setLocalGuardianPhone] = useState('');
  const [localGuardianAddress, setLocalGuardianAddress] = useState('');

  // Hydrate previously persisted details from backend so incomplete or flagged profiles preserve entered fields
  useEffect(() => {
    if (!session?.profileId) return;
    apiFetch(`/api/students/${session.profileId}/onboarding-status`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        if (Array.isArray(data.missingFields)) setMissingFields(data.missingFields);
        if (data.correctionReason) setCorrectionReason(data.correctionReason);
        const s = data.savedProfile;
        if (s) {
          if (s.student_phone) setStudentPhone(s.student_phone);
          if (s.date_of_birth) setDateOfBirth(s.date_of_birth);
          if (s.gender) setGender(s.gender);
          if (s.parent_name) setParentName(s.parent_name);
          if (s.parent_relationship) setParentRelationship(s.parent_relationship);
          if (s.parent_phone) setParentPhone(s.parent_phone);
          if (s.permanent_address) setPermanentAddress(s.permanent_address);
          if (s.city) setCity(s.city);
          if (s.state) setState(s.state);
          if (s.pincode) setPincode(s.pincode);
          if (s.local_guardian_name) setLocalGuardianName(s.local_guardian_name);
          if (s.local_guardian_relationship) setLocalGuardianRelationship(s.local_guardian_relationship);
          if (s.local_guardian_phone) setLocalGuardianPhone(s.local_guardian_phone);
          if (s.local_guardian_address) setLocalGuardianAddress(s.local_guardian_address);
        }
      })
      .catch(() => {});
  }, [session?.profileId]);

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const validateStep1 = () => {
    if (!studentPhone.trim() || !/^[6-9]\d{9}$/.test(studentPhone.trim())) {
      setError('Please enter a valid 10-digit Indian mobile number (starts with 6-9)');
      return false;
    }
    if (!dateOfBirth) {
      setError('Date of birth is required');
      return false;
    }
    setError(null);
    return true;
  };

  const validateStep2 = () => {
    if (!parentName.trim() || parentName.trim().length < 2) {
      setError('Parent / Guardian name is required');
      return false;
    }
    if (!parentPhone.trim() || !/^[6-9]\d{9}$/.test(parentPhone.trim())) {
      setError('Valid 10-digit parent mobile number is required');
      return false;
    }
    setError(null);
    return true;
  };

  const validateStep3 = () => {
    if (!permanentAddress.trim() || permanentAddress.trim().length < 5) {
      setError('Permanent residential address is required (minimum 5 characters)');
      return false;
    }
    if (!city.trim()) {
      setError('City / Town is required');
      return false;
    }
    if (!state.trim()) {
      setError('State is required');
      return false;
    }
    if (!pincode.trim() || !/^\d{6}$/.test(pincode.trim())) {
      setError('Valid 6-digit PIN code is required');
      return false;
    }
    setError(null);
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStep1() || !validateStep2() || !validateStep3()) return;

    if (!session?.profileId) {
      setError('Institutional profile session missing. Please re-login.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await apiFetch(`/api/students/${session.profileId}/mandatory-onboarding`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          student_phone: studentPhone.trim(),
          date_of_birth: dateOfBirth,
          gender,
          parent_name: parentName.trim(),
          parent_relationship: parentRelationship.trim(),
          parent_phone: parentPhone.trim(),
          permanent_address: permanentAddress.trim(),
          city: city.trim(),
          state: state.trim(),
          pincode: pincode.trim(),
          local_guardian_name: localGuardianName.trim() || undefined,
          local_guardian_relationship: localGuardianRelationship.trim() || undefined,
          local_guardian_phone: localGuardianPhone.trim() || undefined,
          local_guardian_address: localGuardianAddress.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit mandatory onboarding information');
      }

      setSuccessMessage('Mandatory verification complete! Redirecting to your residence portal...');
      setTimeout(() => {
        onOnboardingCompleted();
      }, 1500);
    } catch (err: any) {
      setError(err.message || 'Submission failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F6F1] dark:bg-[#0A1626] py-10 px-4 sm:px-6 flex flex-col justify-center items-center font-sans">
      <div className="max-w-2xl w-full bg-white dark:bg-[#111F32] rounded-3xl shadow-xl border border-[#E2E6E8] dark:border-[#293B52] overflow-hidden">
        {/* Institutional Header */}
        <div className="bg-[#203653] p-6 text-white text-center sm:text-left flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1 justify-center sm:justify-start">
              <span className="text-xs font-black uppercase tracking-widest text-[#016A62] bg-[#E7F2ED] px-2.5 py-0.5 rounded-md">
                Institutional Mandate
              </span>
              <span className="text-xs text-[#B7C6D8] font-mono">SIT Tumakuru</span>
            </div>
            <h1 className="text-xl font-bold tracking-tight">Complete Mandatory Residency Profile</h1>
            <p className="text-xs text-[#B7C6D8] mt-1">
              Account: <span className="font-mono font-bold text-white">{session?.studentUsn || session?.collegeId}</span> &bull; {session?.fullName}
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center shrink-0 self-center">
            <ShieldCheck className="w-6 h-6 text-[#63D6C6]" />
          </div>
        </div>

        {/* Institutional Verification Notice & Correction Banner */}
        <div className="bg-[#FAF4E6] dark:bg-[#252219] border-b border-[#E8DFC9] dark:border-[#3E3828] px-6 py-3 space-y-2">
          <div className="flex items-center gap-3">
            <AlertCircle className="w-4 h-4 text-[#9C7A2E] dark:text-[#E4BA50] shrink-0" />
            <p className="text-xs text-[#7A5B14] dark:text-[#E4BA50]">
              Hostel residency allotment requires validated guardian contacts and residential address. Your USN and department are permanently linked.
              {missingFields.length > 0 && ` Missing required fields: ${missingFields.join(', ')}.`}
            </p>
          </div>
          {correctionReason && (
            <div className="p-2.5 rounded-lg bg-[#FDE8E8] dark:bg-[#3D1A1A] border border-[#F8B4B4] text-xs text-[#C93B3B] dark:text-[#F87171]">
              <strong>Correction Requested by Hostel Office:</strong> {correctionReason}
            </div>
          )}
        </div>

        {/* Stepper Tabs */}
        <div className="grid grid-cols-4 border-b border-[#E2E6E8] dark:border-[#293B52] bg-[#F0F4F6] dark:bg-[#0E1A29]">
          {[
            { step: 1, label: 'Personal', icon: User },
            { step: 2, label: 'Guardian', icon: Phone },
            { step: 3, label: 'Address', icon: MapPin },
            { step: 4, label: 'Review', icon: CheckCircle },
          ].map((s) => {
            const Icon = s.icon;
            const active = currentStep === s.step;
            const done = currentStep > s.step;
            return (
              <button
                key={s.step}
                type="button"
                onClick={() => {
                  if (s.step < currentStep) setCurrentStep(s.step as any);
                }}
                className={`py-3 px-2 text-center flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#111F32] text-[#016A62] dark:text-[#63D6C6] font-bold border-b-2 border-[#016A62]'
                    : done
                    ? 'text-[#203653] dark:text-[#E2E6E8]'
                    : 'text-[#91A4BA] opacity-60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="text-xs">{s.label}</span>
              </button>
            );
          })}
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-6">
          {error && (
            <div className="p-4 bg-[#FDE8E8] dark:bg-[#3D1A1A] border border-[#F8B4B4] rounded-2xl flex items-center gap-3 text-xs text-[#C93B3B] dark:text-[#F87171]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successMessage && (
            <div className="p-4 bg-[#E7F2ED] dark:bg-[#0E2F2B] border border-[#A8D5C2] rounded-2xl flex items-center gap-3 text-xs text-[#016A62] dark:text-[#63D6C6] font-bold">
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* STEP 1: Personal Details */}
          {currentStep === 1 && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold text-[#203653] dark:text-[#F1F5F9] pb-2 border-b border-[#E2E6E8] dark:border-[#293B52]">
                1. Student Personal Verification
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] block mb-1">
                    Student Mobile Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="e.g. 9876543210"
                    value={studentPhone}
                    onChange={(e) => setStudentPhone(e.target.value)}
                    maxLength={10}
                    className="w-full text-xs font-mono bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3.5 py-2.5 text-[#203653] dark:text-[#F1F5F9] outline-none focus:border-[#016A62]"
                  />
                  <p className="text-[11px] text-[#627084] mt-1">Used for emergency alerts and room change authorizations.</p>
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] block mb-1">
                    Date of Birth <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3.5 py-2.5 text-[#203653] dark:text-[#F1F5F9] outline-none focus:border-[#016A62]"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] block mb-1">
                  Gender Designation <span className="text-red-500">*</span>
                </label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as any)}
                  className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3.5 py-2.5 text-[#203653] dark:text-[#F1F5F9] outline-none focus:border-[#016A62]"
                >
                  <option value="MALE">Male (Allotted to Boys Hostels e.g. BVB, Diamond Jubilee)</option>
                  <option value="FEMALE">Female (Allotted to Girls Hostels e.g. Ganga, Kaveri)</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>

              <div className="pt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    if (validateStep1()) setCurrentStep(2);
                  }}
                  className="px-5 py-2.5 bg-[#016A62] text-white text-xs font-bold rounded-xl shadow-xs hover:bg-[#01544D] flex items-center gap-1.5 transition-colors"
                >
                  <span>Continue to Guardian Information</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Parent / Guardian Details */}
          {currentStep === 2 && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold text-[#203653] dark:text-[#F1F5F9] pb-2 border-b border-[#E2E6E8] dark:border-[#293B52]">
                2. Mandatory Parent / Guardian Information
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] block mb-1">
                    Parent / Guardian Full Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Ramesh Kumar"
                    value={parentName}
                    onChange={(e) => setParentName(e.target.value)}
                    className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3.5 py-2.5 text-[#203653] dark:text-[#F1F5F9] outline-none focus:border-[#016A62]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] block mb-1">
                    Relationship <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={parentRelationship}
                    onChange={(e) => setParentRelationship(e.target.value)}
                    className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3.5 py-2.5 text-[#203653] dark:text-[#F1F5F9] outline-none focus:border-[#016A62]"
                  >
                    <option value="Father">Father</option>
                    <option value="Mother">Mother</option>
                    <option value="Legal Guardian">Legal Guardian</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] block mb-1">
                  Parent / Guardian Mobile Phone <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  required
                  placeholder="e.g. 9876543210"
                  value={parentPhone}
                  onChange={(e) => setParentPhone(e.target.value)}
                  maxLength={10}
                  className="w-full text-xs font-mono bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3.5 py-2.5 text-[#203653] dark:text-[#F1F5F9] outline-none focus:border-[#016A62]"
                />
              </div>

              <div className="pt-4 flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  className="px-4 py-2 text-xs text-[#627084] hover:underline"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (validateStep2()) setCurrentStep(3);
                  }}
                  className="px-5 py-2.5 bg-[#016A62] text-white text-xs font-bold rounded-xl shadow-xs hover:bg-[#01544D] flex items-center gap-1.5 transition-colors"
                >
                  <span>Continue to Permanent Address</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Permanent Residential Address */}
          {currentStep === 3 && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold text-[#203653] dark:text-[#F1F5F9] pb-2 border-b border-[#E2E6E8] dark:border-[#293B52]">
                3. Permanent Residential Address
              </h2>

              <div>
                <label className="text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] block mb-1">
                  Permanent Street Address <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  placeholder="House / Flat No., Street, Area"
                  value={permanentAddress}
                  onChange={(e) => setPermanentAddress(e.target.value)}
                  className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3.5 py-2.5 text-[#203653] dark:text-[#F1F5F9] outline-none focus:border-[#016A62]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] block mb-1">
                    City / Town <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Tumakuru"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3 py-2 text-[#203653] dark:text-[#F1F5F9] outline-none focus:border-[#016A62]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] block mb-1">
                    State <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Karnataka"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3 py-2 text-[#203653] dark:text-[#F1F5F9] outline-none focus:border-[#016A62]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] block mb-1">
                    PIN Code <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="572103"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value)}
                    maxLength={6}
                    className="w-full text-xs font-mono bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3 py-2 text-[#203653] dark:text-[#F1F5F9] outline-none focus:border-[#016A62]"
                  />
                </div>
              </div>

              {/* Optional Local Guardian */}
              <div className="pt-2">
                <details className="text-xs text-[#627084] dark:text-[#91A4BA] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl p-3 bg-[#FAFBFB] dark:bg-[#0E1A29]">
                  <summary className="font-semibold cursor-pointer text-[#203653] dark:text-[#F1F5F9]">
                    + Optional: Local Guardian (Tumakuru / Bengaluru Area)
                  </summary>
                  <div className="space-y-3 mt-3 pt-3 border-t border-[#E2E6E8] dark:border-[#293B52]">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        placeholder="Local Guardian Name"
                        value={localGuardianName}
                        onChange={(e) => setLocalGuardianName(e.target.value)}
                        className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3 py-2"
                      />
                      <input
                        type="tel"
                        placeholder="Local Guardian Phone"
                        value={localGuardianPhone}
                        onChange={(e) => setLocalGuardianPhone(e.target.value)}
                        maxLength={10}
                        className="w-full text-xs font-mono bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3 py-2"
                      />
                    </div>
                  </div>
                </details>
              </div>

              <div className="pt-4 flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => setCurrentStep(2)}
                  className="px-4 py-2 text-xs text-[#627084] hover:underline"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (validateStep3()) setCurrentStep(4);
                  }}
                  className="px-5 py-2.5 bg-[#016A62] text-white text-xs font-bold rounded-xl shadow-xs hover:bg-[#01544D] flex items-center gap-1.5 transition-colors"
                >
                  <span>Review & Complete Verification</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: Review and Submit */}
          {currentStep === 4 && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold text-[#203653] dark:text-[#F1F5F9] pb-2 border-b border-[#E2E6E8] dark:border-[#293B52]">
                4. Final Institutional Review
              </h2>

              <div className="bg-[#F0F4F6] dark:bg-[#0E1A29] rounded-2xl p-4 text-xs space-y-2 border border-[#E2E6E8] dark:border-[#293B52]">
                <div className="flex justify-between py-1 border-b border-black/5 dark:border-white/5">
                  <span className="text-[#627084]">Student USN:</span>
                  <span className="font-mono font-bold text-[#203653] dark:text-[#F1F5F9]">{session?.studentUsn || session?.collegeId}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-black/5 dark:border-white/5">
                  <span className="text-[#627084]">Student Mobile:</span>
                  <span className="font-mono text-[#203653] dark:text-[#F1F5F9]">{studentPhone}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-black/5 dark:border-white/5">
                  <span className="text-[#627084]">Date of Birth / Gender:</span>
                  <span className="text-[#203653] dark:text-[#F1F5F9]">{dateOfBirth} ({gender})</span>
                </div>
                <div className="flex justify-between py-1 border-b border-black/5 dark:border-white/5">
                  <span className="text-[#627084]">Parent Contact:</span>
                  <span className="text-[#203653] dark:text-[#F1F5F9]">{parentName} ({parentRelationship}) - {parentPhone}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-[#627084]">Permanent Residence:</span>
                  <span className="text-[#203653] dark:text-[#F1F5F9] text-right">{permanentAddress}, {city}, {state} - {pincode}</span>
                </div>
              </div>

              {/* Permanent Address Details */}

              <div className="p-3 bg-[#E7F2ED] dark:bg-[#0E2F2B] border border-[#A8D5C2] rounded-xl text-xs text-[#016A62] dark:text-[#63D6C6] flex items-center gap-2">
                <Lock className="w-4 h-4 shrink-0" />
                <span>By submitting, you certify that all supplied residential and contact information is accurate under SIT Hostel Regulations.</span>
              </div>

              <div className="pt-4 flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => setCurrentStep(3)}
                  className="px-4 py-2 text-xs text-[#627084] hover:underline"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-6 py-2.5 bg-[#016A62] text-white text-xs font-bold rounded-xl shadow-xs hover:bg-[#01544D] flex items-center gap-2 transition-colors disabled:opacity-50"
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>{isSubmitting ? 'Verifying & Submitting...' : 'Submit Mandatory Profile'}</span>
                </button>
              </div>
            </div>
          )}
        </form>

        {/* Footer info */}
        <div className="bg-[#FAFBFB] dark:bg-[#0E1A29] px-6 py-3.5 border-t border-[#E2E6E8] dark:border-[#293B52] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#627084] dark:text-[#91A4BA]">
            <span>Need assistance? Contact</span>
            <span className="font-semibold text-[#203653] dark:text-slate-200">Hostel Office (BVB Block)</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => logout()}
              className="text-xs text-red-500 hover:text-red-600 flex items-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
