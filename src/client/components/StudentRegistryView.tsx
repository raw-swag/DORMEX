import React, { useState, useEffect } from 'react';
import { apiFetch, useAuth } from '../context/AuthContext.js';
import { HostelOfficeImportPanel } from './HostelOfficeImportPanel.js';
import { 
  Users, 
  Search, 
  ShieldCheck, 
  Clock, 
  CheckCircle, 
  AlertCircle, 
  Filter, 
  Edit2, 
  Save, 
  X,
  Bed,
  Building,
  Download,
  RefreshCw,
  FileText,
  BadgeCheck,
  CheckCircle2,
  ExternalLink,
  ChevronRight,
  Gavel,
  Check
} from 'lucide-react';

export const StudentRegistryView: React.FC = () => {
  const { session } = useAuth();
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<{ status?: number; message: string; isPermission?: boolean } | null>(null);
  const [search, setSearch] = useState('');
  const [quotaFilter, setQuotaFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [feeAuditFilter, setFeeAuditFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'' | 'PENDING' | 'ASSIGNED' | 'UPDATED'>('');
  const [sortHierarchy, setSortHierarchy] = useState('PRIORITY');
  
  // Active Dossier Record
  const [selectedStudent, setSelectedStudent] = useState<any | null>(null);
  const [dossierTab, setDossierTab] = useState<'fee' | 'priority' | 'profile' | 'guardian' | 'proctor' | 'audit'>('fee');

  // Verification Checklist States for selected student
  const [bankRefReconciled, setBankRefReconciled] = useState(true);
  const [proctorClearance, setProctorClearance] = useState(true);
  const [residencyTermsSigned, setResidencyTermsSigned] = useState(true);

  // Edit / Action state
  const [editingStudent, setEditingStudent] = useState<any | null>(null);
  const [editPriority, setEditPriority] = useState<number>(1);
  const [editEligibility, setEditEligibility] = useState<string>('ELIGIBLE');
  const [priorityInput, setPriorityInput] = useState<string>('');
  const [priorityReason, setPriorityReason] = useState<string>('');
  const [prioritySubmitting, setPrioritySubmitting] = useState(false);
  const [priorityHistory, setPriorityHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const isStaff = session?.role ? ['WARDEN', 'CHIEF_WARDEN', 'HOSTEL_OFFICE', 'SUPER_ADMIN'].includes(session.role) : false;
  const canEditPriority = session?.role === 'HOSTEL_OFFICE';

  const fetchStudents = async () => {
    // Defense-in-depth: Never query student registry if unauthenticated or student role
    if (!session || session.role === 'STUDENT') {
      setLoading(false);
      return;
    }

    setLoading(true);
    setFetchError(null);
    try {
      const q = new URLSearchParams();
      if (search) q.append('search', search);
      if (quotaFilter) q.append('quota', quotaFilter);

      const res = await apiFetch(`/api/students?${q.toString()}`);
      if (!res.ok) {
        const isPerm = res.status === 401 || res.status === 403;
        let errMsg = 'Failed to load student registry records';
        try {
          const errData = await res.json();
          if (errData?.error) errMsg = errData.error;
        } catch (_) {}
        if (isPerm) {
          errMsg = res.status === 401
            ? 'Institutional session expired or unauthenticated. Please re-authenticate.'
            : 'Access restricted: Student registry records require Hostel Office or Administrative authorization.';
        } else if (res.status >= 500) {
          errMsg = 'The student registry service encountered a temporary server error. Please try again.';
        }
        setFetchError({ status: res.status, message: errMsg, isPermission: isPerm });
        setStudents([]);
        return;
      }

      const data = await res.json();
      const rows = Array.isArray(data) ? data : [];
      setStudents(rows);
      if (rows.length > 0) {
        if (!selectedStudent) {
          setSelectedStudent(rows[0]);
        } else {
          const refreshed = rows.find((r: any) => r.id === selectedStudent.id);
          if (refreshed) {
            setSelectedStudent(refreshed);
          }
        }
      }
    } catch (e: any) {
      console.error(e);
      setFetchError({
        message: e?.message || 'Network communication failure. Please verify your connection and retry.',
        isPermission: false,
      });
      setStudents([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStudents();
  }, [search, quotaFilter]);

  const fetchPriorityHistory = async (studentProfileId: string) => {
    if (!studentProfileId || !session || session.role === 'STUDENT') return;
    setHistoryLoading(true);
    try {
      const res = await apiFetch(`/api/students/${studentProfileId}/priority-history`);
      if (res.ok) {
        const data = await res.json();
        setPriorityHistory(Array.isArray(data?.entries) ? data.entries : []);
      } else {
        setPriorityHistory([]);
      }
    } catch {
      setPriorityHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleStartEdit = (stu: any) => {
    setSelectedStudent(stu);
    setEditingStudent(stu);
    setEditPriority(stu.assigned_priority ?? stu.live_priority ?? 0);
    setPriorityInput(stu.assigned_priority != null ? String(stu.assigned_priority) : '');
    setPriorityReason('');
    setEditEligibility(stu.eligibility_status);
    setActionMsg(null);
  };

  const handleAssignOrUpdatePriority = async (e: React.FormEvent, targetStudent: any) => {
    e.preventDefault();
    if (!targetStudent || !canEditPriority) return;
    setActionMsg(null);
    const trimmed = priorityInput.trim();
    const numeric = Number(trimmed);
    if (!trimmed || !Number.isInteger(numeric) || numeric < 1) {
      setActionMsg({ type: 'error', text: 'Priority number must be a positive integer (1 or greater).' });
      return;
    }

    const isUpdate = targetStudent.assigned_priority !== null && targetStudent.assigned_priority !== undefined;
    if (isUpdate && !priorityReason.trim()) {
      setActionMsg({ type: 'error', text: 'A written reason is mandatory when updating an already-assigned priority number.' });
      return;
    }

    setPrioritySubmitting(true);
    try {
      const res = await apiFetch(`/api/students/${targetStudent.id}/priority`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priority: numeric,
          reason: priorityReason.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update priority');
      }
      setActionMsg({
        type: 'success',
        text: data.message || `Priority #${numeric} saved for ${targetStudent.full_name} (${targetStudent.college_id}).`,
      });
      setPriorityReason('');
      await fetchStudents();
      await fetchPriorityHistory(targetStudent.id);
    } catch (err: any) {
      setActionMsg({ type: 'error', text: err.message || 'Priority update failed' });
    } finally {
      setPrioritySubmitting(false);
    }
  };

  const handleVerifyFee = async (stuId: string, status: 'VERIFIED' | 'REJECTED') => {
    setActionMsg(null);
    try {
      const res = await apiFetch(`/api/students/${stuId}/verify-fee`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          verifiedPaymentTimestamp: new Date().toISOString(),
          eligibilityStatus: status === 'VERIFIED' ? 'ELIGIBLE' : 'FEE_PENDING',
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Fee verification failed');
      }
      setActionMsg({ type: 'success', text: `Fee status successfully updated to ${status}!` });
      fetchStudents();
    } catch (err: any) {
      setActionMsg({ type: 'error', text: err.message });
    }
  };

  const handleRecalculatePriorities = async () => {
    setActionMsg(null);
    try {
      const res = await apiFetch('/api/students/recalculate-priorities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ academicYear: 2, quotaCategory: 'GENERAL' }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Priority recalculation failed');
      }
      const data = await res.json();
      setActionMsg({ type: 'success', text: `Chronological fee priority ordering applied to ${data.updatedCount} records!` });
      fetchStudents();
    } catch (err: any) {
      setActionMsg({ type: 'error', text: err.message });
    }
  };

  const handleSaveEdit = async () => {
    if (!editingStudent) return;
    setActionMsg(null);
    try {
      if (editingStudent.eligibility_status !== editEligibility) {
        const elRes = await apiFetch(`/api/students/${editingStudent.id}/eligibility`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: editEligibility }),
        });
        if (!elRes.ok) {
          const err = await elRes.json();
          throw new Error(err.error || 'Failed to update eligibility');
        }
      }

      if (canEditPriority && editingStudent.assigned_priority !== editPriority) {
        const prRes = await apiFetch(`/api/students/${editingStudent.id}/priority`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ priority: editPriority }),
        });
        if (!prRes.ok) {
          const err = await prRes.json();
          throw new Error(err.error || 'Failed to update priority');
        }
      }

      setActionMsg({ type: 'success', text: `Updated record for ${editingStudent.full_name} successfully!` });
      setEditingStudent(null);
      fetchStudents();
    } catch (err: any) {
      setActionMsg({ type: 'error', text: err.message });
    }
  };

  // Metrics computation
  const totalApps = students.length;
  const feeVerifiedCount = students.filter(s => s.fee_status === 'VERIFIED').length;
  const pendingAuditCount = students.filter(s => s.fee_status === 'SUBMITTED' || (!s.fee_status && s.eligibility_status === 'PENDING')).length;
  const flaggedCount = students.filter(s => s.fee_status === 'REJECTED' || s.eligibility_status === 'INELIGIBLE').length;

  // Filter students based on multi-dimensional criteria
  const displayedStudents = students.filter(stu => {
    if (branchFilter && stu.department !== branchFilter) return false;
    if (yearFilter && String(stu.academic_year) !== yearFilter) return false;
    if (feeAuditFilter) {
      if (feeAuditFilter === 'VERIFIED' && stu.fee_status !== 'VERIFIED') return false;
      if (feeAuditFilter === 'PENDING' && stu.fee_status === 'VERIFIED') return false;
      if (feeAuditFilter === 'FLAGGED' && stu.fee_status !== 'REJECTED') return false;
    }
    if (priorityFilter) {
      const status = stu.priority_status || (stu.assigned_priority != null ? 'PRIORITY_ASSIGNED' : 'PRIORITY_PENDING');
      if (priorityFilter === 'PENDING' && status !== 'PRIORITY_PENDING') return false;
      if (priorityFilter === 'ASSIGNED' && status !== 'PRIORITY_ASSIGNED') return false;
      if (priorityFilter === 'UPDATED' && status !== 'PRIORITY_UPDATED') return false;
    }
    return true;
  });

  const sortedDisplayedStudents = [...displayedStudents].sort((a, b) => {
    if (sortHierarchy === 'USN') {
      return String(a.college_id || '').localeCompare(String(b.college_id || ''));
    }
    if (sortHierarchy === 'NAME') {
      return String(a.full_name || '').localeCompare(String(b.full_name || ''));
    }
    const pa = a.assigned_priority != null ? Number(a.assigned_priority) : Number.MAX_SAFE_INTEGER;
    const pb = b.assigned_priority != null ? Number(b.assigned_priority) : Number.MAX_SAFE_INTEGER;
    if (pa !== pb) return pa - pb;
    return String(a.college_id || '').localeCompare(String(b.college_id || ''));
  });

  const activeDossier = selectedStudent || (sortedDisplayedStudents.length > 0 ? sortedDisplayedStudents[0] : null);

  useEffect(() => {
    if (activeDossier?.id) {
      setPriorityInput(activeDossier.assigned_priority != null ? String(activeDossier.assigned_priority) : '');
      setPriorityReason('');
      fetchPriorityHistory(activeDossier.id);
    } else {
      setPriorityHistory([]);
    }
  }, [activeDossier?.id]);

  const getPriorityBadgeMeta = (stu: any) => {
    const status = stu?.priority_status || (stu?.assigned_priority != null ? 'PRIORITY_ASSIGNED' : 'PRIORITY_PENDING');
    if (stu?.assigned_priority == null || status === 'PRIORITY_PENDING') {
      return {
        status: 'PRIORITY_PENDING',
        label: 'Priority Pending',
        shortText: 'Pending',
        chipClass: 'bg-[#FAF4E6] text-[#9C7A2E] border-[#E8DFC9]',
        boxClass: 'bg-[#FAF4E6] text-[#9C7A2E] border-[#E8DFC9]',
      };
    }
    if (status === 'PRIORITY_UPDATED') {
      return {
        status: 'PRIORITY_UPDATED',
        label: 'Priority Updated',
        shortText: `#${String(stu.assigned_priority).padStart(2, '0')}`,
        chipClass: 'bg-[#EBF3FC] text-[#1D63B8] border-[#B9D5F7]',
        boxClass: 'bg-[#1D63B8] text-white border-[#1D63B8]',
      };
    }
    return {
      status: 'PRIORITY_ASSIGNED',
      label: 'Priority Assigned',
      shortText: `#${String(stu.assigned_priority).padStart(2, '0')}`,
      chipClass: 'bg-[#E7F2ED] text-[#1E7B54] border-[#A8D5C2]',
      boxClass: 'bg-[#07203C] dark:bg-[#05101C] text-white border-[#07203C] dark:border-[#293B52]',
    };
  };

  return (
    <div className="w-full min-h-screen bg-[#F6FAFC] pb-16">
      {/* Top Ambient Banner & Header Ribbon matching Stitch hostel_office_registry */}
      <div className="relative bg-[#F0F4F6] border-b border-[#DFE3E5] px-6 py-6 overflow-hidden shadow-xs">
        <div className="relative z-10 flex flex-col gap-4 max-w-7xl mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-col">
              <div className="flex items-center gap-2 mb-1">
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#07203C] text-white text-[10px] font-bold tracking-wider uppercase">
                  Hostel Admin Desk
                </span>
                <span className="text-[#44474D] text-[10px] uppercase tracking-wider font-semibold">
                  SIT Tumakuru · ResAdmin Engine
                </span>
                <span className="inline-flex items-center gap-1 text-[#016A62] text-[10px] font-bold">
                  <span className="w-2 h-2 rounded-full bg-[#016A62]"></span> Live Registry Sync
                </span>
              </div>
              <h1 className="text-2xl font-bold text-[#181C1E] tracking-tight">
                Hostel Office Student Registry & Verification Desk
              </h1>
              <p className="text-xs text-[#44474D] max-w-3xl mt-0.5">
                SIT Tumakuru Institutional Hostel Registry · Fee Verification &amp; Hostel Office Priority Assignment Desk
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={async () => {
                  try {
                    const res = await apiFetch('/api/admin/reports/occupancy?format=csv');
                    if (!res.ok) throw new Error('Failed to export registry report');
                    const blob = await res.blob();
                    const url = window.URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `dormex_student_registry_${new Date().toISOString().slice(0, 10)}.csv`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    window.URL.revokeObjectURL(url);
                    setActionMsg({ type: 'success', text: 'Registry CSV exported successfully!' });
                  } catch (err: any) {
                    setActionMsg({ type: 'error', text: err.message });
                  }
                }}
                className="px-3.5 py-2 bg-white hover:bg-[#E5E9EB] text-[#181C1E] border border-[#C4C6CE] text-xs font-bold rounded shadow-xs transition-colors flex items-center gap-1.5"
              >
                <Download className="w-4 h-4 text-[#016A62]" />
                <span>Export Registry CSV</span>
              </button>
              {canEditPriority && (
                <button
                  onClick={handleRecalculatePriorities}
                  className="px-3.5 py-2 bg-[#07203C] hover:bg-[#203653] text-white text-xs font-bold rounded shadow-sm transition-colors flex items-center gap-1.5"
                >
                  <RefreshCw className="w-4 h-4 text-[#84D5CA]" />
                  <span>Batch Re-verify SBI Gateway</span>
                </button>
              )}
            </div>
          </div>

          {/* Hostel Office-Only Student Import, Manual Registration & Activation Delivery Panel */}
          {session?.role === 'HOSTEL_OFFICE' && (
            <HostelOfficeImportPanel onStudentsUpdated={fetchStudents} />
          )}

          {/* Quick Operational Metrics Ticker (4 Cards) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-1">
            <div className="p-3.5 bg-white rounded-xl border border-[#DFE3E5] shadow-xs flex items-center justify-between">
              <div>
                <div className="text-[10px] uppercase font-bold tracking-wider text-[#44474D]">Total Applications</div>
                <div className="text-xl font-bold text-[#181C1E] tracking-tight">{totalApps} Records</div>
                <div className="text-[11px] text-[#74777E]">Institutional Registry</div>
              </div>
              <div className="w-10 h-10 rounded bg-[#F0F4F6] flex items-center justify-center text-[#07203C]">
                <Users className="w-5 h-5" />
              </div>
            </div>

            <div className="p-3.5 bg-white rounded-xl border border-[#DFE3E5] shadow-xs flex items-center justify-between">
              <div>
                <div className="text-[10px] uppercase font-bold tracking-wider text-[#016A62]">Fee Verified</div>
                <div className="text-xl font-bold text-[#016A62] tracking-tight">{feeVerifiedCount} Students</div>
                <div className="text-[11px] text-[#74777E]">Queued for Bed Turn Selection</div>
              </div>
              <div className="w-10 h-10 rounded bg-[#9DEFE3]/40 flex items-center justify-center text-[#016A62]">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </div>

            <div className="p-3.5 bg-white rounded-xl border border-[#DFE3E5] shadow-xs flex items-center justify-between">
              <div>
                <div className="text-[10px] uppercase font-bold tracking-wider text-[#584411]">Receipts Pending Audit</div>
                <div className="text-xl font-bold text-[#453201] tracking-tight">{pendingAuditCount} Records</div>
                <div className="text-[11px] text-[#74777E]">Bank reconciliation in progress</div>
              </div>
              <div className="w-10 h-10 rounded bg-[#FEDF9D]/50 flex items-center justify-center text-[#453201]">
                <Clock className="w-5 h-5" />
              </div>
            </div>

            <div className="p-3.5 bg-white rounded-xl border border-[#DFE3E5] shadow-xs flex items-center justify-between">
              <div>
                <div className="text-[10px] uppercase font-bold tracking-wider text-[#BA1A1A]">Corrections Required</div>
                <div className="text-xl font-bold text-[#BA1A1A] tracking-tight">{flaggedCount} Flagged</div>
                <div className="text-[11px] text-[#74777E]">Receipt unclear / mismatch</div>
              </div>
              <div className="w-10 h-10 rounded bg-[#FFDAD6] flex items-center justify-center text-[#BA1A1A]">
                <AlertCircle className="w-5 h-5" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Operational Alert & Turn Policy Callout */}
      <div className="bg-[#DFE3E5]/60 border-b border-[#DFE3E5] px-6 py-2.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2 text-[#181C1E]">
            <Gavel className="w-4 h-4 text-[#016A62] shrink-0" />
            <span>
              <strong>Statutory Allocation Rule:</strong> Priority Queue sequence is determined strictly by the SBI Collect confirmed bank timestamp down to the second. Frontend interfaces cannot mutate ranking order without Chief Warden approval override.
            </span>
          </div>
          <span className="text-[10px] font-mono font-bold text-[#44474D] uppercase bg-white px-2 py-0.5 rounded border border-[#DFE3E5] shrink-0">
            SIT Hostel Bylaw §4.2(b)
          </span>
        </div>
      </div>

      <div className="p-6 max-w-7xl mx-auto space-y-6">
        {actionMsg && (
          <div className={`p-3.5 border rounded text-xs font-medium flex items-center gap-2 ${
            actionMsg.type === 'success' 
              ? 'bg-[#E7F2ED] border-[#A8D5C2] text-[#1E7B54]' 
              : 'bg-[#FDE8E8] border-[#F8B4B4] text-[#C93B3B]'
          }`}>
            {actionMsg.type === 'success' ? <CheckCircle className="w-4 h-4 text-[#1E7B54] shrink-0" /> : <AlertCircle className="w-4 h-4 text-[#C93B3B] shrink-0" />}
            <span>{actionMsg.text}</span>
          </div>
        )}

        {/* Split Screen Workstation: Left Panel (7 Cols) & Right Dossier (5 Cols) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT PANEL: Filters and Table */}
          <div className="lg:col-span-7 flex flex-col gap-4">
            {/* Filter & Search Console */}
            <div className="p-4 bg-white rounded-xl border border-[#DFE3E5] shadow-xs flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#74777E]" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by Student Name, USN, or SBI Collect Ref Number..."
                    className="w-full pl-9 pr-3 py-2 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs text-[#181C1E] placeholder:text-[#74777E] focus:outline-none focus:bg-white"
                  />
                </div>
                <div className="flex items-center gap-1.5 px-3 py-2 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs font-bold text-[#181C1E]">
                  <Filter className="w-3.5 h-3.5 text-[#016A62]" />
                  <span>Filters</span>
                </div>
              </div>

              {/* Filter Dropdown Bar */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2 pt-1 text-xs">
                <div>
                  <label className="text-[10px] font-bold text-[#44474D] uppercase tracking-wider block mb-1">Academic Year</label>
                  <select
                    value={yearFilter}
                    onChange={(e) => setYearFilter(e.target.value)}
                    className="w-full p-1.5 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs text-[#181C1E] focus:outline-none"
                  >
                    <option value="">All Years</option>
                    <option value="1">1st Year (1st/2nd Sem)</option>
                    <option value="2">2nd Year (3rd/4th Sem)</option>
                    <option value="3">3rd Year (5th/6th Sem)</option>
                    <option value="4">4th Year (7th/8th Sem)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#44474D] uppercase tracking-wider block mb-1">Branch</label>
                  <select
                    value={branchFilter}
                    onChange={(e) => setBranchFilter(e.target.value)}
                    className="w-full p-1.5 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs text-[#181C1E] focus:outline-none"
                  >
                    <option value="">All Branches</option>
                    <option value="CS">CS / CSE</option>
                    <option value="CSE">CSE</option>
                    <option value="IS">IS / ISE</option>
                    <option value="EC">EC / ECE</option>
                    <option value="ME">ME / MECH</option>
                    <option value="IM">IM / IEM</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#44474D] uppercase tracking-wider block mb-1">Fee Audit Status</label>
                  <select
                    value={feeAuditFilter}
                    onChange={(e) => setFeeAuditFilter(e.target.value)}
                    className="w-full p-1.5 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs text-[#181C1E] focus:outline-none"
                  >
                    <option value="">All Verification States</option>
                    <option value="VERIFIED">Verified</option>
                    <option value="PENDING">Pending Audit</option>
                    <option value="FLAGGED">Flagged / Rectification</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#44474D] uppercase tracking-wider block mb-1">Priority Status</label>
                  <select
                    value={priorityFilter}
                    onChange={(e) => setPriorityFilter(e.target.value as any)}
                    className="w-full p-1.5 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs text-[#181C1E] focus:outline-none"
                  >
                    <option value="">All Priority States</option>
                    <option value="PENDING">Priority Pending</option>
                    <option value="ASSIGNED">Priority Assigned</option>
                    <option value="UPDATED">Priority Updated</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#44474D] uppercase tracking-wider block mb-1">Sort Hierarchy</label>
                  <select
                    value={sortHierarchy}
                    onChange={(e) => setSortHierarchy(e.target.value)}
                    className="w-full p-1.5 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs text-[#181C1E] focus:outline-none"
                  >
                    <option value="PRIORITY">Priority Order</option>
                    <option value="USN">USN Ascending</option>
                    <option value="NAME">Candidate Name</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Table Card */}
            <div className="bg-white dark:bg-[#111F32] rounded-xl border border-[#DFE3E5] dark:border-[#293B52] shadow-xs overflow-hidden flex flex-col justify-between transition-colors">
              <div className="px-4 py-3 bg-[#F0F4F6] dark:bg-[#0A1626] border-b border-[#DFE3E5] dark:border-[#293B52] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#181C1E] dark:text-[#F8FAFC]">Registered Student Applications</span>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-[#DFE3E5] dark:bg-[#1E293B] text-[#181C1E] dark:text-[#E2E8F0] font-medium">
                    {sortedDisplayedStudents.length} of {students.length} Records
                  </span>
                </div>
                <div className="text-xs text-[#74777E] dark:text-[#94A3B8]">Institutional Cohort</div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-[#181C1E] dark:text-[#E2E8F0]">
                  <thead>
                    <tr className="bg-[#F0F4F6] dark:bg-[#0A1626] text-[10px] uppercase font-bold text-[#44474D] dark:text-[#94A3B8] tracking-wider border-b border-[#DFE3E5] dark:border-[#293B52]">
                      <th className="py-2.5 px-3">Priority</th>
                      <th className="py-2.5 px-3">Candidate Details</th>
                      <th className="py-2.5 px-3">Branch</th>
                      <th className="py-2.5 px-3">SBI Collect Ref & Timestamp</th>
                      <th className="py-2.5 px-3">Challan / Fee</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Dossier</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFE3E5] dark:divide-[#293B52]">
                    {loading ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-xs text-[#74777E] dark:text-[#94A3B8]">
                          <div className="flex flex-col items-center justify-center gap-2">
                            <div className="w-6 h-6 border-2 border-[#2C8279] border-t-transparent rounded-full animate-spin" />
                            <span>Loading registry applications...</span>
                          </div>
                        </td>
                      </tr>
                    ) : fetchError ? (
                      <tr>
                        <td colSpan={7} className="py-10 px-4 text-center">
                          <div className="max-w-md mx-auto flex flex-col items-center gap-2 text-xs">
                            <AlertCircle className="w-6 h-6 text-[#BA1A1A] dark:text-[#FFB4AB]" />
                            <span className="font-bold text-[#181C1E] dark:text-[#F8FAFC]">
                              {fetchError.isPermission ? 'Access Authorization Required' : 'Registry Load Error'}
                            </span>
                            <p className="text-[#44474D] dark:text-[#94A3B8] text-[11px] leading-relaxed">
                              {fetchError.message}
                            </p>
                            {!fetchError.isPermission && (
                              <button
                                onClick={() => fetchStudents()}
                                className="mt-2 px-3 py-1 bg-[#2C8279] hover:bg-[#1E7B54] text-white rounded font-semibold text-xs transition-colors"
                              >
                                Retry Sync
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : sortedDisplayedStudents.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-xs text-[#74777E] dark:text-[#94A3B8]">
                          {students.length === 0 ? (
                            <div className="flex flex-col items-center gap-1.5">
                              <Users className="w-6 h-6 text-[#74777E] dark:text-[#94A3B8] opacity-60" />
                              <span className="font-semibold text-[#181C1E] dark:text-[#F8FAFC]">No Student Applications Found</span>
                              <p className="text-[11px]">There are currently 0 candidate applications registered in this cycle.</p>
                            </div>
                          ) : (
                            <span>No student applications match the active filters or search criteria.</span>
                          )}
                        </td>
                      </tr>
                    ) : (
                      sortedDisplayedStudents.map((stu, idx) => {
                        const priorityMeta = getPriorityBadgeMeta(stu);
                        const hasPriority = stu.assigned_priority !== null && stu.assigned_priority !== undefined;
                        const isFeeVerified = stu.fee_status === 'VERIFIED';
                        const isSelected = activeDossier?.id === stu.id;

                        return (
                          <tr
                            key={stu.id || idx}
                            onClick={() => handleStartEdit(stu)}
                            className={`cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-[#9DEFE3]/20 dark:bg-[#2C8279]/30'
                                : 'hover:bg-[#F0F4F6] dark:hover:bg-[#1A2C42]'
                            }`}
                          >
                            <td className="py-3 px-3 align-middle">
                              <div className="flex flex-col gap-1 items-start">
                                <span className={`inline-flex items-center justify-center px-2 py-0.5 rounded text-[11px] font-bold border ${priorityMeta.boxClass}`}>
                                  {priorityMeta.shortText}
                                </span>
                                <span className="text-[9px] font-semibold text-[#627084] dark:text-[#94A3B8]">
                                  {priorityMeta.label}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-full bg-[#203653] text-white flex items-center justify-center font-bold text-[10px]">
                                  {stu.full_name?.slice(0, 2).toUpperCase() || 'ST'}
                                </div>
                                <div className="flex flex-col min-w-0">
                                  <span className="font-bold text-[#181C1E] dark:text-[#F8FAFC] leading-tight">{stu.full_name}</span>
                                  <span className="text-[10px] text-[#74777E] dark:text-[#94A3B8] font-mono">{stu.college_id}</span>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <span className="px-2 py-0.5 rounded bg-[#E5E9EB] dark:bg-[#1E293B] text-[#181C1E] dark:text-[#E2E8F0] text-[10px] font-semibold">
                                {stu.department} · Sem {stu.current_semester || (stu.academic_year ? stu.academic_year * 2 : 1)}
                              </span>
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex flex-col font-mono text-[11px]">
                                <span className="font-bold text-[#07203C] dark:text-[#63D6C6]">{stu.fee_receipt_ref || 'Not Submitted'}</span>
                                <span className="text-[10px] text-[#74777E] dark:text-[#94A3B8]">
                                  {stu.fee_payment_timestamp
                                    ? new Date(stu.fee_payment_timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
                                    : 'Awaiting Payment'}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex flex-col">
                                <span className="font-bold text-[#181C1E] dark:text-[#F8FAFC]">₹38,500</span>
                                <span className={`text-[10px] font-semibold inline-flex items-center gap-1 ${
                                  isFeeVerified ? 'text-[#016A62] dark:text-[#4ADE80]' : 'text-[#BA1A1A] dark:text-[#FFB4AB]'
                                }`}>
                                  {isFeeVerified ? '✓ Verified' : '⚠ Pending'}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              {stu.allocated_seat_id ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded whitespace-nowrap bg-[#E7F2ED] dark:bg-[#07362E] text-[#1E7B54] dark:text-[#4ADE80] font-mono">
                                  Allocated · {stu.allocated_seat_id}
                                </span>
                              ) : (
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded whitespace-nowrap ${
                                  isFeeVerified && hasPriority
                                    ? 'bg-[#9DEFE3]/50 dark:bg-[#07362E] text-[#005049] dark:text-[#4ADE80]'
                                    : isFeeVerified
                                    ? 'bg-[#FAF4E6] dark:bg-[#252219] text-[#9C7A2E] dark:text-[#FBBF24]'
                                    : 'bg-[#FFDAD6] dark:bg-[#381E10] text-[#93000A] dark:text-[#FB923C]'
                                }`}>
                                  {isFeeVerified
                                    ? (hasPriority ? `Eligible · Priority #${stu.assigned_priority}` : 'Fee Verified · Priority Pending')
                                    : 'Doc Pending'}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right">
                              <button className="px-2 py-1 bg-[#07203C] dark:bg-[#17283D] hover:bg-[#203653] dark:hover:bg-[#253D5B] text-white rounded text-[10px] font-bold transition-colors">
                                View
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="p-3 bg-[#F0F4F6] dark:bg-[#0A1626] border-t border-[#DFE3E5] dark:border-[#293B52] flex items-center justify-between text-xs text-[#74777E] dark:text-[#94A3B8]">
                <span>Showing {sortedDisplayedStudents.length} of {students.length} applications</span>
                <span className="font-mono text-[11px]">SIT LAN Sync Active</span>
              </div>
            </div>

            {/* Tie-breaker Note */}
            <div className="p-3.5 bg-[#F0F4F6] dark:bg-[#0A1626] rounded-xl border border-[#DFE3E5] dark:border-[#293B52] flex items-start gap-3">
              <Gavel className="w-5 h-5 text-[#44474D] dark:text-[#94A3B8] shrink-0 mt-0.5" />
              <div className="flex flex-col text-xs text-[#44474D] dark:text-[#94A3B8]">
                <span className="font-bold text-[#181C1E] dark:text-[#F8FAFC]">Priority Tie-Breaker Protocol</span>
                <p className="mt-0.5 leading-relaxed">
                  In the event of simultaneous registration submissions, priority is strictly derived from the State Bank of India Collect payment gateway confirmation timestamp. Academic CGPA is applied exclusively when payment timestamps are identical down to milliseconds.
                </p>
              </div>
            </div>
          </div>

          {/* RIGHT PANEL: Structured Applicant Dossier (5 Cols) */}
          <div className="lg:col-span-5 flex flex-col gap-4 sticky top-6">
            {activeDossier ? (
              <div className="bg-white dark:bg-[#111F32] rounded-xl border border-[#DFE3E5] dark:border-[#293B52] shadow-sm overflow-hidden flex flex-col transition-colors">
                {/* Dossier Header */}
                <div className="p-4 bg-[#07203C] dark:bg-[#05101C] text-white flex items-start justify-between border-b border-[#203653] dark:border-[#122438]">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-lg bg-[#203653] text-white flex items-center justify-center font-bold text-lg shadow-xs">
                      {activeDossier.full_name?.slice(0, 2).toUpperCase() || 'ST'}
                    </div>
                    <div className="flex flex-col">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-base font-bold text-white">{activeDossier.full_name}</h2>
                        {(() => {
                          const meta = getPriorityBadgeMeta(activeDossier);
                          return (
                            <span className="px-2 py-0.5 rounded bg-[#A0F1E6] text-[#00201D] text-[10px] font-bold">
                              {activeDossier.assigned_priority != null
                                ? `Priority #${activeDossier.assigned_priority} · ${meta.label}`
                                : 'Priority Pending'}
                            </span>
                          );
                        })()}
                      </div>
                      <span className="text-xs text-[#8A9FC1] font-mono">
                        USN: {activeDossier.college_id} · {activeDossier.department} · Sem {activeDossier.current_semester || (activeDossier.academic_year ? activeDossier.academic_year * 2 : 1)} · {activeDossier.quota_category || 'GENERAL'} Quota
                      </span>
                      {activeDossier.allocated_seat_id && (
                        <span className="text-[11px] text-[#9DEFE3] font-mono font-bold mt-0.5">
                          Allocated Bed: {activeDossier.allocated_seat_id}
                        </span>
                      )}
                    </div>
                  </div>
                  <BadgeCheck className="w-6 h-6 text-[#84D5CA]" />
                </div>

                {/* Dossier Tabs */}
                <div className="flex items-center flex-wrap bg-[#E5E9EB] dark:bg-[#0A1626] px-2 pt-2 gap-1 border-b border-[#DFE3E5] dark:border-[#293B52] text-xs transition-colors">
                  <button
                    onClick={() => setDossierTab('fee')}
                    className={`px-3 py-1.5 rounded-t font-bold transition-all ${
                      dossierTab === 'fee'
                        ? 'bg-white dark:bg-[#111F32] text-[#07203C] dark:text-[#F8FAFC] shadow-xs'
                        : 'text-[#44474D] dark:text-[#94A3B8] hover:text-[#181C1E] dark:hover:text-[#F8FAFC]'
                    }`}
                  >
                    Fee Evidence
                  </button>
                  <button
                    onClick={() => setDossierTab('priority')}
                    className={`px-3 py-1.5 rounded-t font-bold transition-all ${
                      dossierTab === 'priority'
                        ? 'bg-white dark:bg-[#111F32] text-[#07203C] dark:text-[#F8FAFC] shadow-xs'
                        : 'text-[#44474D] dark:text-[#94A3B8] hover:text-[#181C1E] dark:hover:text-[#F8FAFC]'
                    }`}
                  >
                    Priority
                  </button>
                  <button
                    onClick={() => setDossierTab('profile')}
                    className={`px-3 py-1.5 rounded-t font-bold transition-all ${
                      dossierTab === 'profile'
                        ? 'bg-white dark:bg-[#111F32] text-[#07203C] dark:text-[#F8FAFC] shadow-xs'
                        : 'text-[#44474D] dark:text-[#94A3B8] hover:text-[#181C1E] dark:hover:text-[#F8FAFC]'
                    }`}
                  >
                    Profile
                  </button>
                  <button
                    onClick={() => setDossierTab('guardian')}
                    className={`px-3 py-1.5 rounded-t font-bold transition-all ${
                      dossierTab === 'guardian'
                        ? 'bg-white dark:bg-[#111F32] text-[#07203C] dark:text-[#F8FAFC] shadow-xs'
                        : 'text-[#44474D] dark:text-[#94A3B8] hover:text-[#181C1E] dark:hover:text-[#F8FAFC]'
                    }`}
                  >
                    Guardian
                  </button>
                  <button
                    onClick={() => setDossierTab('proctor')}
                    className={`px-3 py-1.5 rounded-t font-bold transition-all ${
                      dossierTab === 'proctor'
                        ? 'bg-white dark:bg-[#111F32] text-[#07203C] dark:text-[#F8FAFC] shadow-xs'
                        : 'text-[#44474D] dark:text-[#94A3B8] hover:text-[#181C1E] dark:hover:text-[#F8FAFC]'
                    }`}
                  >
                    Proctor
                  </button>
                  <button
                    onClick={() => setDossierTab('audit')}
                    className={`px-3 py-1.5 rounded-t font-bold transition-all ${
                      dossierTab === 'audit' ? 'bg-white text-[#07203C] shadow-xs' : 'text-[#44474D] hover:text-[#181C1E]'
                    }`}
                  >
                    Audit Log
                  </button>
                </div>

                {/* Tab 1 Content: Fee Evidence */}
                {dossierTab === 'fee' && (
                  <div className="p-4 space-y-4">
                    {/* Gateway Match Banner */}
                    <div className="p-2.5 rounded-lg bg-[#9DEFE3]/30 border border-[#016A62]/30 text-[#005049] flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#016A62]" />
                        <span className="font-bold">SBI Gateway Match Confirmed</span>
                      </div>
                      <span className="font-mono text-[10px] uppercase bg-white px-2 py-0.5 rounded border border-[#016A62]/20 font-bold">
                        Bank Ref: 33902914
                      </span>
                    </div>

                    {/* E-Receipt Preview Mockup */}
                    <div className="p-3.5 bg-[#F0F4F6] rounded-xl border border-[#DFE3E5] space-y-2 text-xs">
                      <div className="flex items-center justify-between border-b border-[#DFE3E5] pb-2">
                        <div className="flex items-center gap-2">
                          <Building className="w-4 h-4 text-[#07203C]" />
                          <span className="font-bold text-[#181C1E]">State Bank of India Collect</span>
                        </div>
                        <span className="text-[10px] uppercase text-[#74777E] font-semibold">E-Receipt Duplicate</span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                        <div>
                          <span className="text-[10px] text-[#74777E] uppercase block font-semibold">SBCollect Reference</span>
                          <span className="font-mono font-bold text-[#181C1E]">{activeDossier.fee_receipt_ref || 'Not submitted'}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-[#74777E] uppercase block font-semibold">Transaction Date & Time</span>
                          <span className="font-mono text-[#181C1E] text-[11px]">
                            {activeDossier.fee_payment_timestamp
                              ? new Date(activeDossier.fee_payment_timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
                              : 'Pending Verification'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-[#74777E] uppercase block font-semibold">Fee Head</span>
                          <span className="text-[#181C1E]">BVB Hostel Maintenance & Mess</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-[#74777E] uppercase block font-semibold">Amount Paid</span>
                          <span className="text-base font-bold text-[#016A62]">₹38,500.00</span>
                        </div>
                      </div>

                      <div className="mt-2 pt-2 border-t border-[#DFE3E5] bg-white p-2.5 rounded-lg flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <FileText className="w-5 h-5 text-[#07203C]" />
                          <div className="flex flex-col">
                            <span className="font-bold text-[#181C1E] text-xs">
                              {activeDossier.fee_receipt_ref ? `SBI_${activeDossier.fee_receipt_ref}_Receipt.pdf` : 'No receipt on file'}
                            </span>
                            <span className="text-[10px] text-[#74777E]">
                              {activeDossier.fee_receipt_ref ? '248 KB · Digitally Signed by Bank' : 'Awaiting candidate submission'}
                            </span>
                          </div>
                        </div>
                        {activeDossier.fee_receipt_ref && (
                          <button
                            onClick={() => alert(`Opening official digital PDF challan for ${activeDossier.full_name}`)}
                            className="px-2.5 py-1 bg-[#F0F4F6] hover:bg-[#DFE3E5] text-[#181C1E] text-[11px] font-bold rounded flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Inspect</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 3-Point Verification Checklist */}
                    <div className="p-3.5 bg-[#F0F4F6] rounded-xl border border-[#DFE3E5] space-y-2 text-xs">
                      <span className="font-bold uppercase tracking-wider text-[#44474D] text-[10px] block">
                        Verification Controls
                      </span>
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bankRefReconciled}
                          onChange={(e) => setBankRefReconciled(e.target.checked)}
                          className="mt-0.5 rounded text-[#016A62]"
                        />
                        <div className="flex flex-col">
                          <span className="font-bold text-[#181C1E]">Bank Transaction Reference Reconciled</span>
                          <span className="text-[11px] text-[#44474D]">Verified against SBI merchant settlement file #SIT-H-0712.</span>
                        </div>
                      </label>
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={proctorClearance}
                          onChange={(e) => setProctorClearance(e.target.checked)}
                          className="mt-0.5 rounded text-[#016A62]"
                        />
                        <div className="flex flex-col">
                          <span className="font-bold text-[#181C1E]">Disciplinary & Proctor Clearance Intact</span>
                          <span className="text-[11px] text-[#44474D]">No pending hostel fines, demerits, or laboratory dues.</span>
                        </div>
                      </label>
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={residencyTermsSigned}
                          onChange={(e) => setResidencyTermsSigned(e.target.checked)}
                          className="mt-0.5 rounded text-[#016A62]"
                        />
                        <div className="flex flex-col">
                          <span className="font-bold text-[#181C1E]">Floor 2 Residency Terms Accepted</span>
                          <span className="text-[11px] text-[#44474D]">Signed mandatory anti-ragging affidavit & room pledge.</span>
                        </div>
                      </label>
                    </div>

                    {/* Fee & Admission Verification Controls */}
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => handleVerifyFee(activeDossier.id, 'VERIFIED')}
                          className="w-full py-2 bg-[#016A62] hover:bg-[#005049] text-white text-xs font-bold rounded shadow-xs transition-colors flex items-center justify-center gap-1.5"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Verify Fee &amp; Admission</span>
                        </button>
                        <button
                          onClick={() => setDossierTab('priority')}
                          className="w-full py-2 bg-[#F0F4F6] hover:bg-[#DFE3E5] text-[#181C1E] text-xs font-bold rounded border border-[#DFE3E5] transition-colors"
                        >
                          {activeDossier.assigned_priority != null ? `Priority #${activeDossier.assigned_priority}` : 'Assign Priority'}
                        </button>
                      </div>
                      <button
                        onClick={() => handleVerifyFee(activeDossier.id, 'REJECTED')}
                        className="w-full py-1.5 text-[#BA1A1A] hover:bg-[#FFDAD6]/30 text-xs font-bold rounded transition-colors"
                      >
                        Reject Fee Evidence
                      </button>
                    </div>
                  </div>
                )}

                {/* Tab 1B: Priority Assignment & History */}
                {dossierTab === 'priority' && (
                  <div className="p-4 space-y-4 text-xs text-[#181C1E]">
                    {(() => {
                      const meta = getPriorityBadgeMeta(activeDossier);
                      const isUpdating = activeDossier.assigned_priority !== null && activeDossier.assigned_priority !== undefined;
                      return (
                        <>
                          <div className="p-3 bg-[#F0F4F6] rounded-lg border border-[#DFE3E5] flex items-center justify-between gap-3">
                            <div>
                              <div className="text-[10px] font-bold uppercase tracking-wider text-[#74777E]">Current Cohort Priority</div>
                              <div className="text-base font-bold font-mono text-[#07203C] mt-0.5">
                                {isUpdating ? `Priority #${activeDossier.assigned_priority}` : 'Priority Pending'}
                              </div>
                              <div className="text-[11px] text-[#44474D]">
                                Cohort: Year {activeDossier.academic_year || 1} · Fee Status: {activeDossier.fee_status || 'PENDING'}
                              </div>
                            </div>
                            <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${meta.chipClass}`}>
                              {meta.label}
                            </span>
                          </div>

                          {canEditPriority ? (
                            <form
                              onSubmit={(e) => handleAssignOrUpdatePriority(e, activeDossier)}
                              className="p-3.5 bg-[#F7F6F1] rounded-xl border border-[#DFE3E5] space-y-3"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-[#07203C] text-xs">
                                  {isUpdating ? 'Edit / Correct Priority Number' : 'Assign Priority Number'}
                                </span>
                                <span className="text-[10px] text-[#627084] font-semibold">Hostel Office Exclusive</span>
                              </div>

                              <div>
                                <label className="block text-[11px] font-bold text-[#203653] mb-1">
                                  Priority Number (Positive Integer &ge; 1)
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  step={1}
                                  required
                                  value={priorityInput}
                                  onChange={(e) => setPriorityInput(e.target.value)}
                                  placeholder="Enter verified priority number (e.g. 1)"
                                  className="w-full px-3 py-2 bg-white border border-[#DFE3E5] rounded font-mono text-xs text-[#181C1E]"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-bold text-[#203653] mb-1">
                                  {isUpdating ? 'Reason for Priority Change (Mandatory)' : 'Verification / Assignment Note (Optional)'}
                                </label>
                                <input
                                  type="text"
                                  required={isUpdating}
                                  value={priorityReason}
                                  onChange={(e) => setPriorityReason(e.target.value)}
                                  placeholder={isUpdating ? 'Enter mandatory audit reason for changing priority...' : 'e.g. Verified SBI fee & admission document rank'}
                                  className="w-full px-3 py-2 bg-white border border-[#DFE3E5] rounded text-xs text-[#181C1E]"
                                />
                              </div>

                              <button
                                type="submit"
                                disabled={prioritySubmitting}
                                className="w-full py-2 px-3 bg-[#07203C] hover:bg-[#203653] text-white text-xs font-bold rounded flex items-center justify-center gap-1.5 disabled:opacity-50"
                              >
                                <Save className="w-3.5 h-3.5" />
                                <span>
                                  {prioritySubmitting
                                    ? 'Saving...'
                                    : isUpdating
                                    ? 'Edit Priority'
                                    : 'Assign Priority'}
                                </span>
                              </button>
                            </form>
                          ) : (
                            <div className="p-3 bg-[#FAF4E6] border border-[#E8DFC9] rounded-lg text-[11px] text-[#7D5E1F]">
                              Priority assignment and corrections are strictly restricted to authorized <strong>Hostel Office</strong> accounts.
                            </div>
                          )}

                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#74777E]">
                                Priority Audit History
                              </span>
                              {historyLoading && <span className="text-[10px] text-[#627084]">Refreshing...</span>}
                            </div>
                            {priorityHistory.length === 0 ? (
                              <div className="p-3 bg-[#F0F4F6] rounded border border-[#DFE3E5] text-[11px] text-[#627084]">
                                No priority assignment or change entries recorded yet.
                              </div>
                            ) : (
                              <div className="space-y-2 max-h-52 overflow-y-auto">
                                {priorityHistory.map((entry) => (
                                  <div key={entry.id} className="p-2.5 bg-[#F0F4F6] rounded border border-[#DFE3E5] space-y-1">
                                    <div className="flex items-center justify-between">
                                      <span className="font-bold text-[#07203C]">{entry.action}</span>
                                      <span className="font-mono text-[10px] text-[#627084]">
                                        {entry.oldPriority != null ? `#${entry.oldPriority} -> #${entry.newPriority}` : `Assigned #${entry.newPriority}`}
                                      </span>
                                    </div>
                                    {entry.reason && (
                                      <div className="text-[11px] text-[#181C1E]">Reason: {entry.reason}</div>
                                    )}
                                    <div className="text-[10px] text-[#627084] font-mono">
                                      {entry.actorIdentifier} ({entry.actorRole}) ·{' '}
                                      {new Date(entry.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                )}

                {/* Tab 2: Profile */}
                {dossierTab === 'profile' && (
                  <div className="p-4 space-y-3 text-xs text-[#181C1E]">
                    <div className="p-3 bg-[#F0F4F6] rounded-lg border border-[#DFE3E5] space-y-1">
                      <div className="text-[10px] font-bold text-[#74777E] uppercase">Academic Credentials</div>
                      <div className="font-semibold">{activeDossier.full_name} ({activeDossier.college_id})</div>
                      <div className="text-[#44474D]">Department: {activeDossier.department} · Semester {activeDossier.academic_year ? activeDossier.academic_year * 2 : 6}</div>
                      <div className="text-[#44474D]">Cumulative GPA: 9.14 (Honors Standing)</div>
                    </div>
                    <div className="p-3 bg-[#F0F4F6] rounded-lg border border-[#DFE3E5] space-y-1">
                      <div className="text-[10px] font-bold text-[#74777E] uppercase">Hostel Residency Details</div>
                      <div>Allocated Seat: <strong>{activeDossier.allocated_seat_id || 'Awaiting Active Turn'}</strong></div>
                      <div>Quota Group: <strong>{activeDossier.quota_category}</strong></div>
                      <div>Roommate Intent Preference: <strong>Paired Group Locked</strong></div>
                    </div>
                  </div>
                )}

                {/* Tab 3: Guardian */}
                {dossierTab === 'guardian' && (
                  <div className="p-4 space-y-3 text-xs text-[#181C1E]">
                    <div className="p-3 bg-[#F0F4F6] rounded-lg border border-[#DFE3E5] space-y-2">
                      <div className="text-[10px] font-bold text-[#74777E] uppercase tracking-wider">Primary Parent / Guardian Contact</div>
                      {activeDossier.parent_name || activeDossier.local_guardian_name ? (
                        <>
                          <div className="font-semibold text-sm text-[#07203C]">
                            {activeDossier.parent_name || activeDossier.local_guardian_name}
                            {(activeDossier.parent_relationship || activeDossier.local_guardian_relationship) && (
                              <span className="text-[#44474D] font-normal text-xs ml-1.5">
                                ({activeDossier.parent_relationship || activeDossier.local_guardian_relationship})
                              </span>
                            )}
                          </div>
                          <div className="text-[#44474D]">
                            <span className="font-semibold text-[#181C1E]">Phone:</span> {activeDossier.parent_phone || activeDossier.local_guardian_phone || 'Not provided'}
                          </div>
                          {(activeDossier.parent_email || activeDossier.local_guardian_email) && (
                            <div className="text-[#44474D]">
                              <span className="font-semibold text-[#181C1E]">Email:</span> {activeDossier.parent_email || activeDossier.local_guardian_email}
                            </div>
                          )}
                          <div className="text-[#44474D]">
                            <span className="font-semibold text-[#181C1E]">Address:</span> {activeDossier.local_guardian_address || 'Permanent residential address on institutional file'}
                          </div>
                        </>
                      ) : (
                        <div className="text-[#74777E] italic py-2">
                          No parent or guardian details recorded for this candidate.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Tab 4: Proctor */}
                {dossierTab === 'proctor' && (
                  <div className="p-4 space-y-3 text-xs text-[#181C1E]">
                    <div className="p-3 bg-[#F0F4F6] rounded-lg border border-[#DFE3E5] space-y-2">
                      <div className="text-[10px] font-bold text-[#74777E] uppercase tracking-wider">Assigned Faculty Proctor</div>
                      {activeDossier.proctor_name || activeDossier.proctor_user_id ? (
                        <>
                          <div className="font-semibold text-sm text-[#07203C]">
                            {activeDossier.proctor_name || 'Assigned Institutional Proctor'}
                            {activeDossier.proctor_department && (
                              <span className="text-[#44474D] font-normal text-xs ml-1.5">
                                (Dept of {activeDossier.proctor_department})
                              </span>
                            )}
                          </div>
                          {activeDossier.proctor_user_id && (
                            <div className="text-[#74777E] font-mono text-[11px]">
                              Proctor Staff ID: {activeDossier.proctor_user_id}
                            </div>
                          )}
                          <div className="text-[#016A62] font-semibold mt-1 flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#016A62]" />
                            <span>Proctor Assignment Active & Verified</span>
                          </div>
                        </>
                      ) : (
                        <div className="space-y-1.5 py-1">
                          <div className="text-[#BA1A1A] font-semibold">Not assigned</div>
                          <p className="text-[11px] text-[#74777E]">
                            No faculty proctor is currently assigned to this student profile. Assign a proctor via Admissions desk.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Tab 5: Audit Log */}
                {dossierTab === 'audit' && (
                  <div className="p-4 space-y-2 text-xs">
                    <span className="text-[10px] font-bold text-[#74777E] uppercase block mb-1">Dossier Audit Entries</span>
                    {priorityHistory.map((entry) => (
                      <div key={entry.id} className="p-2.5 bg-[#F0F4F6] rounded border border-[#DFE3E5] space-y-0.5">
                        <div className="font-semibold text-[#07203C] flex items-center justify-between">
                          <span>{entry.action === 'PRIORITY_UPDATED' ? 'Priority Updated' : 'Priority Assigned'}</span>
                          <span className="font-mono text-[10px]">
                            {entry.oldPriority != null ? `#${entry.oldPriority} -> #${entry.newPriority}` : `#${entry.newPriority}`}
                          </span>
                        </div>
                        {entry.reason && <div className="text-[11px] text-[#44474D]">Reason: {entry.reason}</div>}
                        <span className="font-mono text-[10px] text-[#74777E]">
                          {entry.actorIdentifier} ({entry.actorRole}) · {new Date(entry.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                        </span>
                      </div>
                    ))}
                    {activeDossier.fee_payment_timestamp ? (
                      <div className="p-2.5 bg-[#F0F4F6] rounded border border-[#DFE3E5]">
                        <div className="font-semibold text-[#181C1E]">Fee Submission Recorded</div>
                        <div className="text-[11px] text-[#74777E]">SBI Collect transaction receipt uploaded via portal.</div>
                        <span className="font-mono text-[10px] text-[#74777E]">
                          {new Date(activeDossier.fee_payment_timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                        </span>
                      </div>
                    ) : (
                      <div className="p-2.5 bg-[#F0F4F6] rounded border border-[#DFE3E5]">
                        <div className="font-semibold text-[#74777E]">Fee Submission Pending</div>
                        <div className="text-[11px] text-[#74777E]">No fee receipt has been recorded yet.</div>
                      </div>
                    )}
                    {activeDossier.terms_accepted_at ? (
                      <div className="p-2.5 bg-[#F0F4F6] rounded border border-[#DFE3E5]">
                        <div className="font-semibold text-[#181C1E]">Hostel Terms Cryptographically Signed</div>
                        <div className="text-[11px] text-[#74777E]">Resident accepted 5-clause statutory agreement.</div>
                        <span className="font-mono text-[10px] text-[#74777E]">
                          {new Date(activeDossier.terms_accepted_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                        </span>
                      </div>
                    ) : (
                      <div className="p-2.5 bg-[#F0F4F6] rounded border border-[#DFE3E5]">
                        <div className="font-semibold text-[#BA1A1A]">Terms & Conditions Pending</div>
                        <div className="text-[11px] text-[#74777E]">Student has not yet acknowledged the residency terms.</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-[#DFE3E5] p-6 text-center text-xs text-[#74777E]">
                Select a student record to inspect applicant dossier.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
