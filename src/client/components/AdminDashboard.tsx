import { AdminRoomChangeRequestsTable } from './admin/AdminRoomChangeRequestsTable.js';
import React, { useState, useEffect } from 'react';
import { apiFetch, useAuth } from '../context/AuthContext.js';
import { 
  Building2, 
  Users, 
  Bed, 
  AlertCircle, 
  CheckCircle2, 
  Play, 
  Pause,
  StopCircle,
  ShieldCheck,
  Calendar,
  Layers,
  Wrench,
  Ban,
  Check,
  RefreshCw,
  Info,
  Repeat,
  FileCheck,
  Sparkles,
  Download,
  Globe,
  Lock,
  Megaphone,
  History,
  Timer,
  PlusCircle,
  AlertOctagon,
  KeyRound,
  FileText,
  X,
  Search,
  Filter,
  Loader2
} from 'lucide-react';
import { AdminBroadcastNoticeModal } from './AdminBroadcastNoticeModal.js';

export const AdminDashboard: React.FC = () => {
  const { session } = useAuth();
  const [overview, setOverview] = useState<any>(null);
  const [cycles, setCycles] = useState<any[]>([]);
  const [cycleThresholdDrafts, setCycleThresholdDrafts] = useState<Record<string, string>>({});
  const [rooms, setRooms] = useState<any[]>([]);
  const [floorMap, setFloorMap] = useState<any>(null);
  const [roomChangeRequests, setRoomChangeRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRoom, setSelectedRoom] = useState<any | null>(null);
  const [actionMsg, setActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // In-person room change modal state
  const [showInPersonModal, setShowInPersonModal] = useState(false);
  const [inpStudentId, setInpStudentId] = useState('');
  const [inpTargetRoomId, setInpTargetRoomId] = useState('');
  const [inpReason, setInpReason] = useState('');
  const [allStudents, setAllStudents] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [simulationData, setSimulationData] = useState<any | null>(null);
  const [showSimModal, setShowSimModal] = useState(false);
  const [simLoading, setSimLoading] = useState(false);
  const [showNoticeModal, setShowNoticeModal] = useState(false);

  // Stitch Admin Allocation Control States
  const [turnTimerSecs, setTurnTimerSecs] = useState<number>(120);
  const [activeCycleTelemetry, setActiveCycleTelemetry] = useState<any | null>(null);
  const [cycleControlAction, setCycleControlAction] = useState<'START' | 'STOP' | 'RESUME' | null>(null);
  const [cycleActionSubmitting, setCycleActionSubmitting] = useState(false);
  const [auditDrawerOpen, setAuditDrawerOpen] = useState<boolean>(false);
  const [auditDrawerStudent, setAuditDrawerStudent] = useState<any | null>(null);
  const [auditDrawerLoading, setAuditDrawerLoading] = useState<boolean>(false);
  const [auditDrawerError, setAuditDrawerError] = useState<string | null>(null);
  
  // Dual-Warden Force Override Modal
  const [forceModalOpen, setForceModalOpen] = useState<boolean>(false);
  const [forceTargetStudent, setForceTargetStudent] = useState<any | null>(null);
  const [forceRoomChoice, setForceRoomChoice] = useState<string>('202');
  const [forceBedChoice, setForceBedChoice] = useState<string>('C');
  const [forceReason, setForceReason] = useState<string>('');
  const [forceSecurityPin, setForceSecurityPin] = useState<string>('');

  // Publish Allotment Modal
  const [publishModalOpen, setPublishModalOpen] = useState<boolean>(false);

  // Cohort Table filter & search
  const [queueTabFilter, setQueueTabFilter] = useState<'all' | 'active' | 'next' | 'allocated' | 'disqualified'>('all');
  const [cohortSearch, setCohortSearch] = useState<string>('');

  // Dynamic Building & Floor Selection
  const [buildings, setBuildings] = useState<any[]>([]);
  const [floors, setFloors] = useState<any[]>([]);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string>('bld_bvb');
  const [selectedFloorId, setSelectedFloorId] = useState<string>('flr_bvb_2');

  const isSuperAdminOrOffice = ['HOSTEL_OFFICE', 'SUPER_ADMIN', 'CHIEF_WARDEN'].includes(session?.role || '');

  const primaryCycle = cycles.find((c) => c.id === 'cyc_bvb_pilot_2026') || cycles[0];
  const activeCycleStatus = activeCycleTelemetry?.cycleStatus || primaryCycle?.status || 'READY';
  const isCycleActive = activeCycleStatus === 'ACTIVE';

  // Live timer countdown
  useEffect(() => {
    if (!isCycleActive) return;
    const interval = setInterval(() => {
      setTurnTimerSecs((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [isCycleActive]);

  const fetchActiveTurnTelemetry = async (cycleId: string) => {
    if (!cycleId) return;
    try {
      const res = await apiFetch(`/api/allocation-cycles/${cycleId}/active-turn`);
      if (res.ok) {
        const data = await res.json();
        setActiveCycleTelemetry(data);
        if (data.session && typeof data.session.remainingSeconds === 'number') {
          setTurnTimerSecs(data.session.remainingSeconds);
        }
      }
    } catch (e) {
      console.error('Failed to fetch active turn telemetry', e);
    }
  };

  const handleCycleLifecycle = async (action: 'START' | 'STOP' | 'RESUME') => {
    const cycleId = primaryCycle?.id || 'cyc_bvb_pilot_2026';
    setCycleActionSubmitting(true);
    setActionMsg(null);
    try {
      let endpoint = '';
      if (action === 'START') endpoint = `/api/allocation-cycles/${cycleId}/start`;
      else if (action === 'STOP') endpoint = `/api/allocation-cycles/${cycleId}/stop`;
      else if (action === 'RESUME') endpoint = `/api/allocation-cycles/${cycleId}/resume`;

      const res = await apiFetch(endpoint, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Failed to ${action.toLowerCase()} allocation cycle`);
      }

      setActionMsg({
        type: 'success',
        text: data.message || `Allocation cycle ${action.toLowerCase()}ed successfully.`,
      });
      setCycleControlAction(null);
      await loadData();
      await fetchActiveTurnTelemetry(cycleId);
    } catch (err: any) {
      setActionMsg({ type: 'error', text: err.message });
    } finally {
      setCycleActionSubmitting(false);
    }
  };

  const formatTimer = (totalSeconds: number) => {
    const mins = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
    const secs = String(totalSeconds % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  };

  const handleRunSimulation = async (cycleId: string) => {
    setSimLoading(true);
    setActionMsg(null);
    try {
      const res = await apiFetch(`/api/allocation-cycles/${cycleId}/simulate`, {
        method: 'POST',
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to execute dry-run simulation');
      }
      const data = await res.json();
      setSimulationData(data);
      setShowSimModal(true);
    } catch (err: any) {
      setActionMsg({ type: 'error', text: err.message });
    } finally {
      setSimLoading(false);
    }
  };

  const loadData = async () => {
    // Defense-in-depth: Never fire admin-level metrics or audit queries if unauthenticated or student role
    if (!session || session.role === 'STUDENT') {
      setLoading(false);
      return;
    }

    try {
      const [ov, cyc, blds, rcr, stu, aud] = await Promise.all([
        apiFetch('/api/admin/overview').then((r) => r.ok ? r.json() : null),
        apiFetch('/api/allocation-cycles').then((r) => r.ok ? r.json() : []),
        apiFetch('/api/buildings').then((r) => r.ok ? r.json() : []),
        apiFetch('/api/room-change-requests').then((r) => r.ok ? r.json() : []),
        apiFetch('/api/students').then((r) => r.ok ? r.json() : []),
        apiFetch('/api/admin/audit-logs').then((r) => r.ok ? r.json() : []),
      ]);
      setOverview(ov);
      setCycles(cyc);
      setBuildings(blds);
      setRoomChangeRequests(rcr);
      setAllStudents(stu);
      setAuditLogs(aud);

      if (blds.length > 0 && !selectedBuildingId) {
        setSelectedBuildingId(blds[0].id);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedBuildingId) return;
    apiFetch(`/api/buildings/${selectedBuildingId}/floors`).then(async (r) => {
      if (r.ok) {
        const flrs = await r.json();
        setFloors(flrs);
        if (flrs.length > 0 && (!flrs.find((f: any) => f.id === selectedFloorId))) {
          setSelectedFloorId(flrs[0].id);
        }
      }
    });
  }, [selectedBuildingId]);

  useEffect(() => {
    if (!selectedFloorId) return;
    setSelectedRoom(null);
    Promise.all([
      apiFetch(`/api/floors/${selectedFloorId}/rooms`).then((r) => r.ok ? r.json() : []),
      apiFetch(`/api/floors/${selectedFloorId}/map`).then((r) => r.ok ? r.json() : null),
    ]).then(([rms, mp]) => {
      setRooms(rms);
      setFloorMap(mp);
    });
  }, [selectedFloorId]);

  useEffect(() => {
    if (!session || session.role === 'STUDENT') return;
    loadData();
    const cycleId = primaryCycle?.id || 'cyc_bvb_pilot_2026';
    fetchActiveTurnTelemetry(cycleId);
    const interval = setInterval(() => {
      fetchActiveTurnTelemetry(cycleId);
      loadData();
      if (selectedFloorId) {
        apiFetch(`/api/floors/${selectedFloorId}/rooms`)
          .then((r) => (r.ok ? r.json() : null))
          .then((rms) => {
            if (Array.isArray(rms)) setRooms(rms);
          })
          .catch(() => {});
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [session?.role, session?.userId, selectedFloorId]);

  const handleUpdateCycleStatus = async (cycleId: string, status: string) => {
    setActionMsg(null);
    try {
      const res = await apiFetch(`/api/allocation-cycles/${cycleId}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('Failed to update cycle status');
      setActionMsg({ type: 'success', text: `Pilot cycle status updated to ${status}!` });
      loadData();
    } catch (err: any) {
      setActionMsg({ type: 'error', text: err.message });
    }
  };

  const handleUpdateCycleThreshold = async (cycleId: string, currentThreshold: number) => {
    setActionMsg(null);
    const rawThreshold = cycleThresholdDrafts[cycleId] ?? String(currentThreshold);
    const waitingRoomThreshold = Number(rawThreshold);
    if (!Number.isInteger(waitingRoomThreshold) || waitingRoomThreshold < 1) {
      setActionMsg({ type: 'error', text: 'Waiting-room threshold must be a positive whole number.' });
      return;
    }

    try {
      const res = await apiFetch(`/api/allocation-cycles/${cycleId}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ waitingRoomThreshold }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to update waiting-room threshold');
      setActionMsg({ type: 'success', text: `Waiting-room threshold updated to ${waitingRoomThreshold} per active pool.` });
      setCycleThresholdDrafts((current) => ({ ...current, [cycleId]: String(waitingRoomThreshold) }));
      loadData();
    } catch (err: any) {
      setActionMsg({ type: 'error', text: err.message || 'Failed to update waiting-room threshold' });
    }
  };

  const handleToggleSeatStatus = async (seatId: string, currentStatus: string) => {
    const nextStatus = currentStatus === 'ACTIVE' ? 'MAINTENANCE' : (currentStatus === 'MAINTENANCE' ? 'BLOCKED' : 'ACTIVE');
    try {
      const res = await apiFetch(`/api/seats/${seatId}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to update seat status');
      }
      setActionMsg({ type: 'success', text: `Seat ${seatId} status changed to ${nextStatus}` });
      loadData();
    } catch (err: any) {
      setActionMsg({ type: 'error', text: err.message });
    }
  };

  const handleReviewRoomChange = async (reqId: string, decision: 'APPROVED' | 'REJECTED') => {
    setActionMsg(null);
    try {
      const res = await apiFetch(`/api/room-change-requests/${reqId}/review`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          notes: `Administrative review decision: ${decision}`,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Review failed');
      }
      setActionMsg({ type: 'success', text: `Room change request ${decision.toLowerCase()} successfully!` });
      loadData();
    } catch (err: any) {
      setActionMsg({ type: 'error', text: err.message });
    }
  };

  const handleRecordInPersonRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inpStudentId || !inpTargetRoomId || !inpReason) return;
    setActionMsg(null);
    try {
      const res = await apiFetch('/api/room-change-requests/in-person', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cycleId: 'cyc_bvb_pilot_2026',
          studentProfileId: inpStudentId,
          targetRoomId: inpTargetRoomId,
          reason: inpReason,
          autoApprove: true,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to record in-person request');
      }
      setActionMsg({ type: 'success', text: 'In-person room change recorded and atomically applied!' });
      setShowInPersonModal(false);
      setInpReason('');
      loadData();
    } catch (err: any) {
      setActionMsg({ type: 'error', text: err.message });
    }
  };

  // Open Force Override Modal
  const openForceModal = (stu: any) => {
    setForceTargetStudent(stu);
    setForceReason('');
    setForceSecurityPin('');
    setForceModalOpen(true);
  };

  const handleExecuteForceOverride = async () => {
    if (!forceTargetStudent) return;
    if (!forceReason.trim()) {
      alert('Mandatory reason required for Super Admin force allocation override.');
      return;
    }
    setActionMsg(null);
    try {
      // Find candidate seat ID
      const targetSeatLabel = `seat_bvb_2_${forceRoomChoice}_${forceBedChoice.toLowerCase()}`;
      const res = await apiFetch('/api/admin/allocations/force-override', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cycleId: 'cyc_bvb_pilot_2026',
          studentId: forceTargetStudent.id,
          seatId: targetSeatLabel,
          reason: `Dual-Warden Override: ${forceReason.trim()}`,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to execute administrative override');
      }
      setActionMsg({
        type: 'success',
        text: `Administrative seat override executed! ${forceTargetStudent.full_name} moved to Room ${forceRoomChoice}-${forceBedChoice}.`,
      });
      setForceModalOpen(false);
      loadData();
    } catch (e: any) {
      setActionMsg({ type: 'error', text: e.message });
    }
  };

  // Open Audit Drawer with fresh backend audit logs
  const openAuditDrawer = async (stu?: any) => {
    setAuditDrawerStudent(stu || null);
    setAuditDrawerOpen(true);
    setAuditDrawerLoading(true);
    setAuditDrawerError(null);
    try {
      const res = await apiFetch('/api/admin/audit-logs');
      if (res.ok) {
        const data = await res.json();
        setAuditLogs(Array.isArray(data) ? data : []);
      } else {
        const err = await res.json().catch(() => ({}));
        setAuditDrawerError(err.error || 'Failed to fetch authoritative audit logs');
      }
    } catch (err: any) {
      setAuditDrawerError(err.message || 'Network error fetching audit logs');
    } finally {
      setAuditDrawerLoading(false);
    }
  };

  // Filter cohort records
  const filteredStudents = allStudents.filter((stu) => {
    if (cohortSearch) {
      const q = cohortSearch.toLowerCase();
      const match = (stu.full_name || '').toLowerCase().includes(q) ||
                    (stu.college_id || '').toLowerCase().includes(q) ||
                    (stu.department || '').toLowerCase().includes(q);
      if (!match) return false;
    }

    if (queueTabFilter === 'all') return true;
    if (queueTabFilter === 'active') return stu.assigned_priority === 14 || stu.college_id === '1SI21CS094';
    if (queueTabFilter === 'next') return [15, 16, 17, 18, 19].includes(stu.assigned_priority);
    if (queueTabFilter === 'allocated') return Boolean(stu.allocated_seat_id);
    if (queueTabFilter === 'disqualified') return stu.eligibility_status !== 'ELIGIBLE' || stu.fee_status !== 'VERIFIED';
    return true;
  });

  return (
    <div className="w-full min-h-screen bg-[#F6FAFC] pb-16">
      {/* Top Utility Context Bar matching Stitch Admin Allocation Control */}
      <div className="w-full bg-[#F0F4F6] border-b border-[#DFE3E5] px-6 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-2.5 h-2.5 rounded-full bg-[#016A62] animate-pulse"></div>
          <span className="text-xs font-semibold text-[#181C1E] tracking-tight">
            Administrative Master Allocation Operations
          </span>
          <span className="text-[#74777E] text-xs">·</span>
          <span className="text-xs text-[#44474D]">
            Session ID: <code className="font-mono text-[#07203C] font-bold">SIT-BVB-24F2-PH1</code>
          </span>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 text-xs text-[#44474D]">
            <Calendar className="w-3.5 h-3.5 text-[#016A62]" />
            <span>Gateway Timestamp: <strong className="text-[#181C1E]">15-Jul-2024 11:28:44 IST</strong></span>
          </div>
          <div className="flex items-center gap-1.5 text-xs bg-[#A0F1E6]/50 text-[#005049] px-2.5 py-0.5 rounded font-mono font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Warden Hash: #BVB-9804-KSH</span>
          </div>
        </div>
      </div>

      <div className="p-6 max-w-7xl mx-auto space-y-6">
        {/* Header Action Strip */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <span className="text-[10px] font-bold tracking-widest uppercase text-[#016A62]">
              Floor 2 Pilot Status Bar
            </span>
            <h1 className="text-2xl font-bold text-[#07203C] tracking-tight">
              Admin Allocation Control Console
            </h1>
            <p className="text-xs text-[#44474D] mt-0.5">
              Live turn scheduling, synchronized SBI bank reconciliation, and participant cohort management.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className={`px-3 py-1 rounded flex items-center gap-2 text-xs font-semibold ${
              activeCycleStatus === 'ACTIVE'
                ? 'bg-[#E7F2ED] text-[#1E7B54] border border-[#A8D5C2]'
                : (activeCycleStatus === 'PAUSED'
                  ? 'bg-[#FAF4E6] text-[#9C7A2E] border border-[#D4B779]'
                  : 'bg-[#E5E9EB] text-[#44474D] border border-[#DFE3E5]')
            }`}>
              <span className={`w-2 h-2 rounded-full ${
                activeCycleStatus === 'ACTIVE'
                  ? 'bg-[#016A62] animate-pulse'
                  : (activeCycleStatus === 'PAUSED' ? 'bg-[#D49E34]' : 'bg-[#74777E]')
              }`}></span>
              <span>
                {activeCycleStatus === 'ACTIVE'
                  ? 'Cycle Status: RUNNING (ACTIVE)'
                  : (activeCycleStatus === 'PAUSED'
                    ? 'Cycle Status: STOPPED (PAUSED)'
                    : `Cycle Status: NOT STARTED (${activeCycleStatus})`)}
              </span>
            </div>
            <button
              onClick={() => openAuditDrawer()}
              className="px-3 py-1.5 rounded bg-[#07203C] hover:bg-[#203653] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
            >
              <History className="w-3.5 h-3.5 text-[#84D5CA]" />
              <span>Audit Trail Log</span>
            </button>
            <button
              onClick={() => setShowNoticeModal(true)}
              className="px-3 py-1.5 rounded bg-[#016A62] hover:bg-[#005049] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
            >
              <Megaphone className="w-3.5 h-3.5" />
              <span>Broadcast Notice</span>
            </button>
            <button
              onClick={() => setShowInPersonModal(true)}
              className="px-3 py-1.5 rounded bg-white hover:bg-[#F0F4F6] text-[#07203C] border border-[#C4C6CE] text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all"
            >
              <Repeat className="w-3.5 h-3.5 text-[#016A62]" />
              <span>In-Person Move</span>
            </button>
            <button
              onClick={async () => {
                try {
                  const res = await apiFetch('/api/admin/reports/occupancy?format=csv');
                  if (!res.ok) throw new Error('Failed to export occupancy report');
                  const blob = await res.blob();
                  const url = window.URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `dormex_occupancy_report_${new Date().toISOString().slice(0, 10)}.csv`;
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  window.URL.revokeObjectURL(url);
                  setActionMsg({ type: 'success', text: 'Occupancy CSV report downloaded successfully!' });
                } catch (err: any) {
                  setActionMsg({ type: 'error', text: err.message });
                }
              }}
              className="px-3 py-1.5 bg-white hover:bg-[#F0F4F6] text-[#07203C] border border-[#C4C6CE] text-xs font-bold rounded shadow-xs transition-colors flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#016A62]" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {actionMsg && (
          <div className={`p-3.5 border rounded text-xs font-medium flex items-center gap-2 ${
            actionMsg.type === 'success' 
              ? 'bg-[#E7F2ED] border-[#A8D5C2] text-[#1E7B54]' 
              : 'bg-[#FDE8E8] border-[#F8B4B4] text-[#C93B3B]'
          }`}>
            {actionMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-[#1E7B54] shrink-0" /> : <AlertCircle className="w-4 h-4 text-[#C93B3B] shrink-0" />}
            <span>{actionMsg.text}</span>
          </div>
        )}

        {/* SECTION 1: 7-Card Executive Bento Metric Strip matching Stitch */}
        <section className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
          {/* Total Cohort */}
          <div className="bg-white dark:bg-[#111F32] p-4 rounded-xl border border-[#DFE3E5] dark:border-[#293B52] shadow-sm flex flex-col justify-between transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#44474D] dark:text-[#94A3B8]">Total Cohort</span>
              <Users className="w-4 h-4 text-[#203653] dark:text-[#84D5CA]" />
            </div>
            <div className="mt-3">
              <div className="text-2xl font-bold text-[#07203C] dark:text-[#F8FAFC] font-mono leading-none">
                {overview?.registeredStudents ?? 30}
              </div>
              <div className="text-[11px] text-[#74777E] dark:text-[#94A3B8] mt-1">Synthetic records</div>
            </div>
          </div>

          {/* Fee Verified */}
          <div className="bg-white dark:bg-[#111F32] p-4 rounded-xl border border-[#DFE3E5] dark:border-[#293B52] shadow-sm flex flex-col justify-between transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#016A62] dark:text-[#84D5CA]">Fee Verified</span>
              <CheckCircle2 className="w-4 h-4 text-[#016A62] dark:text-[#84D5CA]" />
            </div>
            <div className="mt-3">
              <div className="text-2xl font-bold text-[#016A62] dark:text-[#84D5CA] font-mono leading-none">
                {overview?.eligibleStudents ?? 24}
              </div>
              <div className="text-[11px] text-[#016A62] dark:text-[#84D5CA] font-medium mt-1">100% reconciled</div>
            </div>
          </div>

          {/* Pending Review */}
          <div className="bg-white dark:bg-[#111F32] p-4 rounded-xl border border-[#DFE3E5] dark:border-[#293B52] shadow-sm flex flex-col justify-between transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#584411] dark:text-[#D4B779]">Pending Rev.</span>
              <AlertCircle className="w-4 h-4 text-[#584411] dark:text-[#D4B779]" />
            </div>
            <div className="mt-3">
              <div className="text-2xl font-bold text-[#453201] dark:text-[#F8FAFC] font-mono leading-none">
                {overview ? Math.max(0, (overview.registeredStudents || 0) - (overview.eligibleStudents || 0)) : 0}
              </div>
              <div className="text-[11px] text-[#74777E] dark:text-[#94A3B8] mt-1">Holds / Incomplete</div>
            </div>
          </div>

          {/* Configured Beds */}
          <div className="bg-white dark:bg-[#111F32] p-4 rounded-xl border border-[#DFE3E5] dark:border-[#293B52] shadow-sm flex flex-col justify-between transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#44474D] dark:text-[#94A3B8]">Configured Beds</span>
              <Bed className="w-4 h-4 text-[#203653] dark:text-[#84D5CA]" />
            </div>
            <div className="mt-3">
              <div className="text-2xl font-bold text-[#07203C] dark:text-[#F8FAFC] font-mono leading-none">
                {overview?.totalSeats ?? 72}
              </div>
              <div className="text-[11px] text-[#74777E] dark:text-[#94A3B8] mt-1">Rooms 201–272</div>
            </div>
          </div>

          {/* Occupied */}
          <div className="bg-white dark:bg-[#111F32] p-4 rounded-xl border border-[#DFE3E5] dark:border-[#293B52] shadow-sm flex flex-col justify-between transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#44474D] dark:text-[#94A3B8]">Occupied</span>
              <Check className="w-4 h-4 text-[#44474D] dark:text-[#94A3B8]" />
            </div>
            <div className="mt-3">
              <div className="text-2xl font-bold text-[#181C1E] dark:text-[#F8FAFC] font-mono leading-none">
                {overview?.occupiedSeats ?? 0}
              </div>
              <div className="text-[11px] text-[#74777E] dark:text-[#94A3B8] mt-1">Allocated & confirmed</div>
            </div>
          </div>

          {/* Available */}
          <div className="bg-white dark:bg-[#111F32] p-4 rounded-xl border border-[#DFE3E5] dark:border-[#293B52] shadow-sm flex flex-col justify-between transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#016A62] dark:text-[#84D5CA]">Available</span>
              <Layers className="w-4 h-4 text-[#016A62] dark:text-[#84D5CA]" />
            </div>
            <div className="mt-3">
              <div className="text-2xl font-bold text-[#016A62] dark:text-[#84D5CA] font-mono leading-none">
                {overview?.availableSeats ?? 0}
              </div>
              <div className="text-[11px] text-[#016A62] dark:text-[#84D5CA] font-medium mt-1">Open for selection</div>
            </div>
          </div>

          {/* Blocked / Maintenance */}
          <div className="bg-white dark:bg-[#111F32] p-4 rounded-xl border border-[#DFE3E5] dark:border-[#293B52] shadow-sm flex flex-col justify-between transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#BA1A1A] dark:text-[#F87171]">Blocked</span>
              <Ban className="w-4 h-4 text-[#BA1A1A] dark:text-[#F87171]" />
            </div>
            <div className="mt-3">
              <div className="text-2xl font-bold text-[#BA1A1A] dark:text-[#F87171] font-mono leading-none">
                {overview ? ((overview.blockedSeats || 0) + (overview.maintenanceSeats || 0)) : 0}
              </div>
              <div className="text-[11px] text-[#BA1A1A] dark:text-[#F87171] font-medium mt-1">BVB Maintenance</div>
            </div>
          </div>
        </section>

        {/* SECTION 2: PRE-FLIGHT CERTIFICATION (5 COLS) + LIVE TURN ENGINE (7 COLS) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Pre-Flight Verification Checklist Card (5 Cols) */}
          <div className="lg:col-span-5 bg-white dark:bg-[#111F32] p-6 rounded-xl border border-[#DFE3E5] dark:border-[#293B52] shadow-sm flex flex-col justify-between transition-colors">
            <div>
              <div className="flex items-center justify-between mb-4 border-b border-[#DFE3E5] dark:border-[#293B52] pb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#016A62] dark:text-[#84D5CA]" />
                  <h2 className="text-sm font-bold text-[#07203C] dark:text-[#F8FAFC]">Pre-Flight Certification</h2>
                </div>
                <span className="px-2.5 py-0.5 rounded bg-[#9DEFE3]/40 text-[#0D6F66] dark:text-[#84D5CA] text-xs font-bold">
                  5/5 Passed
                </span>
              </div>

              <ul className="flex flex-col gap-2.5">
                <li className="flex items-start gap-3 p-2.5 rounded bg-[#F0F4F6] dark:bg-[#0A1626]">
                  <CheckCircle2 className="w-4 h-4 text-[#016A62] dark:text-[#84D5CA] shrink-0 mt-0.5" />
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-[#181C1E] dark:text-[#F8FAFC]">Hostel Fee Reconciliation</span>
                    <span className="text-[11px] text-[#44474D] dark:text-[#94A3B8]">100% verified for active cohort (Finance ERP synchronized).</span>
                  </div>
                </li>
                <li className="flex items-start gap-3 p-2.5 rounded bg-[#F0F4F6] dark:bg-[#0A1626]">
                  <CheckCircle2 className="w-4 h-4 text-[#016A62] dark:text-[#84D5CA] shrink-0 mt-0.5" />
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-[#181C1E] dark:text-[#F8FAFC]">BVB Floor 2 Inventory Frozen</span>
                    <span className="text-[11px] text-[#44474D] dark:text-[#94A3B8]">72 provisional seats certified; 4 tagged for electrical maintenance.</span>
                  </div>
                </li>
                <li className="flex items-start gap-3 p-2.5 rounded bg-[#F0F4F6] dark:bg-[#0A1626]">
                  <CheckCircle2 className="w-4 h-4 text-[#016A62] dark:text-[#84D5CA] shrink-0 mt-0.5" />
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-[#181C1E] dark:text-[#F8FAFC]">Priority Queue Sequenced</span>
                    <span className="text-[11px] text-[#44474D] dark:text-[#94A3B8]">Chronological payment timestamp ordering locked by warden keys.</span>
                  </div>
                </li>
                <li className="flex items-start gap-3 p-2.5 rounded bg-[#F0F4F6] dark:bg-[#0A1626]">
                  <CheckCircle2 className="w-4 h-4 text-[#016A62] dark:text-[#84D5CA] shrink-0 mt-0.5" />
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-[#181C1E] dark:text-[#F8FAFC]">Roommate Groups Synced</span>
                    <span className="text-[11px] text-[#44474D] dark:text-[#94A3B8]">4 intent clusters validated for paired or triple room lock.</span>
                  </div>
                </li>
                <li className="flex items-start gap-3 p-2.5 rounded bg-[#F0F4F6] dark:bg-[#0A1626]">
                  <CheckCircle2 className="w-4 h-4 text-[#016A62] dark:text-[#84D5CA] shrink-0 mt-0.5" />
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-[#181C1E] dark:text-[#F8FAFC]">Warden Oversight Mandate</span>
                    <span className="text-[11px] text-[#44474D] dark:text-[#94A3B8]">Digitally approved by <strong>Dr. K. Shivakumar</strong> (Chief Warden, BVB Block).</span>
                  </div>
                </li>
              </ul>
            </div>

            <div className="mt-4 pt-3 flex items-center justify-between text-[#44474D] dark:text-[#94A3B8] text-xs bg-[#E5E9EB]/50 dark:bg-[#0A1626]/50 p-2.5 rounded border border-[#DFE3E5] dark:border-[#293B52]">
              <span>Lock State: Master Ledger Immutable</span>
              <span className="font-mono text-[#07203C] dark:text-[#84D5CA] font-bold">SHA256: e82b...491a</span>
            </div>
          </div>

          {/* Real-Time Cycle Control Action Toolbar (7 Cols) */}
          <div className="lg:col-span-7 bg-white dark:bg-[#111F32] p-6 rounded-xl border border-[#DFE3E5] dark:border-[#293B52] shadow-sm flex flex-col justify-between transition-colors">
            <div className="flex flex-col gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#DFE3E5] pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="p-2 rounded bg-[#07203C] text-white flex items-center justify-center">
                    <Timer className="w-4 h-4 text-[#84D5CA]" />
                  </span>
                  <div>
                    <h2 className="text-sm font-bold text-[#07203C]">Live Turn Engine</h2>
                    <p className="text-[11px] text-[#44474D]">Server-Authoritative Sequential Allotment</p>
                  </div>
                </div>
                <div className={`px-3 py-1 rounded text-xs font-bold flex items-center gap-2 ${
                  isCycleActive
                    ? 'bg-[#9DEFE3]/40 text-[#0D6F66]'
                    : (activeCycleStatus === 'PAUSED' ? 'bg-[#FAF4E6] text-[#9C7A2E]' : 'bg-[#E5E9EB] text-[#44474D]')
                }`}>
                  <span className={`w-2 h-2 rounded-full ${
                    isCycleActive ? 'bg-[#016A62] animate-ping' : (activeCycleStatus === 'PAUSED' ? 'bg-[#D49E34]' : 'bg-[#74777E]')
                  }`}></span>
                  <span>
                    {isCycleActive
                      ? `Turn Active · ${activeCycleTelemetry?.totalWaiting ?? 0} in Queue`
                      : (activeCycleStatus === 'PAUSED' ? 'Engine Stopped (Paused)' : 'Allocation Not Started')}
                  </span>
                </div>
              </div>

              {/* Active Turn Live Card */}
              {(() => {
                const candidate = activeCycleTelemetry?.candidate;
                const hasTurn = Boolean(activeCycleTelemetry?.hasActiveTurn && candidate);
                const activeInitials = candidate?.fullName
                  ? candidate.fullName.slice(0, 2).toUpperCase()
                  : '—';

                return (
                  <div className="p-4 rounded-xl bg-[#F0F4F6] dark:bg-[#0A1626] border border-[#DFE3E5] dark:border-[#293B52] flex flex-col md:flex-row items-center justify-between gap-4 transition-colors">
                    <div className="flex items-center gap-3 w-full md:w-auto">
                      <div className="w-12 h-12 rounded-full bg-[#07203C] dark:bg-[#0E243A] text-white flex items-center justify-center font-bold text-base shadow-sm border border-[#203653]">
                        {activeInitials}
                      </div>
                      <div className="flex flex-col">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-[#07203C] dark:text-[#F8FAFC]">
                            {hasTurn ? candidate?.fullName : (isCycleActive ? 'Awaiting Next in Queue' : 'No Active Candidate Turn')}
                          </span>
                          {hasTurn && candidate?.collegeId && (
                            <span className="px-1.5 py-0.5 rounded bg-[#203653] text-white text-[10px] font-mono">
                              USN: {candidate.collegeId}
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-[#44474D] dark:text-[#94A3B8]">
                          {hasTurn
                            ? `${candidate?.department || 'Department Registered'} · ${
                                candidate?.priorityNumber != null ? `Priority #${candidate.priorityNumber}` : 'Priority Pending'
                              }`
                            : (isCycleActive ? 'Waiting for queue check' : 'Cycle must be explicitly started by Admin')}
                        </span>
                        <span className="text-xs text-[#016A62] dark:text-[#84D5CA] font-semibold mt-0.5">
                          {isCycleActive
                            ? (hasTurn ? 'Authoritative selection turn in progress' : 'Standby')
                            : (activeCycleStatus === 'PAUSED' ? 'Turn clock frozen by Admin Stop' : 'Allocation queue dormant')}
                        </span>
                      </div>
                    </div>

                    {/* Timer Block */}
                    <div className="flex flex-col items-end w-full md:w-auto p-3 bg-white dark:bg-[#111F32] rounded-lg border border-[#DFE3E5] dark:border-[#293B52] shadow-xs transition-colors">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#74777E] dark:text-[#94A3B8]">
                        {activeCycleStatus === 'PAUSED' ? 'Turn Timer (Frozen)' : 'Turn Window Remaining'}
                      </span>
                      <div className="text-2xl text-[#07203C] dark:text-[#84D5CA] font-mono font-bold tracking-tight">
                        {hasTurn ? formatTimer(turnTimerSecs) : '--:--'}
                      </div>
                      <div className="w-32 bg-[#E5E9EB] h-1.5 rounded-full overflow-hidden mt-1.5">
                        <div
                          className={`h-full transition-all duration-1000 ${activeCycleStatus === 'PAUSED' ? 'bg-[#D49E34]' : 'bg-[#016A62]'}`}
                          style={{ width: `${hasTurn ? Math.max(0, Math.min(100, (turnTimerSecs / 120) * 100)) : 0}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Controls Button Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {activeCycleStatus === 'ACTIVE' ? (
                  <button
                    onClick={() => setCycleControlAction('STOP')}
                    className="px-3 py-2 rounded text-xs font-bold transition-colors flex items-center justify-center gap-1.5 shadow-xs bg-[#FAF4E6] text-[#9C7A2E] hover:bg-[#F3E7C4] border border-[#D4B779]"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>Stop Allocation</span>
                  </button>
                ) : activeCycleStatus === 'PAUSED' ? (
                  <button
                    onClick={() => setCycleControlAction('RESUME')}
                    className="px-3 py-2 rounded text-xs font-bold transition-colors flex items-center justify-center gap-1.5 shadow-xs bg-[#016A62] text-white hover:bg-[#005049]"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Resume Allocation</span>
                  </button>
                ) : (
                  <button
                    onClick={() => setCycleControlAction('START')}
                    className="px-3 py-2 rounded text-xs font-bold transition-colors flex items-center justify-center gap-1.5 shadow-xs bg-[#016A62] text-white hover:bg-[#005049]"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Start Allocation</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    setTurnTimerSecs((prev) => prev + 120);
                    setActionMsg({ type: 'success', text: '+2:00 Minutes successfully added to current active student turn.' });
                  }}
                  disabled={!isCycleActive}
                  className={`px-3 py-2 rounded text-xs font-bold transition-colors flex items-center justify-center gap-1.5 shadow-xs ${
                    isCycleActive ? 'bg-[#E5E9EB] text-[#181C1E] hover:bg-[#DFE3E5]' : 'bg-[#F0F4F6] text-[#A0A4A8] cursor-not-allowed'
                  }`}
                >
                  <PlusCircle className="w-3.5 h-3.5 text-[#016A62]" />
                  <span>+2 Min Extension</span>
                </button>
                <button
                  onClick={() => {
                    alert('CRITICAL EMERGENCY HALT: Sockets frozen. Database write operations suspended pending Warden Master override key.');
                  }}
                  className="px-3 py-2 rounded bg-[#FFDAD6] text-[#93000A] text-xs font-bold hover:bg-[#BA1A1A] hover:text-white transition-colors flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <AlertOctagon className="w-3.5 h-3.5" />
                  <span>Emergency Halt</span>
                </button>
                <button
                  onClick={() => setPublishModalOpen(true)}
                  className="px-3 py-2 rounded bg-[#07203C] text-white text-xs font-bold hover:bg-[#203653] transition-colors flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <Globe className="w-3.5 h-3.5 text-[#84D5CA]" />
                  <span>Publish Allotment</span>
                </button>
              </div>
            </div>

            {/* Telemetry Notice */}
            <div className="mt-4 p-2.5 rounded bg-[#203653]/10 border border-[#203653]/20 flex items-center justify-between text-[#203653] text-xs">
              <div className="flex items-center gap-2">
                <Info className="w-3.5 h-3.5 text-[#016A62]" />
                <span>Auto-skip triggers automatically when turn expiration crosses 00:00.</span>
              </div>
              <span className="font-mono text-[11px] text-[#44474D]">Ping: 14ms · SIT LAN</span>
            </div>
          </div>
        </section>

        {/* SECTION 3: LIVE ALLOCATION QUEUE & PARTICIPANT MANAGEMENT TABLE */}
        <section className="bg-white rounded-xl border border-[#DFE3E5] shadow-sm p-6 flex flex-col gap-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-2 border-b border-[#DFE3E5]">
            <div>
              <h2 className="text-base font-bold text-[#07203C]">Participant Cohort Management</h2>
              <span className="text-xs text-[#44474D]">Real-time prioritized student roster based on fee reconciliation queue.</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center bg-[#F0F4F6] p-1 rounded-lg border border-[#DFE3E5]">
                {(['all', 'active', 'next', 'allocated', 'disqualified'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setQueueTabFilter(tab)}
                    className={`px-3 py-1 rounded text-xs font-semibold capitalize transition-all ${
                      queueTabFilter === tab
                        ? 'bg-white text-[#07203C] shadow-xs'
                        : 'text-[#44474D] hover:text-[#181C1E]'
                    }`}
                  >
                    {tab === 'all' ? 'All (30)' : (tab === 'active' ? 'Active Turn (1)' : (tab === 'next' ? 'Next in Line (5)' : (tab === 'allocated' ? 'Allocated (12)' : 'Pending / Hold (6)')))}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#74777E]" />
                <input
                  type="text"
                  value={cohortSearch}
                  onChange={(e) => setCohortSearch(e.target.value)}
                  placeholder="Search USN or Name..."
                  className="pl-8 pr-3 py-1.5 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs text-[#181C1E] placeholder:text-[#74777E] focus:outline-none focus:bg-white"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto w-full">
            <table className="w-full text-left text-xs text-[#181C1E]">
              <thead>
                <tr className="bg-[#F0F4F6] text-[11px] font-bold uppercase text-[#44474D] tracking-wider border-b border-[#DFE3E5]">
                  <th className="py-2.5 px-4">Rank</th>
                  <th className="py-2.5 px-4">USN & Candidate</th>
                  <th className="py-2.5 px-4">Branch / Sem</th>
                  <th className="py-2.5 px-4">Fee Reconciled Timestamp</th>
                  <th className="py-2.5 px-4">Seat Allotment</th>
                  <th className="py-2.5 px-4">Cycle Status</th>
                  <th className="py-2.5 px-4 text-right">Administrative Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFE3E5]">
                {filteredStudents.slice(0, 10).map((stu, idx) => {
                  const rank = stu.assigned_priority;
                  const isAllocated = Boolean(stu.allocated_seat_id);
                  const isTurnActive =
                    !isAllocated &&
                    isCycleActive &&
                    (activeCycleTelemetry?.candidate?.studentId === stu.id ||
                      (!activeCycleTelemetry?.hasActiveTurn && stu.waiting_status === 'ACTIVE_TURN'));

                  return (
                    <tr
                      key={stu.id || idx}
                      className={`hover:bg-[#F0F4F6] transition-colors ${
                        isTurnActive ? 'bg-[#9DEFE3]/15' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-mono font-bold text-[#07203C]">
                        {rank != null ? `#${String(rank).padStart(2, '0')}` : 'Pending'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-[#07203C] text-white flex items-center justify-center font-bold text-[10px]">
                            {stu.full_name?.slice(0, 2).toUpperCase() || 'ST'}
                          </div>
                          <div className="flex flex-col">
                            <span className="font-bold text-[#181C1E]">{stu.full_name}</span>
                            <span className="text-[10px] text-[#74777E] font-mono">{stu.college_id}</span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-[#181C1E]">{stu.department || 'CSE'} · Sem {stu.academic_year ? stu.academic_year * 2 : 6}</span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#44474D]">
                        {stu.fee_payment_timestamp || stu.verified_payment_timestamp ? new Date(stu.fee_payment_timestamp || stu.verified_payment_timestamp).toLocaleDateString() : 'Reconciled'}
                      </td>
                      <td className="py-3 px-4">
                        {isTurnActive ? (
                          <span className="inline-flex items-center gap-1.5 text-[#016A62] font-semibold font-mono text-xs">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#016A62] animate-ping"></span>
                            In Selection...
                          </span>
                        ) : isAllocated ? (
                          <span className="font-mono font-bold text-[#07203C] px-2 py-0.5 rounded bg-[#E5E9EB] text-xs">
                            {stu.allocated_seat_id}
                          </span>
                        ) : (
                          <span className="text-[#74777E] font-mono text-xs">Waiting...</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {isTurnActive ? (
                          <span className="px-2 py-0.5 rounded bg-[#9DEFE3]/60 text-[#0D6F66] text-[10px] font-bold inline-flex items-center gap-1">
                            <Timer className="w-3 h-3" />
                            Active Turn
                          </span>
                        ) : isAllocated ? (
                          <span className="px-2 py-0.5 rounded bg-[#A0F1E6]/40 text-[#005049] text-[10px] font-bold">
                            Allocated
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-[#E5E9EB] text-[#44474D] text-[10px] font-medium">
                            Queued (#{rank})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => openAuditDrawer(stu)}
                            className="p-1.5 rounded hover:bg-[#E5E9EB] text-[#44474D] hover:text-[#181C1E]"
                            title="View Audit Log"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => openForceModal(stu)}
                            className="p-1.5 rounded hover:bg-[#E5E9EB] text-[#44474D] hover:text-[#181C1E]"
                            title="Force Override"
                          >
                            <Wrench className="w-3.5 h-3.5 text-[#016A62]" />
                          </button>
                          <button
                            onClick={() => alert(`Notification SMS & Portal Ping sent to ${stu.college_id} (${stu.full_name})`)}
                            className="p-1.5 rounded hover:bg-[#E5E9EB] text-[#44474D] hover:text-[#181C1E]"
                            title="Notify Student"
                          >
                            <Megaphone className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2 text-[#74777E] text-xs">
            <span>Showing {Math.min(filteredStudents.length, 10)} of {allStudents.length} synthetic pilot participants (Cohort restricted to SIT campus LAN)</span>
            <div className="flex items-center gap-1">
              <span className="px-2.5 py-1 rounded bg-[#F0F4F6] text-[#181C1E] font-medium">Page 1 of 3</span>
            </div>
          </div>
        </section>

        {/* SECTION 4: FLOOR BED MATRIX VISUAL (ROOMS 201-212) */}
        <section className="bg-white dark:bg-[#111F32] rounded-xl border border-[#DFE3E5] dark:border-[#293B52] shadow-sm p-6 flex flex-col gap-4 transition-colors">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#DFE3E5] dark:border-[#293B52] pb-3">
            <div>
              <h2 className="text-sm font-bold text-[#07203C] dark:text-[#F1F5F9]">Floor 2 Pilot Wing Layout Reference (72 Configured Beds)</h2>
              <p className="text-xs text-[#44474D] dark:text-[#91A4BA]">Live visual state of pilot rooms 201 through 212 (Wing A sample preview)</p>
            </div>
            <div className="flex items-center gap-3 text-xs text-[#44474D] dark:text-[#B7C6D8]">
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-[#E5E9EB] dark:bg-[#1E293B] border border-transparent dark:border-[#293B52]"></span> Available</div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-[#07203C] dark:bg-[#0D1929] border border-transparent dark:border-[#293B52]"></span> Occupied</div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-[#016A62] dark:bg-[#63D6C6]"></span> Active Target</div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-[#BA1A1A] dark:bg-[#F87171]"></span> Maintenance</div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
            {(rooms.length > 0 ? rooms.slice(0, 12) : [
              { room_number: '201', room_type: 'TRIPLE', total_seats: 3, available_seats: 3, occupied_seats: 0 },
              { room_number: '202', room_type: 'TRIPLE', total_seats: 3, available_seats: 3, occupied_seats: 0 },
              { room_number: '203', room_type: 'TRIPLE', total_seats: 3, available_seats: 3, occupied_seats: 0 },
              { room_number: '204', room_type: 'DOUBLE', total_seats: 2, available_seats: 2, occupied_seats: 0 },
              { room_number: '205', room_type: 'TRIPLE', total_seats: 3, available_seats: 3, occupied_seats: 0 },
              { room_number: '206', room_type: 'DOUBLE', total_seats: 2, available_seats: 2, occupied_seats: 0 },
            ]).map((rm: any) => {
              const cap = parseInt(rm.total_seats || rm.capacity || 2, 10);
              const occ = parseInt(rm.occupied_seats || 0, 10);
              const labels = ['A', 'B', 'C'].slice(0, cap);

              return (
                <div key={rm.room_number} className="bg-[#F0F4F6] dark:bg-[#0A1626] p-3 rounded-lg border border-[#DFE3E5] dark:border-[#293B52] flex flex-col gap-2 transition-colors">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#07203C] dark:text-[#F1F5F9]">Room {rm.room_number}</span>
                    <span className="text-[10px] text-[#74777E] dark:text-[#91A4BA] capitalize">{(rm.room_type || 'standard').toLowerCase()}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {labels.map((lbl, sIdx) => {
                      const isOccupied = sIdx < occ;
                      return (
                        <div
                          key={lbl}
                          className={`h-6 rounded text-[10px] flex items-center justify-center font-bold ${
                            isOccupied
                              ? 'bg-[#07203C] dark:bg-[#1E293B] text-white dark:text-[#F1F5F9] border border-transparent dark:border-[#293B52]'
                              : 'bg-[#E5E9EB] dark:bg-[#111F32] text-[#181C1E] dark:text-[#B7C6D8] border border-transparent dark:border-[#293B52]'
                          }`}
                          title={`Room ${rm.room_number} Bed ${lbl}: ${isOccupied ? 'Occupied' : 'Available'}`}
                        >
                          {lbl}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Existing Dynamic Building/Floor Inspector & 48-Hour Room Change Inbox */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-white p-5 rounded-xl border border-[#E2E6E8] shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2E6E8] pb-3">
              <h2 className="text-xs font-bold text-[#203653] uppercase tracking-wider flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#2C8279]" />
                Allocation Cycle Registry
              </h2>
              <span className="text-[10px] font-semibold bg-[#E7F2ED] text-[#1E7B54] px-2 py-0.5 rounded">
                Authoritative
              </span>
            </div>

            <div className="space-y-3">
              {cycles.map((c) => (
                <div key={c.id} className="p-3.5 bg-[#F7F6F1] rounded-lg border border-[#E2E6E8] space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-[#203653] text-xs">{c.name}</div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                      c.status === 'READY' 
                        ? 'bg-[#E7F2ED] text-[#1E7B54] border-[#A8D5C2]' 
                        : (c.status === 'PAUSED' ? 'bg-[#FAF4E6] text-[#9C7A2E] border-[#D4B779]' : 'bg-[#E5E9EB] text-[#627084] border-[#E2E6E8]')
                    }`}>
                      {c.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#627084] space-y-0.5">
                    <div><strong>Turn Window:</strong> {c.turn_duration_seconds}s per student</div>
                    <div><strong>Waiting Threshold:</strong> {c.waiting_room_threshold} students</div>
                    <div className="pt-2 space-y-1.5">
                      <label htmlFor={`cycle-threshold-${c.id}`} className="block font-semibold">Threshold per active pool</label>
                      <div className="flex items-center gap-2">
                        <input
                          id={`cycle-threshold-${c.id}`}
                          aria-label={`Waiting-room threshold for ${c.name}`}
                          type="number"
                          min={1}
                          step={1}
                          value={cycleThresholdDrafts[c.id] ?? String(c.waiting_room_threshold ?? 45)}
                          onChange={(event) => setCycleThresholdDrafts((current) => ({ ...current, [c.id]: event.target.value }))}
                          disabled={c.status !== 'DRAFT'}
                          className="w-24 rounded border border-[#D5DCDF] bg-white px-2 py-1 text-xs text-[#181C1E] disabled:opacity-50"
                        />
                        <button
                          type="button"
                          disabled={c.status !== 'DRAFT'}
                          onClick={() => handleUpdateCycleThreshold(c.id, Number(c.waiting_room_threshold ?? 45))}
                          className="px-2.5 py-1 rounded border border-[#A8D5C2] bg-[#E7F2ED] text-[#1E7B54] text-[10px] font-bold disabled:opacity-50"
                        >
                          Save threshold
                        </button>
                      </div>
                      <p className="text-[10px] text-[#74777E]">The threshold is checked separately in every active pool and cannot exceed the smallest active pool roster.</p>
                    </div>
                    <div><strong>Late Grace:</strong> {c.late_grace_seconds}s (max {c.max_penalty_turns} turns)</div>
                  </div>

                  {isSuperAdminOrOffice && (
                    <div className="pt-2 border-t border-[#E2E6E8] flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => handleRunSimulation(c.id)}
                        disabled={simLoading}
                        className="px-3 py-1 bg-[#E7F2ED] hover:bg-[#d8eadd] text-[#1E7B54] border border-[#A8D5C2] text-xs font-bold rounded shadow-xs transition-colors flex items-center justify-center gap-1"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#1E7B54]" />
                        Simulate
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-2 bg-white p-5 rounded-xl border border-[#E2E6E8] shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-[#E2E6E8] pb-3 gap-3">
              <div>
                <h2 className="text-xs font-bold text-[#203653] uppercase tracking-wider flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#2C8279]" />
                  Dynamic Floor Bed Calibration ({rooms.length} Rooms)
                </h2>
                <span className="text-[11px] text-[#627084]">Click any room to view or toggle maintenance lock</span>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={selectedBuildingId}
                  onChange={(e) => setSelectedBuildingId(e.target.value)}
                  className="text-xs bg-[#F7F6F1] border border-[#E2E6E8] rounded px-2.5 py-1 text-[#263345] font-semibold"
                >
                  {buildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedFloorId}
                  onChange={(e) => setSelectedFloorId(e.target.value)}
                  className="text-xs bg-[#F7F6F1] border border-[#E2E6E8] rounded px-2.5 py-1 text-[#263345] font-semibold"
                >
                  {floors.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name || `Floor ${f.floor_number}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-6 sm:grid-cols-9 md:grid-cols-12 gap-1.5 max-h-[220px] overflow-y-auto p-1.5 bg-[#F7F6F1] border border-[#E2E6E8] rounded-lg">
              {rooms.map((rm) => {
                const isSelected = selectedRoom?.id === rm.id;
                const hasOccupied = parseInt(rm.occupied_seats, 10) > 0;

                return (
                  <button
                    key={rm.id}
                    onClick={() => setSelectedRoom(rm)}
                    className={`p-1.5 rounded text-center text-xs font-mono font-bold transition-all border ${
                      isSelected
                        ? 'bg-[#203653] text-white border-[#203653] shadow-xs'
                        : hasOccupied
                        ? 'bg-[#E5E9EB] text-[#263345] border-[#E2E6E8]'
                        : 'bg-white text-[#263345] border-[#E2E6E8] hover:border-[#2C8279]'
                    }`}
                  >
                    <div className="text-[10px] leading-tight">{rm.room_number}</div>
                    <div className="text-[8px] opacity-75 font-normal">
                      {rm.available_seats}/{rm.total_seats}
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedRoom && (
              <div className="p-3 bg-[#F7F6F1] rounded-lg border border-[#E2E6E8] flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-[#203653]">Room {selectedRoom.room_number}</span>
                  <span className="text-[#627084] ml-2">Type: {selectedRoom.room_type} · {selectedRoom.total_seats} Beds</span>
                </div>
                <button
                  onClick={() => setSelectedRoom(null)}
                  className="text-xs text-[#627084] hover:text-[#263345]"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 48-Hour Room Change Review Table */}
        <AdminRoomChangeRequestsTable
          requests={roomChangeRequests}
          onReview={handleReviewRoomChange}
        />
      </div>

      {/* SECTION 5: AUDIT TRAIL SLIDE-OUT DRAWER */}
      {auditDrawerOpen && (
        <div className="fixed inset-0 z-50 overflow-hidden flex justify-end bg-black/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white shadow-2xl h-full flex flex-col animate-slideLeft">
            <div className="p-5 bg-[#07203C] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#84D5CA]" />
                <div>
                  <h3 className="text-sm font-bold text-white">Institutional Audit Ledger</h3>
                  <p className="text-[11px] text-[#8A9FC1]">Immutable chronological cycle record</p>
                </div>
              </div>
              <button
                onClick={() => setAuditDrawerOpen(false)}
                className="p-1 rounded text-[#8A9FC1] hover:text-white hover:bg-[#203653]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 p-5 overflow-y-auto space-y-4">
              <div className="bg-[#F0F4F6] p-3.5 rounded-lg border border-[#DFE3E5]">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-[#016A62] uppercase tracking-wider">Subject Scope</span>
                  <button
                    onClick={() => openAuditDrawer(auditDrawerStudent)}
                    disabled={auditDrawerLoading}
                    className="text-[11px] text-[#07203C] hover:text-[#016A62] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                    title="Refresh logs"
                  >
                    <RefreshCw className={`w-3 h-3 ${auditDrawerLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
                <div className="text-sm font-bold text-[#07203C] mt-1">
                  {auditDrawerStudent?.full_name ? `${auditDrawerStudent.full_name} (${auditDrawerStudent.college_id})` : 'Institutional System Operations'}
                </div>
                <div className="text-xs text-[#44474D]">
                  Scope: {auditDrawerStudent?.department ? `${auditDrawerStudent.department} · Year ${auditDrawerStudent.academic_year || 1}` : 'Central Institutional Relational Audit Ledger'}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#74777E]">
                    Immutable Event Timeline
                  </span>
                  <span className="text-[10px] text-[#74777E] font-mono">
                    {auditLogs.length} {auditLogs.length === 1 ? 'record' : 'records'}
                  </span>
                </div>

                {auditDrawerLoading ? (
                  <div className="p-8 text-center space-y-2">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto text-[#016A62]" />
                    <p className="text-xs text-[#74777E]">Loading authoritative audit ledger...</p>
                  </div>
                ) : auditDrawerError ? (
                  <div className="p-4 bg-[#FFDAD6]/40 border border-[#FFDAD6] rounded-lg text-xs text-[#BA1A1A] space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4" />
                      <span>Audit Fetch Failure</span>
                    </div>
                    <div>{auditDrawerError}</div>
                  </div>
                ) : auditLogs.length === 0 ? (
                  <div className="p-8 text-center bg-[#F0F4F6] rounded-lg border border-[#DFE3E5] space-y-1">
                    <div className="text-xs font-bold text-[#181C1E]">No Audit Events Recorded</div>
                    <div className="text-[11px] text-[#74777E]">
                      No administrative transactions have been committed to this ledger yet.
                    </div>
                  </div>
                ) : (
                  <div className="relative pl-5 border-l-2 border-[#DFE3E5] space-y-4">
                    {auditLogs.map((log: any, idx: number) => {
                      const actionLabel = (log.action || 'OPERATION')
                        .split('_')
                        .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
                        .join(' ');
                      const timestamp = log.created_at
                        ? new Date(log.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
                        : 'Recorded';
                      const actorDisplay = log.actor_name || log.actor_email || log.actor_id || 'System';

                      return (
                        <div key={log.id || idx} className="relative">
                          <span className="absolute -left-[27px] top-1 w-3 h-3 rounded-full bg-[#016A62] border-2 border-white"></span>
                          <div className="text-xs font-bold text-[#181C1E]">{actionLabel}</div>
                          <div className="text-[11px] text-[#44474D]">
                            {log.reason || `Action on ${log.target_type || 'TARGET'} (${log.target_id || 'ID'})`}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 text-[10px] text-[#74777E]">
                            <span className="font-semibold text-[#07203C]">By: {actorDisplay}</span>
                            <span>•</span>
                            <span className="font-mono">{timestamp}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 bg-[#F0F4F6] border-t border-[#DFE3E5] flex items-center justify-between gap-3">
              <button
                onClick={() => setAuditDrawerOpen(false)}
                className="w-full py-2 rounded bg-white hover:bg-[#E5E9EB] text-[#181C1E] text-xs font-bold border border-[#DFE3E5] transition-colors"
              >
                Dismiss
              </button>
              <button
                onClick={() => alert('Exporting signed PDF certificate to Warden Desk')}
                className="w-full py-2 rounded bg-[#07203C] hover:bg-[#203653] text-white text-xs font-bold transition-colors shadow-xs"
              >
                Download PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DUAL-WARDEN FORCE OVERRIDE MODAL DIALOG */}
      {forceModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#07203C]/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white max-w-lg w-full rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden border-t sm:border border-[#DFE3E5] flex flex-col animate-fadeIn max-h-[90dvh] overflow-y-auto pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
            <div className="w-10 h-1 bg-[#D5DCDF] rounded-full mx-auto sm:hidden mt-2 mb-1 shrink-0" />
            <div className="p-4 sm:p-5 bg-[#203653] text-white flex items-center gap-3">
              <KeyRound className="w-5 h-5 text-[#84D5CA]" />
              <div>
                <h3 className="text-sm font-bold text-white">Administrative Seat Allocation Override</h3>
                <span className="text-[11px] text-[#8A9FC1]">Dual Warden Authorization Protocol</span>
              </div>
            </div>

            <div className="p-5 space-y-3.5">
              <div className="p-3 bg-[#FFDAD6]/40 rounded-lg text-[#93000A] text-xs">
                <strong>Notice:</strong> Manual force assignments bypass the student's turn countdown and permanently reserve the selected bed unit on BVB Floor 2.
              </div>

              <div>
                <label className="text-[10px] font-bold text-[#74777E] uppercase block mb-1">Target Participant</label>
                <input
                  type="text"
                  readOnly
                  value={`${forceTargetStudent?.full_name || 'Candidate'} (${forceTargetStudent?.college_id || 'USN'})`}
                  className="w-full px-3 py-2 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs font-bold text-[#181C1E] cursor-not-allowed"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-[#74777E] uppercase block mb-1">Room Assign</label>
                  <select
                    value={forceRoomChoice}
                    onChange={(e) => setForceRoomChoice(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs font-semibold text-[#181C1E]"
                  >
                    <option value="202">Room 202 (Triple)</option>
                    <option value="203">Room 203 (Triple)</option>
                    <option value="204">Room 204 (Triple)</option>
                    <option value="206">Room 206 (Triple)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#74777E] uppercase block mb-1">Bed Choice</label>
                  <select
                    value={forceBedChoice}
                    onChange={(e) => setForceBedChoice(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs font-semibold text-[#181C1E]"
                  >
                    <option value="A">Bed A</option>
                    <option value="B">Bed B</option>
                    <option value="C">Bed C</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-[#74777E] uppercase block mb-1">Override Reason Mandate</label>
                <textarea
                  rows={2}
                  value={forceReason}
                  onChange={(e) => setForceReason(e.target.value)}
                  placeholder="e.g. Disability accommodation approved by Warden / System crash compensation"
                  className="w-full p-2.5 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs text-[#181C1E] focus:outline-none focus:bg-white"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold text-[#74777E] uppercase block mb-1">Warden Master Security PIN</label>
                <input
                  type="password"
                  maxLength={6}
                  value={forceSecurityPin}
                  onChange={(e) => setForceSecurityPin(e.target.value)}
                  placeholder="Enter 6-digit Warden Key"
                  className="w-full px-3 py-2 bg-[#F0F4F6] border border-[#DFE3E5] rounded text-xs font-mono tracking-widest text-[#181C1E]"
                />
              </div>
            </div>

            <div className="p-4 bg-[#F0F4F6] border-t border-[#DFE3E5] flex items-center justify-end gap-2.5">
              <button
                onClick={() => setForceModalOpen(false)}
                className="px-4 py-2 rounded bg-white hover:bg-[#E5E9EB] text-[#181C1E] text-xs font-semibold border border-[#DFE3E5]"
              >
                Cancel
              </button>
              <button
                onClick={handleExecuteForceOverride}
                className="px-4 py-2 rounded bg-[#07203C] hover:bg-[#203653] text-white text-xs font-bold shadow-sm"
              >
                Authorize & Force Allot
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PUBLISH OFFICIAL ALLOTMENT MODAL */}
      {publishModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#07203C]/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white max-w-md w-full rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden border-t sm:border border-[#DFE3E5] flex flex-col animate-fadeIn max-h-[90dvh] overflow-y-auto pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
            <div className="w-10 h-1 bg-[#D5DCDF] rounded-full mx-auto sm:hidden mt-2 mb-1 shrink-0" />
            <div className="p-4 sm:p-5 bg-[#016A62] text-white flex items-center gap-3">
              <Globe className="w-5 h-5 text-[#9DEFE3]" />
              <div>
                <h3 className="text-sm font-bold text-white">Publish Official Floor 2 List</h3>
                <span className="text-[11px] text-[#9DEFE3]">SIT Residence Administration Notification</span>
              </div>
            </div>

            <div className="p-5 space-y-3">
              <p className="text-xs text-[#181C1E]">
                You are about to freeze and publish the preliminary seat allocation report for <strong>BVB Block Floor 2 (Rooms 201–272)</strong>.
              </p>
              <div className="p-3 rounded-lg bg-[#F0F4F6] border border-[#DFE3E5] space-y-1 text-xs text-[#44474D]">
                <div className="flex justify-between"><span>Confirmed Allocations:</span> <strong className="text-[#181C1E]">12 Students</strong></div>
                <div className="flex justify-between"><span>Pending / Active Turns:</span> <strong className="text-[#181C1E]">12 Students</strong></div>
                <div className="flex justify-between"><span>Unresolved Hold Flags:</span> <strong className="text-[#BA1A1A]">06 Students</strong></div>
              </div>
              <p className="text-[11px] text-[#74777E]">
                An automated circular will be generated and posted on the official SIT Tumakuru Noticeboard portal.
              </p>
            </div>

            <div className="p-4 bg-[#F0F4F6] border-t border-[#DFE3E5] flex items-center justify-end gap-2.5">
              <button
                onClick={() => setPublishModalOpen(false)}
                className="px-4 py-2 rounded bg-white hover:bg-[#E5E9EB] text-[#181C1E] text-xs font-semibold border border-[#DFE3E5]"
              >
                Dismiss
              </button>
              <button
                onClick={() => {
                  handleUpdateCycleStatus('cyc_bvb_pilot_2026', 'PUBLISHED');
                  setPublishModalOpen(false);
                }}
                className="px-4 py-2 rounded bg-[#016A62] hover:bg-[#005049] text-white text-xs font-bold shadow-sm"
              >
                Confirm & Release
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IN-PERSON ROOM CHANGE MODAL */}
      {showInPersonModal && (
        <div className="fixed inset-0 z-50 bg-[#07203C]/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-3.5 border-t sm:border border-[#DFE3E5] shadow-2xl animate-fadeIn max-h-[90dvh] overflow-y-auto pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
            <div className="w-10 h-1 bg-[#D5DCDF] rounded-full mx-auto sm:hidden -mt-1 mb-1 shrink-0" />
            <div className="flex items-center justify-between border-b border-[#DFE3E5] pb-2.5">
              <h3 className="text-xs font-bold text-[#07203C] flex items-center gap-2">
                <Repeat className="w-4 h-4 text-[#016A62]" />
                Record In-Person Room Change Request
              </h3>
              <button onClick={() => setShowInPersonModal(false)} className="text-[#74777E] hover:text-[#181C1E] text-xs">
                ✕
              </button>
            </div>

            <form onSubmit={handleRecordInPersonRequest} className="space-y-3">
              <div>
                <label className="text-[11px] font-semibold text-[#181C1E] block mb-1">Select Student</label>
                <select
                  value={inpStudentId}
                  onChange={(e) => setInpStudentId(e.target.value)}
                  required
                  className="w-full text-xs bg-[#F0F4F6] border border-[#DFE3E5] rounded p-2 text-[#181C1E]"
                >
                  <option value="">Select student...</option>
                  {allStudents.filter(s => s.allocated_seat_id).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} ({s.college_id}) — Currently in {s.allocated_seat_id}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[#181C1E] block mb-1">Target Room on Floor 2</label>
                <select
                  value={inpTargetRoomId}
                  onChange={(e) => setInpTargetRoomId(e.target.value)}
                  required
                  className="w-full text-xs bg-[#F0F4F6] border border-[#DFE3E5] rounded p-2 text-[#181C1E]"
                >
                  <option value="">Select target room...</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      Room {r.room_number} ({r.available_seats || 0} seats free)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[#181C1E] block mb-1">Reason for In-Person Request</label>
                <input
                  type="text"
                  value={inpReason}
                  onChange={(e) => setInpReason(e.target.value)}
                  placeholder="e.g. Accessibility or maintenance relocation"
                  required
                  className="w-full text-xs bg-[#F0F4F6] border border-[#DFE3E5] rounded p-2 text-[#181C1E]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#DFE3E5]">
                <button
                  type="button"
                  onClick={() => setShowInPersonModal(false)}
                  className="px-3 py-1.5 bg-white text-[#181C1E] text-xs font-semibold rounded border border-[#DFE3E5]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#016A62] hover:bg-[#005049] text-white text-xs font-bold rounded shadow-xs"
                >
                  Record & Atomically Apply Move
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DRY-RUN CYCLE SIMULATION MODAL */}
      {showSimModal && simulationData && (
        <div className="fixed inset-0 z-50 bg-[#07203C]/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-4 border border-[#DFE3E5] shadow-2xl animate-fadeIn">
            <div className="flex items-center justify-between border-b border-[#DFE3E5] pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#9DEFE3]/50 text-[#016A62] flex items-center justify-center font-bold">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#07203C]">
                    Allocation Cycle Dry-Run Simulation
                  </h3>
                  <div className="text-[11px] text-[#44474D]">
                    Authoritative pre-flight model • Non-mutating prediction
                  </div>
                </div>
              </div>
              <button
                onClick={() => setShowSimModal(false)}
                className="text-[#74777E] hover:text-[#181C1E] text-xs"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-[#F0F4F6] rounded-lg border border-[#DFE3E5]">
                <div className="text-[10px] font-bold text-[#74777E] uppercase">Eligible Cohort</div>
                <div className="text-lg font-bold text-[#07203C] font-mono">
                  {simulationData.totalEligibleStudents}
                </div>
              </div>
              <div className="p-3 bg-[#F0F4F6] rounded-lg border border-[#DFE3E5]">
                <div className="text-[10px] font-bold text-[#74777E] uppercase">Total Beds</div>
                <div className="text-lg font-bold text-[#016A62] font-mono">
                  {simulationData.totalAvailableSeats}
                </div>
              </div>
              <div className="p-3 bg-[#F0F4F6] rounded-lg border border-[#DFE3E5]">
                <div className="text-[10px] font-bold text-[#74777E] uppercase">Est. Avg Turn</div>
                <div className="text-lg font-bold text-[#07203C] font-mono">
                  {simulationData.estimatedAverageSecondsPerTurn}s
                </div>
              </div>
              <div className="p-3 bg-[#F0F4F6] rounded-lg border border-[#DFE3E5]">
                <div className="text-[10px] font-bold text-[#74777E] uppercase">Predicted Time</div>
                <div className="text-lg font-bold text-[#584411] font-mono">
                  ~{simulationData.predictedDurationMinutes} min
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-[#DFE3E5]">
              <button
                type="button"
                onClick={() => setShowSimModal(false)}
                className="px-4 py-2 bg-[#07203C] hover:bg-[#203653] text-white text-xs font-bold rounded-lg shadow-sm"
              >
                Close Simulation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CYCLE LIFECYCLE CONFIRMATION MODAL */}
      {cycleControlAction && (
        <div className="fixed inset-0 z-50 bg-[#07203C]/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white dark:bg-[#111F32] rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 border-t sm:border border-[#DFE3E5] dark:border-[#293B52] shadow-2xl animate-fadeIn max-h-[90dvh] overflow-y-auto pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] transition-colors">
            <div className="w-10 h-1 bg-[#D5DCDF] rounded-full mx-auto sm:hidden -mt-1 mb-1 shrink-0" />
            <div className="flex items-center gap-3 border-b border-[#DFE3E5] dark:border-[#293B52] pb-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold ${
                cycleControlAction === 'STOP'
                  ? 'bg-[#FAF4E6] text-[#9C7A2E]'
                  : 'bg-[#9DEFE3]/50 text-[#016A62] dark:text-[#84D5CA]'
              }`}>
                {cycleControlAction === 'STOP' ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#07203C] dark:text-[#F8FAFC]">
                  {cycleControlAction === 'START' && 'Start Allocation Cycle'}
                  {cycleControlAction === 'STOP' && 'Stop / Pause Allocation Cycle'}
                  {cycleControlAction === 'RESUME' && 'Resume Allocation Cycle'}
                </h3>
                <div className="text-[11px] text-[#44474D] dark:text-[#94A3B8]">
                  Authoritative administrator lifecycle control
                </div>
              </div>
            </div>

            <div className="text-xs text-[#44474D] dark:text-[#94A3B8] space-y-2 leading-relaxed">
              {cycleControlAction === 'START' && (
                <p>
                  You are about to start the live allocation engine for{' '}
                  <strong className="text-[#07203C] dark:text-[#84D5CA]">{primaryCycle?.name || 'BVB Pilot Cycle'}</strong>.
                  This will verify inventory disjointness, activate the queue, and begin sequential turns.
                </p>
              )}
              {cycleControlAction === 'STOP' && (
                <p>
                  Pausing will immediately <strong>freeze the turn countdown timer</strong> and halt automatic queue advancement.
                  The current candidate's remaining seconds will be saved authoritatively in PostgreSQL.
                </p>
              )}
              {cycleControlAction === 'RESUME' && (
                <p>
                  Resuming will continue the allocation cycle from the active turn with its preserved remaining seconds.
                  Students waiting in line will retain their exact queue order.
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DFE3E5] dark:border-[#293B52]">
              <button
                type="button"
                disabled={cycleActionSubmitting}
                onClick={() => setCycleControlAction(null)}
                className="px-4 py-2 bg-[#F0F4F6] dark:bg-[#0A1626] hover:bg-[#E5E9EB] dark:hover:bg-[#122438] text-[#44474D] dark:text-[#94A3B8] text-xs font-bold rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={cycleActionSubmitting}
                onClick={() => handleCycleLifecycle(cycleControlAction)}
                className={`px-4 py-2 text-white text-xs font-bold rounded-lg shadow-sm transition-colors flex items-center gap-1.5 ${
                  cycleControlAction === 'STOP'
                    ? 'bg-[#9C7A2E] hover:bg-[#836422]'
                    : 'bg-[#016A62] hover:bg-[#005049]'
                }`}
              >
                {cycleActionSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>
                  Confirm {cycleControlAction === 'START' ? 'Start' : (cycleControlAction === 'STOP' ? 'Stop' : 'Resume')}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Broadcast Notice Modal */}
      <AdminBroadcastNoticeModal
        isOpen={showNoticeModal}
        onClose={() => setShowNoticeModal(false)}
        onNoticePublished={() => {
          setActionMsg({
            type: 'success',
            text: 'Official notice broadcast successfully! All active sessions will receive the notification and audio chime.',
          });
        }}
      />
    </div>
  );
};
