import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  Users, 
  Key, 
  Database, 
  Settings, 
  AlertTriangle, 
  RefreshCw, 
  CheckCircle2, 
  Lock, 
  Terminal, 
  FileText, 
  Activity, 
  UserPlus, 
  UserX,
  Play,
  Pause,
  AlertOctagon,
  Building2,
  Plus
} from 'lucide-react';
import { useAuth, apiFetch } from '../../context/AuthContext.js';

const execFetch = (path: string, options: RequestInit = {}, _session?: any) => {
  const headers = new Headers(options.headers || {});
  try {
    const execToken = localStorage.getItem('dormex_exec_token');
    if (execToken && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${execToken}`);
    }
  } catch {}
  return apiFetch(path, { ...options, headers });
};

interface College {
  id: string;
  code: string;
  name: string;
  domain: string | null;
  city: string;
  state: string;
  chief_warden_user_id: string | null;
  chief_warden_college_id?: string | null;
  chief_warden_name?: string | null;
  chief_warden_email?: string | null;
  building_count: number;
  student_count: number;
  is_active: boolean;
  created_at: string;
}

interface OverviewMetrics {
  totalStudents: number;
  eligibleStudents: number;
  totalBuildings: number;
  totalRooms: number;
  totalSeats: number;
  occupiedSeats: number;
  occupancyRatePercent: number;
  activeCycles: number;
  openComplaints: number;
  totalStaff: number;
  activeDelegations: number;
}

interface StaffMember {
  id: string;
  college_id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  role: string;
  scope_type: string;
  scope_id: string | null;
  building_name?: string | null;
  appointment_id?: string | null;
  appointment_status?: string | null;
  supervisor_warden_name?: string | null;
}

interface Delegation {
  id: string;
  delegator_user_id: string;
  delegator_name?: string;
  grantee_user_id: string;
  grantee_name?: string;
  permission_action: string;
  resource_type: string;
  scope_id?: string | null;
  expires_at: string;
  status: string;
  delegation_notes?: string | null;
  created_at: string;
}

interface TableSummary {
  tableName: string;
  rowCount: number;
  columnCount: number;
}

interface Backup {
  id: string;
  backup_label: string;
  file_name: string;
  file_size_bytes: number;
  sha256_checksum: string;
  table_count: number;
  is_verified: boolean;
  created_at: string;
}

export const ExecutiveCommandCentre: React.FC = () => {
  const { session } = useAuth();
  const [activeTab, setActiveTab] = useState<'overview' | 'colleges' | 'logs' | 'staff' | 'delegations' | 'database' | 'settings' | 'emergency'>('overview');
  
  // Data States
  const [metrics, setMetrics] = useState<(OverviewMetrics & { totalInstitutions?: number; activeInstitutions?: number; openIncidents?: number; auditLogsLast24h?: number }) | null>(null);
  const [colleges, setColleges] = useState<College[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [logSearch, setLogSearch] = useState('');
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [delegations, setDelegations] = useState<Delegation[]>([]);
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [settings, setSettings] = useState<Record<string, any>>({});
  
  // UI & Loading States
  const [loading, setLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // New College Modal / Form State
  const [showAddCollege, setShowAddCollege] = useState(false);
  const [newCollegeCode, setNewCollegeCode] = useState('');
  const [newCollegeName, setNewCollegeName] = useState('');
  const [newCollegeDomain, setNewCollegeDomain] = useState('');
  const [newCollegeCity, setNewCollegeCity] = useState('');
  const [newCollegeState, setNewCollegeState] = useState('');
  const [newCollegeChiefWarden, setNewCollegeChiefWarden] = useState('');
  const [newOperatorId, setNewOperatorId] = useState('');
  const [newOperatorName, setNewOperatorName] = useState('');
  const [newOperatorEmail, setNewOperatorEmail] = useState('');
  const [newOperatorPassword, setNewOperatorPassword] = useState('');

  // Database Studio Console State
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [tableRows, setTableRows] = useState<any[]>([]);
  const [rawSql, setRawSql] = useState('');
  const [breakGlass, setBreakGlass] = useState(false);
  const [queryResult, setQueryResult] = useState<{ rows: any[]; executionTimeMs: number; rowCount: number } | null>(null);

  // New Delegation Form State
  const [granteeId, setGranteeId] = useState('');
  const [permAction, setPermAction] = useState('inventory.manage');
  const [delegationScope, setDelegationScope] = useState('');
  const [delegationHours, setDelegationHours] = useState('24');
  const [delegationNotes, setDelegationNotes] = useState('');

  // Emergency Pause Reason
  const [emergencyReason, setEmergencyReason] = useState('');

  // Dynamic Settings Form State
  const [turnDurationInput, setTurnDurationInput] = useState<number>(120);
  const [gracePeriodInput, setGracePeriodInput] = useState<number>(360);
  const [waitingRoomCapInput, setWaitingRoomCapInput] = useState<number>(20);
  const [savingSettings, setSavingSettings] = useState(false);

  // Add Staff Form State
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [newStaffCollegeId, setNewStaffCollegeId] = useState('');
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [newStaffRole, setNewStaffRole] = useState('HOSTEL_OFFICE');

  // Edit College State & Platform Diagnostics State
  const [editingCollege, setEditingCollege] = useState<College | null>(null);
  const [diagnostics, setDiagnostics] = useState<any>(null);
  const [appliedMigrations, setAppliedMigrations] = useState<any[]>([]);

  const fetchDiagnostics = async () => {
    try {
      const res = await execFetch('/api/executive/diagnostics', {}, session);
      if (res.ok) {
        const data = await res.json();
        setDiagnostics(data.diagnostics || null);
        setAppliedMigrations(data.appliedMigrations || []);
      }
    } catch {}
  };

  const fetchOverview = async () => {
    setLoading(true);
    try {
      const res = await execFetch('/api/executive/overview', {}, session);
      if (res.ok) {
        const data = await res.json();
        setMetrics(data.metrics);
      }
    } catch {}
    setLoading(false);
  };

  const fetchColleges = async () => {
    try {
      const res = await execFetch('/api/executive/colleges', {}, session);
      if (res.ok) {
        const data = await res.json();
        setColleges(data.colleges || []);
      }
    } catch {}
  };

  const fetchStaff = async () => {
    try {
      const res = await execFetch('/api/executive/staff', {}, session);
      if (res.ok) {
        const data = await res.json();
        setStaffList(data.staff || []);
      }
    } catch {}
  };

  const fetchDelegations = async () => {
    try {
      const res = await execFetch('/api/executive/delegations', {}, session);
      if (res.ok) {
        const data = await res.json();
        setDelegations(data.delegations || []);
      }
    } catch {}
  };

  const fetchDatabaseTables = async () => {
    try {
      const res = await execFetch('/api/executive/database/tables', {}, session);
      if (res.ok) {
        const data = await res.json();
        setTables(data.tables || []);
      }
      const bkpRes = await execFetch('/api/executive/database/backups', {}, session);
      if (bkpRes.ok) {
        const bkpData = await bkpRes.json();
        setBackups(bkpData.backups || []);
      }
    } catch {}
  };

  const fetchSettings = async () => {
    try {
      const res = await execFetch('/api/executive/settings', {}, session);
      if (res.ok) {
        const data = await res.json();
        const loaded = data.settings || {};
        setSettings(loaded);
        if (loaded.allocation_defaults) {
          if (typeof loaded.allocation_defaults.turnDurationSeconds === 'number') {
            setTurnDurationInput(loaded.allocation_defaults.turnDurationSeconds);
          }
          if (typeof loaded.allocation_defaults.gracePeriodSeconds === 'number') {
            setGracePeriodInput(loaded.allocation_defaults.gracePeriodSeconds);
          }
          if (typeof loaded.allocation_defaults.waitingRoomCap === 'number') {
            setWaitingRoomCapInput(loaded.allocation_defaults.waitingRoomCap);
          }
        }
      }
    } catch {}
  };

  const fetchLogs = async (search?: string) => {
    try {
      const q = search && search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const res = await execFetch(`/api/executive/logs${q}`);
      if (res.ok) {
        const data = await res.json();
        setAuditLogs(data.auditLogs || []);
        setIncidents(data.incidents || []);
      }
    } catch {}
  };

  useEffect(() => {
    fetchOverview();
    fetchDiagnostics();
    fetchColleges();
    fetchLogs();
    fetchStaff();
    fetchDelegations();
    fetchDatabaseTables();
    fetchSettings();
  }, []);

  const handleCreateCollege = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMessage(null);
    if (!newCollegeCode.trim() || !newCollegeName.trim() || !newCollegeCity.trim() || !newCollegeState.trim()) {
      setActionMessage({ type: 'error', text: 'All mandatory college fields (code, name, city, state) must be filled.' });
      return;
    }

    try {
      const res = await execFetch('/api/executive/colleges', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: newCollegeCode.trim().toUpperCase(),
          name: newCollegeName.trim(),
          domain: newCollegeDomain.trim() || null,
          city: newCollegeCity.trim(),
          state: newCollegeState.trim(),
          chiefWardenUserId: newCollegeChiefWarden.trim() || null,
          operatorId: newOperatorId.trim() || undefined,
          operatorName: newOperatorName.trim() || undefined,
          operatorEmail: newOperatorEmail.trim() || undefined,
          operatorPassword: newOperatorPassword || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        const opNote = data.college.chief_warden_college_id
          ? ` Operator ID provisioned: ${data.college.chief_warden_college_id}`
          : '';
        setActionMessage({
          type: 'success',
          text: `College ${data.college.name} (${data.college.code}) registered successfully.${opNote}`,
        });
        setShowAddCollege(false);
        setNewCollegeCode('');
        setNewCollegeName('');
        setNewCollegeDomain('');
        setNewCollegeCity('');
        setNewCollegeState('');
        setNewCollegeChiefWarden('');
        setNewOperatorId('');
        setNewOperatorName('');
        setNewOperatorEmail('');
        setNewOperatorPassword('');
        fetchColleges();
        fetchStaff();
      } else {
        setActionMessage({ type: 'error', text: data.error || 'Failed to register college.' });
      }
    } catch (e: any) {
      setActionMessage({ type: 'error', text: e.message });
    }
  };

  const handleToggleCollegeActive = async (college: College) => {
    setActionMessage(null);
    try {
      const res = await execFetch(`/api/executive/colleges/${college.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !college.is_active }),
      }, session);
      const data = await res.json();
      if (res.ok) {
        setActionMessage({ type: 'success', text: `Institution ${college.code} ${!college.is_active ? 'activated' : 'deactivated'}.` });
        fetchColleges();
      } else {
        setActionMessage({ type: 'error', text: data.error || 'Failed to update college status.' });
      }
    } catch (e: any) {
      setActionMessage({ type: 'error', text: e.message });
    }
  };

  const handleUpdateCollege = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCollege) return;
    setActionMessage(null);
    try {
      const res = await execFetch(`/api/executive/colleges/${editingCollege.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: editingCollege.code,
          name: editingCollege.name,
          domain: editingCollege.domain || null,
          city: editingCollege.city,
          state: editingCollege.state,
          chiefWardenUserId: editingCollege.chief_warden_user_id || null,
          isActive: editingCollege.is_active,
        }),
      }, session);
      const data = await res.json();
      if (res.ok) {
        setActionMessage({ type: 'success', text: `Updated ${data.college.name} (${data.college.code}).` });
        setEditingCollege(null);
        fetchColleges();
      } else {
        setActionMessage({ type: 'error', text: data.error || 'Failed to update college.' });
      }
    } catch (e: any) {
      setActionMessage({ type: 'error', text: e.message });
    }
  };

  const handleInspectTable = async (tableName: string) => {
    setSelectedTable(tableName);
    try {
      const res = await execFetch(`/api/executive/database/tables/${tableName}/rows?pageSize=20`, {}, session);
      if (res.ok) {
        const data = await res.json();
        setTableRows(data.rows || []);
      }
    } catch {}
  };

  const handleExecuteSql = async () => {
    if (!rawSql.trim()) return;
    setActionMessage(null);
    try {
      const res = await execFetch('/api/executive/database/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql: rawSql, breakGlassConfirmed: breakGlass }),
      }, session);
      const data = await res.json();
      if (res.ok) {
        setQueryResult({ rows: data.rows, executionTimeMs: data.executionTimeMs, rowCount: data.rowCount });
        setActionMessage({ type: 'success', text: `Query executed successfully in ${data.executionTimeMs}ms.` });
      } else {
        setActionMessage({ type: 'error', text: data.error || 'Query execution failed.' });
      }
    } catch (e: any) {
      setActionMessage({ type: 'error', text: e.message });
    }
  };

  const handleCreateBackup = async () => {
    setActionMessage(null);
    try {
      const res = await execFetch('/api/executive/database/backups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: `Chief Warden Snapshot ${new Date().toLocaleTimeString()}` }),
      }, session);
      if (res.ok) {
        setActionMessage({ type: 'success', text: 'Database snapshot and SHA-256 manifest created successfully.' });
        fetchDatabaseTables();
      }
    } catch (e: any) {
      setActionMessage({ type: 'error', text: e.message });
    }
  };

  const handleGrantDelegation = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMessage(null);
    if (!granteeId) return;

    const expiry = new Date(Date.now() + parseInt(delegationHours, 10) * 3600 * 1000).toISOString();

    try {
      const res = await execFetch('/api/executive/delegations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          granteeUserId: granteeId,
          permissionAction: permAction,
          scopeId: delegationScope || null,
          expiresAt: expiry,
          delegationNotes,
        }),
      }, session);
      const data = await res.json();
      if (res.ok) {
        setActionMessage({ type: 'success', text: 'Time-bound permission delegation successfully granted.' });
        fetchDelegations();
        setDelegationNotes('');
      } else {
        setActionMessage({ type: 'error', text: data.error || 'Failed to grant delegation.' });
      }
    } catch (e: any) {
      setActionMessage({ type: 'error', text: e.message });
    }
  };

  const handleRevokeDelegation = async (delegationId: string) => {
    try {
      const res = await execFetch(`/api/executive/delegations/${delegationId}/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revocationReason: 'Administrative early revocation by Chief Warden' }),
      }, session);
      if (res.ok) {
        setActionMessage({ type: 'success', text: 'Delegation revoked immediately.' });
        fetchDelegations();
      }
    } catch (e: any) {
      setActionMessage({ type: 'error', text: e.message });
    }
  };

  const handleForceSessionBump = async (userId: string) => {
    try {
      const res = await execFetch(`/api/executive/staff/${userId}/revoke-sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Executive security session bump' }),
      }, session);
      if (res.ok) {
        setActionMessage({ type: 'success', text: `Prior sessions for user ${userId} revoked.` });
        fetchStaff();
      }
    } catch (e: any) {
      setActionMessage({ type: 'error', text: e.message });
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMessage(null);
    if (!newStaffCollegeId.trim() || !newStaffName.trim() || !newStaffEmail.trim() || !newStaffPassword) {
      setActionMessage({ type: 'error', text: 'Staff ID, full name, email, and initial password are required.' });
      return;
    }
    try {
      const res = await execFetch('/api/executive/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collegeId: newStaffCollegeId.trim().toUpperCase(),
          fullName: newStaffName.trim(),
          email: newStaffEmail.trim(),
          password: newStaffPassword,
          role: newStaffRole,
          scopeType: 'SYSTEM',
        }),
      }, session);
      const data = await res.json();
      if (res.ok) {
        setActionMessage({ type: 'success', text: `Staff account ${newStaffCollegeId.trim().toUpperCase()} provisioned.` });
        setShowAddStaff(false);
        setNewStaffCollegeId('');
        setNewStaffName('');
        setNewStaffEmail('');
        setNewStaffPassword('');
        fetchStaff();
      } else {
        setActionMessage({ type: 'error', text: data.error || 'Failed to create staff account.' });
      }
    } catch (e: any) {
      setActionMessage({ type: 'error', text: e.message });
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMessage(null);
    setSavingSettings(true);
    try {
      const payload = {
        turnDurationSeconds: turnDurationInput,
        gracePeriodSeconds: gracePeriodInput,
        waitingRoomCap: waitingRoomCapInput,
      };
      const res = await execFetch('/api/executive/settings/allocation_defaults', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          value: payload,
          description: 'Default allocation cycle turn duration, grace period, and waiting room cap',
        }),
      }, session);
      const data = await res.json();
      if (res.ok) {
        setSettings((prev) => ({ ...prev, allocation_defaults: payload }));
        setActionMessage({ type: 'success', text: 'System allocation settings persisted to database.' });
      } else {
        setActionMessage({ type: 'error', text: data.error || 'Failed to save system settings.' });
      }
    } catch (e: any) {
      setActionMessage({ type: 'error', text: e.message });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleEmergencyPause = async () => {
    if (!emergencyReason.trim()) {
      alert('Please state a reason for calling an institutional emergency pause.');
      return;
    }
    if (!confirm('CAUTION: Are you sure you want to pause ALL active allocation cycles campus-wide?')) {
      return;
    }
    try {
      const res = await execFetch('/api/executive/emergency/pause-cycles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: emergencyReason }),
      }, session);
      const data = await res.json();
      if (res.ok) {
        setActionMessage({ type: 'success', text: `Emergency kill switch activated. ${data.affectedCount} cycle(s) paused.` });
        fetchOverview();
      }
    } catch (e: any) {
      setActionMessage({ type: 'error', text: e.message });
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="bg-[#203653] text-white p-6 rounded-2xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider uppercase text-[#2C8279] bg-white/10 px-3 py-1 rounded-full w-fit">
            <ShieldCheck className="w-3.5 h-3.5" />
            Executive Command Centre
          </div>
          <h1 className="text-2xl font-bold mt-2">Institutional Governance & Command</h1>
          <p className="text-xs text-stone-300 mt-1">
            Authoritative Chief Warden administrative console: staff management, dynamic permission delegation, and database studio.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              fetchOverview();
              fetchColleges();
              fetchStaff();
              fetchDelegations();
              fetchDatabaseTables();
            }}
            className="flex items-center gap-2 px-3 py-2 text-xs font-semibold bg-white/10 hover:bg-white/20 rounded-lg transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Telemetry
          </button>
        </div>
      </div>

      {/* Action Notification Banner */}
      {actionMessage && (
        <div
          className={`p-4 rounded-xl text-xs font-medium flex items-center justify-between ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          <span>{actionMessage.text}</span>
          <button onClick={() => setActionMessage(null)} className="text-xs font-bold px-2">✕</button>
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-stone-200 dark:border-stone-800">
        {[
          { id: 'overview', label: 'Provider Overview', icon: Activity },
          { id: 'colleges', label: 'Institutions & Tenants', icon: Building2 },
          { id: 'logs', label: 'App Logs & Audit', icon: FileText },
          { id: 'staff', label: 'Staff Directory', icon: Users },
          { id: 'delegations', label: 'Permission Delegation', icon: Key },
          { id: 'database', label: 'Database Studio', icon: Database },
          { id: 'settings', label: 'Platform Settings', icon: Settings },
          { id: 'emergency', label: 'Emergency Controls', icon: AlertOctagon },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                isActive
                  ? 'bg-[#203653] text-white shadow-sm'
                  : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Overview */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 rounded-xl">
              <span className="text-xs font-medium text-stone-500">Registered Institutions</span>
              <p className="text-2xl font-bold text-[#203653] dark:text-white mt-1">
                {metrics?.totalInstitutions ?? colleges.length}
              </p>
              <span className="text-[11px] text-emerald-600 font-medium">
                {metrics?.activeInstitutions ?? colleges.filter((c) => c.is_active).length} Active Isolated Tenants
              </span>
            </div>

            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 rounded-xl">
              <span className="text-xs font-medium text-stone-500">Platform Students</span>
              <p className="text-2xl font-bold text-[#203653] dark:text-white mt-1">
                {metrics?.totalStudents ?? '...'}
              </p>
              <span className="text-[11px] text-emerald-600 font-medium">
                {metrics?.eligibleStudents ?? 0} Eligible · {metrics?.occupancyRatePercent ?? 0}% Bed Occupancy
              </span>
            </div>

            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 rounded-xl">
              <span className="text-xs font-medium text-stone-500">Hostel Staff</span>
              <p className="text-2xl font-bold text-[#203653] dark:text-white mt-1">
                {metrics?.totalStaff ?? '...'}
              </p>
              <span className="text-[11px] text-stone-500 font-medium">
                {staffList.filter((s) => s.role === 'WARDEN').length} Wardens, {staffList.filter((s) => s.role === 'DEPUTY_WARDEN').length} Deputies
              </span>
            </div>

            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 rounded-xl">
              <span className="text-xs font-medium text-stone-500">Active Delegations</span>
              <p className="text-2xl font-bold text-[#2C8279] mt-1">
                {metrics?.activeDelegations ?? 0}
              </p>
              <span className="text-[11px] text-stone-500 font-medium">
                Time-bound Chief Warden authority
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-6 rounded-2xl space-y-4">
              <h3 className="text-sm font-bold text-[#203653] dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#2C8279]" />
                Institutional Governance Hierarchy
              </h3>
              <div className="p-4 bg-stone-50 dark:bg-stone-800/50 rounded-xl space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-stone-200 dark:border-stone-700 pb-2">
                  <span className="font-semibold text-[#203653] dark:text-stone-200">CHIEF WARDEN / SUPER ADMIN</span>
                  <span className="bg-[#2C8279]/10 text-[#2C8279] px-2 py-0.5 rounded font-mono font-bold">ADM001 (Sole Singleton)</span>
                </div>
                <div className="pl-4 space-y-2 border-l-2 border-[#2C8279]">
                  <div className="flex items-center justify-between">
                    <span className="text-stone-600 dark:text-stone-300">Warden (Building Scoped)</span>
                    <span className="text-stone-500 font-mono">1 per hostel block</span>
                  </div>
                  <div className="pl-4 flex items-center justify-between text-stone-500">
                    <span>↳ Deputy Warden</span>
                    <span className="font-mono">1 per Warden</span>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-stone-200 dark:border-stone-700">
                  <span className="font-semibold text-stone-700 dark:text-stone-300">HOSTEL OFFICE DESK</span>
                  <span className="text-stone-500 font-mono">Independent Operations</span>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-6 rounded-2xl space-y-4">
              <h3 className="text-sm font-bold text-[#203653] dark:text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#2C8279]" />
                Quick Executive Operations
              </h3>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <button
                  onClick={() => setActiveTab('colleges')}
                  className="p-3 bg-stone-50 hover:bg-stone-100 dark:bg-stone-800 dark:hover:bg-stone-700 rounded-xl text-left border border-stone-200 dark:border-stone-700 transition"
                >
                  <Building2 className="w-4 h-4 text-[#2C8279] mb-1" />
                  <span className="font-bold block text-stone-800 dark:text-white">Colleges & Campuses</span>
                  <span className="text-[11px] text-stone-500">Manage institutions & tenants</span>
                </button>
                <button
                  onClick={() => setActiveTab('delegations')}
                  className="p-3 bg-stone-50 hover:bg-stone-100 dark:bg-stone-800 dark:hover:bg-stone-700 rounded-xl text-left border border-stone-200 dark:border-stone-700 transition"
                >
                  <Key className="w-4 h-4 text-[#2C8279] mb-1" />
                  <span className="font-bold block text-stone-800 dark:text-white">Delegate Access</span>
                  <span className="text-[11px] text-stone-500">Temporary delegation to staff</span>
                </button>
                <button
                  onClick={() => setActiveTab('database')}
                  className="p-3 bg-stone-50 hover:bg-stone-100 dark:bg-stone-800 dark:hover:bg-stone-700 rounded-xl text-left border border-stone-200 dark:border-stone-700 transition"
                >
                  <Database className="w-4 h-4 text-[#2C8279] mb-1" />
                  <span className="font-bold block text-stone-800 dark:text-white">Database Studio</span>
                  <span className="text-[11px] text-stone-500">Inspect tables & snapshots</span>
                </button>
                <button
                  onClick={() => setActiveTab('emergency')}
                  className="p-3 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/20 rounded-xl text-left border border-rose-200 dark:border-rose-900 transition"
                >
                  <AlertOctagon className="w-4 h-4 text-rose-600 mb-1" />
                  <span className="font-bold block text-rose-800 dark:text-rose-300">Kill Switch</span>
                  <span className="text-[11px] text-rose-600 dark:text-rose-400">Emergency pause allocation</span>
                </button>
              </div>
            </div>
          </div>

          {/* Platform & Environment Diagnostics + Applied Migrations */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-sm text-[#203653] dark:text-white">Platform &amp; Environment Diagnostics</h3>
                  <p className="text-xs text-stone-500">Live server runtime &amp; integration readiness (non-secret)</p>
                </div>
                <button
                  onClick={() => fetchDiagnostics()}
                  className="px-3 py-1.5 text-xs font-semibold border border-stone-200 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-800"
                >
                  Refresh
                </button>
              </div>
              {diagnostics ? (
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-xl bg-stone-50 dark:bg-stone-800/50 flex justify-between items-center">
                    <span className="text-stone-500">Environment</span>
                    <span className="font-mono font-bold uppercase text-[#203653] dark:text-white">{String(diagnostics.environment ?? 'unknown')}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-stone-50 dark:bg-stone-800/50 flex justify-between items-center">
                    <span className="text-stone-500">PostgreSQL</span>
                    <span className={`font-bold ${diagnostics.databaseConfigured ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {diagnostics.databaseConfigured ? (diagnostics.databaseSsl ? 'Configured (SSL)' : 'Configured') : 'Missing'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-stone-50 dark:bg-stone-800/50 flex justify-between items-center">
                    <span className="text-stone-500">Auto-Migrate / Seed</span>
                    <span className="font-mono font-semibold text-stone-700 dark:text-stone-200">
                      {diagnostics.autoMigrate ? 'ON' : 'OFF'} / {diagnostics.autoSeed ? 'ON' : 'OFF'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-stone-50 dark:bg-stone-800/50 flex justify-between items-center">
                    <span className="text-stone-500">Email (Resend / SMTP)</span>
                    <span className={`font-semibold ${diagnostics.emailProviderConfigured ? 'text-stone-700 dark:text-stone-200' : 'text-amber-600'}`}>
                      {diagnostics.emailProviderConfigured ? diagnostics.emailProvider : 'Not configured'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-stone-50 dark:bg-stone-800/50 flex justify-between items-center">
                    <span className="text-stone-500">MFA Encryption</span>
                    <span className={`font-bold ${diagnostics.mfaEncryptionConfigured ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {diagnostics.mfaEncryptionConfigured ? 'Ready' : 'Not Configured'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-stone-50 dark:bg-stone-800/50 flex justify-between items-center">
                    <span className="text-stone-500">CORS Origins</span>
                    <span className="font-mono font-bold text-stone-700 dark:text-stone-200">{Number(diagnostics.allowedOriginsCount ?? 0)}</span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-stone-500">Diagnostics unavailable or loading...</p>
              )}
            </div>

            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-sm text-[#203653] dark:text-white">Applied Schema Migrations</h3>
                  <p className="text-xs text-stone-500">Latest 25 PostgreSQL migrations in schema_migrations</p>
                </div>
                <span className="px-2.5 py-1 text-[11px] font-mono font-bold rounded-full bg-[#2C8279]/10 text-[#2C8279]">
                  {appliedMigrations.length} shown
                </span>
              </div>
              {appliedMigrations.length > 0 ? (
                <div className="max-h-52 overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800 border border-stone-100 dark:border-stone-800 rounded-xl">
                  {appliedMigrations.map((m) => (
                    <div key={m.id} className="px-3 py-2 flex items-center justify-between text-xs">
                      <div className="min-w-0 pr-2">
                        <span className="font-mono font-semibold text-[#203653] dark:text-stone-200 block truncate">{m.name}</span>
                        <span className="font-mono text-[10px] text-stone-400">{m.id}</span>
                      </div>
                      <span className="text-[10px] text-stone-500 whitespace-nowrap">
                        {m.applied_at ? new Date(m.applied_at).toLocaleString() : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-stone-500">No migration records returned.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab: Colleges & Institutions Management */}
      {activeTab === 'colleges' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#203653] dark:text-white">Registered Colleges & Institutions</h2>
              <p className="text-xs text-stone-500">Multi-tenant management portal: Register institutions, define institutional domains, and assign initial Super Admins.</p>
            </div>
            <button
              onClick={() => setShowAddCollege(true)}
              className="flex items-center gap-2 px-3.5 py-2 bg-[#2C8279] hover:bg-[#256e66] text-white text-xs font-semibold rounded-xl transition shadow-xs"
            >
              <Plus className="w-4 h-4" />
              Register College
            </button>
          </div>

          {/* Add College Modal / Drawer */}
          {showAddCollege && (
            <div className="p-5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-stone-200 dark:border-stone-800 pb-3">
                <span className="text-xs font-bold text-[#203653] dark:text-white uppercase tracking-wider">Register New Institutional Tenant</span>
                <button onClick={() => setShowAddCollege(false)} className="text-stone-400 hover:text-stone-600 text-xs">✕ Close</button>
              </div>
              <form onSubmit={handleCreateCollege} className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block text-stone-600 dark:text-stone-300 font-semibold mb-1">College Code *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. SIT, BMS, RVCE"
                    value={newCollegeCode}
                    onChange={(e) => setNewCollegeCode(e.target.value)}
                    className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg uppercase"
                  />
                </div>
                <div>
                  <label className="block text-stone-600 dark:text-stone-300 font-semibold mb-1">Full Institution Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Siddaganga Institute of Technology"
                    value={newCollegeName}
                    onChange={(e) => setNewCollegeName(e.target.value)}
                    className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-stone-600 dark:text-stone-300 font-semibold mb-1">Official Domain (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. sit.ac.in"
                    value={newCollegeDomain}
                    onChange={(e) => setNewCollegeDomain(e.target.value)}
                    className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-stone-600 dark:text-stone-300 font-semibold mb-1">City *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Tumakuru"
                    value={newCollegeCity}
                    onChange={(e) => setNewCollegeCity(e.target.value)}
                    className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-stone-600 dark:text-stone-300 font-semibold mb-1">State *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Karnataka"
                    value={newCollegeState}
                    onChange={(e) => setNewCollegeState(e.target.value)}
                    className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-stone-600 dark:text-stone-300 font-semibold mb-1">Existing Chief Warden (Optional)</label>
                  <select
                    value={newCollegeChiefWarden}
                    onChange={(e) => setNewCollegeChiefWarden(e.target.value)}
                    className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg bg-white dark:bg-stone-900"
                  >
                    <option value="">Provision new Operator below or leave unassigned</option>
                    {staffList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({s.college_id} · {s.role})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-3 pt-2 border-t border-stone-200 dark:border-stone-700">
                  <h4 className="font-bold text-xs text-[#203653] dark:text-white mb-2">
                    Provision Institution Operator Account (Optional — logs into standard portal `/`, NOT `/executive`)
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-stone-600 dark:text-stone-300 font-semibold mb-1">Operator ID</label>
                      <input
                        type="text"
                        placeholder={newCollegeCode ? `OP-${newCollegeCode.toUpperCase()}-01` : 'e.g. OP-MIT-01'}
                        value={newOperatorId}
                        onChange={(e) => setNewOperatorId(e.target.value)}
                        className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg font-mono uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-stone-600 dark:text-stone-300 font-semibold mb-1">Operator Name</label>
                      <input
                        type="text"
                        placeholder="e.g. Dr. Rajesh Rao"
                        value={newOperatorName}
                        onChange={(e) => setNewOperatorName(e.target.value)}
                        className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-stone-600 dark:text-stone-300 font-semibold mb-1">Operator Email</label>
                      <input
                        type="email"
                        placeholder="warden@college.edu"
                        value={newOperatorEmail}
                        onChange={(e) => setNewOperatorEmail(e.target.value)}
                        className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-stone-600 dark:text-stone-300 font-semibold mb-1">Initial Password</label>
                      <input
                        type="password"
                        placeholder="Min 8 characters"
                        value={newOperatorPassword}
                        onChange={(e) => setNewOperatorPassword(e.target.value)}
                        className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg"
                      />
                    </div>
                  </div>
                </div>
                <div className="md:col-span-3 flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddCollege(false)}
                    className="px-4 py-2 border border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 font-semibold rounded-lg hover:bg-stone-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#2C8279] text-white font-semibold rounded-lg hover:bg-[#256e66]"
                  >
                    Save &amp; Register Institution
                  </button>
                </div>
              </form>
            </div>
          )}

          {editingCollege && (
            <div className="bg-white dark:bg-stone-900 border border-[#203653]/30 rounded-2xl p-6 shadow-md space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-[#203653] dark:text-white">
                  Edit Institution: {editingCollege.name} ({editingCollege.code})
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingCollege(null)}
                  className="text-xs font-semibold text-stone-500 hover:text-stone-800"
                >
                  Close
                </button>
              </div>
              <form onSubmit={handleUpdateCollege} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">Institution Name</label>
                  <input
                    required
                    value={editingCollege.name}
                    onChange={(e) => setEditingCollege({ ...editingCollege, name: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-200 dark:border-stone-700 rounded-lg bg-stone-50 dark:bg-stone-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">Institutional Domain</label>
                  <input
                    value={editingCollege.domain || ''}
                    onChange={(e) => setEditingCollege({ ...editingCollege, domain: e.target.value })}
                    placeholder="e.g. sit.ac.in"
                    className="w-full px-3 py-2 border border-stone-200 dark:border-stone-700 rounded-lg bg-stone-50 dark:bg-stone-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">Chief Warden</label>
                  <select
                    value={editingCollege.chief_warden_user_id || ''}
                    onChange={(e) => setEditingCollege({ ...editingCollege, chief_warden_user_id: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-200 dark:border-stone-700 rounded-lg bg-stone-50 dark:bg-stone-800"
                  >
                    <option value="">Unassigned</option>
                    {staffList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({s.role} · {s.id})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">City</label>
                  <input
                    value={editingCollege.city || ''}
                    onChange={(e) => setEditingCollege({ ...editingCollege, city: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-200 dark:border-stone-700 rounded-lg bg-stone-50 dark:bg-stone-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">State</label>
                  <input
                    value={editingCollege.state || ''}
                    onChange={(e) => setEditingCollege({ ...editingCollege, state: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-200 dark:border-stone-700 rounded-lg bg-stone-50 dark:bg-stone-800"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingCollege.is_active}
                      onChange={(e) => setEditingCollege({ ...editingCollege, is_active: e.target.checked })}
                      className="rounded border-stone-300"
                    />
                    Institution Active
                  </label>
                </div>
                <div className="md:col-span-2 lg:col-span-3 flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingCollege(null)}
                    className="px-4 py-2 border border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 font-semibold rounded-lg hover:bg-stone-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#203653] text-white font-semibold rounded-lg hover:bg-[#182940]"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* College Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {colleges.map((c) => (
              <div key={c.id} className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-5 shadow-sm space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-[#203653] dark:text-white">{c.name}</span>
                      <span className="bg-[#2C8279]/10 text-[#2C8279] font-mono font-bold text-[10px] px-2 py-0.5 rounded">
                        {c.code}
                      </span>
                    </div>
                    <span className="text-xs text-stone-500 block mt-0.5">{c.city}, {c.state}</span>
                  </div>
                  <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${c.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                    {c.is_active ? 'ACTIVE' : 'INACTIVE'}
                  </span>
                </div>

                <div className="p-3 bg-stone-50 dark:bg-stone-800/50 rounded-xl space-y-1.5 text-xs">
                  <div className="flex justify-between text-stone-600 dark:text-stone-300">
                    <span>Hostel Blocks:</span>
                    <span className="font-bold">{c.building_count}</span>
                  </div>
                  <div className="flex justify-between text-stone-600 dark:text-stone-300">
                    <span>Registered Students:</span>
                    <span className="font-bold">{c.student_count}</span>
                  </div>
                  <div className="flex justify-between text-stone-600 dark:text-stone-300">
                    <span>Domain:</span>
                    <span className="font-mono text-[11px]">{c.domain || 'Not assigned'}</span>
                  </div>
                  <div className="flex justify-between text-stone-600 dark:text-stone-300">
                    <span>Operator ID:</span>
                    <span className="font-mono font-bold text-[#203653] dark:text-[#63D6C6]">{c.chief_warden_college_id || 'Unassigned'}</span>
                  </div>
                  <div className="flex justify-between text-stone-600 dark:text-stone-300">
                    <span>Chief Warden:</span>
                    <span className="font-semibold truncate max-w-[150px]">{c.chief_warden_name || c.chief_warden_user_id || 'Unassigned'}</span>
                  </div>
                </div>

                <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex justify-between items-center text-xs">
                  <span className="text-[10px] text-stone-400">Created {new Date(c.created_at).toLocaleDateString()}</span>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setEditingCollege(c)}
                      className="text-[#2C8279] hover:text-[#203653] font-semibold text-xs"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => handleToggleCollegeActive(c)}
                      className="text-stone-500 hover:text-[#203653] font-semibold text-xs"
                    >
                      {c.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab: App Logs & Audit Trail */}
      {activeTab === 'logs' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-base text-[#203653] dark:text-white">Platform Audit Logs</h2>
                <p className="text-xs text-stone-500">Latest immutable application events across all isolated institutions</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Filter by action, actor, or target..."
                  className="px-3 py-1.5 text-xs border border-stone-200 dark:border-stone-700 rounded-lg bg-stone-50 dark:bg-stone-800"
                />
                <button
                  onClick={() => fetchLogs(logSearch)}
                  className="px-3 py-1.5 text-xs font-semibold bg-[#203653] text-white rounded-lg hover:bg-[#182940]"
                >
                  Search / Refresh
                </button>
              </div>
            </div>

            {auditLogs.length > 0 ? (
              <div className="max-h-96 overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800 border border-stone-100 dark:border-stone-800 rounded-xl">
                {auditLogs.map((log) => (
                  <div key={log.id} className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-[#203653] dark:text-[#63D6C6]">{log.action}</span>
                        <span className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 font-mono text-[10px] text-stone-600 dark:text-stone-300">
                          {log.target_type}: {log.target_id}
                        </span>
                        <span className="text-[11px] text-stone-500">by {log.actor_id}</span>
                      </div>
                      {log.reason && <p className="text-stone-600 dark:text-stone-400 truncate">{log.reason}</p>}
                    </div>
                    <span className="text-[10px] font-mono text-stone-400 whitespace-nowrap">
                      {log.created_at ? new Date(log.created_at).toLocaleString() : '—'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-stone-500">No audit log entries matched your filter.</p>
            )}
          </div>

          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-6 shadow-sm space-y-4">
            <h2 className="font-bold text-base text-[#203653] dark:text-white">System Incidents &amp; Emergency Events</h2>
            {incidents.length > 0 ? (
              <div className="divide-y divide-stone-100 dark:divide-stone-800 border border-stone-100 dark:border-stone-800 rounded-xl">
                {incidents.map((inc) => (
                  <div key={inc.id} className="px-4 py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">{inc.severity}</span>
                        <span className="font-mono font-bold text-[#203653] dark:text-white">{inc.incident_type}</span>
                        <span className="text-stone-400">({inc.affected_module})</span>
                      </div>
                      <p className="text-stone-600 dark:text-stone-300">{inc.description}</p>
                      <p className="text-[11px] text-stone-500">Action: {inc.action_taken}</p>
                    </div>
                    <span className="text-[10px] font-mono text-stone-400 whitespace-nowrap">
                      {inc.created_at ? new Date(inc.created_at).toLocaleString() : '—'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-stone-500">No system incidents recorded.</p>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Staff Management */}
      {activeTab === 'staff' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#203653] dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-[#2C8279]" />
                Hostel Staff Roster &amp; Hierarchy
              </h2>
              <div className="flex items-center gap-3">
                <span className="text-xs text-stone-500">{staffList.length} total staff accounts</span>
                <button
                  onClick={() => setShowAddStaff((v) => !v)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[#2C8279] hover:bg-[#236b63] text-white text-xs font-semibold rounded-lg transition"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {showAddStaff ? 'Cancel' : 'Add Staff'}
                </button>
              </div>
            </div>

            {showAddStaff && (
              <form onSubmit={handleCreateStaff} className="p-4 bg-stone-50 dark:bg-stone-800/40 border-b border-stone-200 dark:border-stone-800 grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
                <input
                  type="text"
                  required
                  placeholder="Staff ID (e.g. OFF006)"
                  value={newStaffCollegeId}
                  onChange={(e) => setNewStaffCollegeId(e.target.value)}
                  className="p-2 border border-stone-300 dark:border-stone-700 rounded-lg uppercase bg-white dark:bg-stone-900"
                />
                <input
                  type="text"
                  required
                  placeholder="Full Name"
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                  className="p-2 border border-stone-300 dark:border-stone-700 rounded-lg bg-white dark:bg-stone-900"
                />
                <input
                  type="email"
                  required
                  placeholder="Institutional Email"
                  value={newStaffEmail}
                  onChange={(e) => setNewStaffEmail(e.target.value)}
                  className="p-2 border border-stone-300 dark:border-stone-700 rounded-lg bg-white dark:bg-stone-900"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  placeholder="Initial Password (min 8)"
                  value={newStaffPassword}
                  onChange={(e) => setNewStaffPassword(e.target.value)}
                  className="p-2 border border-stone-300 dark:border-stone-700 rounded-lg bg-white dark:bg-stone-900"
                />
                <div className="flex gap-2">
                  <select
                    value={newStaffRole}
                    onChange={(e) => setNewStaffRole(e.target.value)}
                    className="flex-1 p-2 border border-stone-300 dark:border-stone-700 rounded-lg bg-white dark:bg-stone-900"
                  >
                    <option value="HOSTEL_OFFICE">HOSTEL_OFFICE</option>
                    <option value="WARDEN">WARDEN</option>
                    <option value="DEPUTY_WARDEN">DEPUTY_WARDEN</option>
                    <option value="PROCTOR">PROCTOR</option>
                    <option value="CHIEF_WARDEN">CHIEF_WARDEN</option>
                  </select>
                  <button
                    type="submit"
                    className="px-3 py-2 bg-[#203653] hover:bg-[#15253b] text-white font-semibold rounded-lg transition whitespace-nowrap"
                  >
                    Create
                  </button>
                </div>
              </form>
            )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50 dark:bg-stone-800 text-stone-600 dark:text-stone-300 font-semibold border-b border-stone-200 dark:border-stone-700">
                <tr>
                  <th className="p-3">Staff Identity</th>
                  <th className="p-3">Role & Scope</th>
                  <th className="p-3">Building Assignment</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {staffList.map((staff) => (
                  <tr key={staff.id} className="hover:bg-stone-50 dark:hover:bg-stone-800/50">
                    <td className="p-3">
                      <div className="font-bold text-stone-900 dark:text-white">{staff.full_name}</div>
                      <div className="text-[11px] text-stone-500 font-mono">{staff.college_id} • {staff.email}</div>
                    </td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        staff.role === 'SUPER_ADMIN' ? 'bg-purple-100 text-purple-800' :
                        staff.role === 'CHIEF_WARDEN' ? 'bg-blue-100 text-blue-800' :
                        staff.role === 'WARDEN' ? 'bg-emerald-100 text-emerald-800' :
                        staff.role === 'DEPUTY_WARDEN' ? 'bg-teal-100 text-teal-800' :
                        'bg-stone-100 text-stone-800 dark:bg-stone-800 dark:text-stone-300'
                      }`}>
                        {staff.role}
                      </span>
                      <div className="text-[10px] text-stone-400 mt-0.5">Scope: {staff.scope_type}</div>
                    </td>
                    <td className="p-3">
                      <div className="font-medium text-stone-700 dark:text-stone-300">
                        {staff.building_name || 'All Hostels (System)'}
                      </div>
                      {staff.supervisor_warden_name && (
                        <div className="text-[10px] text-stone-400">Supervisor: {staff.supervisor_warden_name}</div>
                      )}
                    </td>
                    <td className="p-3">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        staff.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                      }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${staff.is_active ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                        {staff.is_active ? 'Active' : 'Deactivated'}
                      </span>
                    </td>
                    <td className="p-3 text-right">
                      <button
                        onClick={() => handleForceSessionBump(staff.id)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded transition"
                        title="Bump session version and disconnect active logins"
                      >
                        Revoke Sessions
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      {/* Tab 3: Permission Delegations */}
      {activeTab === 'delegations' && (
        <div className="space-y-6">
          {/* Grant Form */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-6 rounded-2xl shadow-sm space-y-4">
            <h2 className="text-sm font-bold text-[#203653] dark:text-white flex items-center gap-2">
              <Key className="w-4 h-4 text-[#2C8279]" />
              Grant Temporary Granular Authority
            </h2>
            <form onSubmit={handleGrantDelegation} className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-stone-700 dark:text-stone-300 mb-1">Grantee Staff Member</label>
                <select
                  value={granteeId}
                  onChange={(e) => setGranteeId(e.target.value)}
                  className="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-white dark:bg-stone-800 text-stone-900 dark:text-white"
                  required
                >
                  <option value="">Select staff recipient...</option>
                  {staffList.filter((s) => s.role !== 'SUPER_ADMIN').map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} ({s.college_id} - {s.role})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-stone-700 dark:text-stone-300 mb-1">Permission Action</label>
                <select
                  value={permAction}
                  onChange={(e) => setPermAction(e.target.value)}
                  className="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-white dark:bg-stone-800 text-stone-900 dark:text-white"
                >
                  <option value="inventory.manage">inventory.manage (Edit rooms & beds)</option>
                  <option value="cycle.manage">cycle.manage (Start/pause cycles)</option>
                  <option value="student.edit_priority">student.edit_priority (Verify priorities)</option>
                  <option value="fee.verify">fee.verify (Verify student fees)</option>
                  <option value="complaint.manage">complaint.manage (Resolve complaints)</option>
                  <option value="floor_plan.edit">floor_plan.edit (Draft CAD layouts)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-stone-700 dark:text-stone-300 mb-1">Duration Window</label>
                <select
                  value={delegationHours}
                  onChange={(e) => setDelegationHours(e.target.value)}
                  className="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-white dark:bg-stone-800 text-stone-900 dark:text-white"
                >
                  <option value="4">4 Hours (Quick Task)</option>
                  <option value="12">12 Hours (Half-day)</option>
                  <option value="24">24 Hours (Full Day)</option>
                  <option value="72">72 Hours (Weekend Window)</option>
                  <option value="168">7 Days (Weekly Desk)</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="block font-semibold text-stone-700 dark:text-stone-300 mb-1">Delegation Justification Notes</label>
                <input
                  type="text"
                  value={delegationNotes}
                  onChange={(e) => setDelegationNotes(e.target.value)}
                  placeholder="e.g. Authorized to verify Fall 2026 backlog fee payments"
                  className="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-white dark:bg-stone-800 text-stone-900 dark:text-white"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full py-2.5 px-4 bg-[#2C8279] hover:bg-[#236b63] text-white font-semibold rounded-xl transition"
                >
                  Grant Delegation
                </button>
              </div>
            </form>
          </div>

          {/* Active Delegations Table */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-stone-200 dark:border-stone-800">
              <h3 className="text-sm font-bold text-[#203653] dark:text-white">Active & Past Delegations</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-stone-50 dark:bg-stone-800 text-stone-600 dark:text-stone-300 font-semibold border-b border-stone-200 dark:border-stone-700">
                  <tr>
                    <th className="p-3">Grantee</th>
                    <th className="p-3">Delegated Action</th>
                    <th className="p-3">Expires At</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {delegations.map((del) => (
                    <tr key={del.id} className="hover:bg-stone-50 dark:hover:bg-stone-800/50">
                      <td className="p-3">
                        <div className="font-bold text-stone-900 dark:text-white">{del.grantee_name || del.grantee_user_id}</div>
                        <div className="text-[11px] text-stone-500">{del.delegation_notes || 'No notes'}</div>
                      </td>
                      <td className="p-3">
                        <span className="font-mono bg-stone-100 dark:bg-stone-800 px-2 py-0.5 rounded text-stone-800 dark:text-stone-200">
                          {del.permission_action}
                        </span>
                      </td>
                      <td className="p-3 text-stone-600 dark:text-stone-300">
                        {new Date(del.expires_at).toLocaleString()}
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          del.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400'
                        }`}>
                          {del.status}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        {del.status === 'ACTIVE' && (
                          <button
                            onClick={() => handleRevokeDelegation(del.id)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded transition"
                          >
                            Revoke Now
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {delegations.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-stone-500">
                        No active permission delegations recorded.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Database Studio */}
      {activeTab === 'database' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Tables List */}
            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#203653] dark:text-white flex items-center gap-1.5">
                  <Database className="w-4 h-4 text-[#2C8279]" />
                  Database Tables
                </h3>
                <span className="text-[11px] text-stone-400">{tables.length} tables</span>
              </div>
              <div className="space-y-1 max-h-96 overflow-y-auto">
                {tables.map((t) => (
                  <button
                    key={t.tableName}
                    onClick={() => handleInspectTable(t.tableName)}
                    className={`w-full flex items-center justify-between p-2 rounded-lg text-xs transition ${
                      selectedTable === t.tableName
                        ? 'bg-[#203653] text-white font-semibold'
                        : 'hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    <span className="font-mono">{t.tableName}</span>
                    <span className="text-[11px] opacity-75">{t.rowCount} rows</span>
                  </button>
                ))}
              </div>
            </div>

            {/* SQL Console */}
            <div className="md:col-span-2 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#203653] dark:text-white flex items-center gap-1.5">
                  <Terminal className="w-4 h-4 text-[#2C8279]" />
                  Controlled SQL Console
                </h3>
                <label className="flex items-center gap-1.5 text-xs text-rose-600 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={breakGlass}
                    onChange={(e) => setBreakGlass(e.target.checked)}
                    className="rounded text-rose-600"
                  />
                  Break-Glass Mutation Guard
                </label>
              </div>

              <textarea
                value={rawSql}
                onChange={(e) => setRawSql(e.target.value)}
                placeholder="SELECT * FROM users LIMIT 10;"
                rows={4}
                className="w-full p-3 font-mono text-xs border border-stone-300 dark:border-stone-700 rounded-xl bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#2C8279]"
              />

              <div className="flex items-center justify-between">
                <span className="text-[11px] text-stone-500">
                  Destructive commands on audit_logs & governance tables are strictly blocked.
                </span>
                <button
                  onClick={handleExecuteSql}
                  className="px-4 py-2 bg-[#203653] hover:bg-[#15253b] text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 transition"
                >
                  <Play className="w-3.5 h-3.5" />
                  Execute Query
                </button>
              </div>

              {queryResult && (
                <div className="mt-3 p-3 bg-stone-50 dark:bg-stone-950 rounded-xl border border-stone-200 dark:border-stone-800 text-xs space-y-2">
                  <div className="flex items-center justify-between text-stone-500 text-[11px]">
                    <span>Returned {queryResult.rowCount} rows</span>
                    <span>Time: {queryResult.executionTimeMs}ms</span>
                  </div>
                  <div className="max-h-48 overflow-auto font-mono text-[11px]">
                    <pre>{JSON.stringify(queryResult.rows, null, 2)}</pre>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Table Data Preview */}
          {selectedTable && (
            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl overflow-hidden shadow-sm">
              <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
                <h4 className="text-sm font-bold text-[#203653] dark:text-white font-mono">
                  Table Preview: {selectedTable}
                </h4>
                <span className="text-xs text-stone-500">Showing first 20 records</span>
              </div>
              <div className="overflow-x-auto max-h-80">
                {tableRows.length > 0 ? (
                  <table className="w-full text-left text-xs font-mono">
                    <thead className="bg-stone-50 dark:bg-stone-800 border-b border-stone-200 dark:border-stone-700">
                      <tr>
                        {Object.keys(tableRows[0]).map((col) => (
                          <th key={col} className="p-2.5 text-stone-600 dark:text-stone-300">{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                      {tableRows.map((r, i) => (
                        <tr key={i} className="hover:bg-stone-50 dark:hover:bg-stone-800/50">
                          {Object.values(r).map((val: any, j) => (
                            <td key={j} className="p-2.5 truncate max-w-xs text-stone-700 dark:text-stone-300">
                              {typeof val === 'object' ? JSON.stringify(val) : String(val)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="p-6 text-center text-stone-500 text-xs">Table is empty.</div>
                )}
              </div>
            </div>
          )}

          {/* Backups List */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#203653] dark:text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#2C8279]" />
                Institutional Database Backups & Snapshots
              </h3>
              <button
                onClick={handleCreateBackup}
                className="px-3 py-1.5 text-xs font-semibold bg-[#2C8279] text-white rounded-lg hover:bg-[#236b63] transition"
              >
                Take Snapshot
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-stone-50 dark:bg-stone-800 text-stone-600 dark:text-stone-300 font-semibold border-b border-stone-200 dark:border-stone-700">
                  <tr>
                    <th className="p-3">Backup Label</th>
                    <th className="p-3">File / Manifest</th>
                    <th className="p-3">Checksum (SHA-256)</th>
                    <th className="p-3">Created At</th>
                    <th className="p-3">Integrity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {backups.map((b) => (
                    <tr key={b.id} className="hover:bg-stone-50 dark:hover:bg-stone-800/50">
                      <td className="p-3 font-semibold text-stone-900 dark:text-white">{b.backup_label}</td>
                      <td className="p-3 font-mono text-stone-500 text-[11px]">{b.file_name}</td>
                      <td className="p-3 font-mono text-[11px] text-stone-400 truncate max-w-xs">{b.sha256_checksum}</td>
                      <td className="p-3 text-stone-500">{new Date(b.created_at).toLocaleString()}</td>
                      <td className="p-3">
                        <span className="inline-flex items-center gap-1 text-emerald-600 font-bold text-[11px]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Verified
                        </span>
                      </td>
                    </tr>
                  ))}
                  {backups.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-stone-500">
                        No snapshots taken yet. Click "Take Snapshot" to capture current database state.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: Settings */}
      {activeTab === 'settings' && (
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-6 rounded-2xl shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-[#203653] dark:text-white flex items-center gap-2">
            <Settings className="w-4 h-4 text-[#2C8279]" />
            Dynamic System Settings &amp; Quota Policies
          </h2>
          <form onSubmit={handleSaveSettings} className="space-y-4 text-xs">
            <div className="p-4 border border-stone-200 dark:border-stone-800 rounded-xl space-y-2">
              <span className="font-bold text-stone-800 dark:text-stone-200">Allocation Turn Parameters</span>
              <p className="text-stone-500 text-[11px]">
                Default allocation cycle parameters: turn duration, waiting room threshold, and late grace periods.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <div>
                  <label className="text-[11px] text-stone-500 block mb-1">Turn Duration (s)</label>
                  <input
                    type="number"
                    min={30}
                    max={3600}
                    value={turnDurationInput}
                    onChange={(e) => setTurnDurationInput(parseInt(e.target.value, 10) || 120)}
                    className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-xs bg-white dark:bg-stone-950"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-stone-500 block mb-1">Grace Period (s)</label>
                  <input
                    type="number"
                    min={60}
                    max={3600}
                    value={gracePeriodInput}
                    onChange={(e) => setGracePeriodInput(parseInt(e.target.value, 10) || 360)}
                    className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-xs bg-white dark:bg-stone-950"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-stone-500 block mb-1">Waiting Room Cap</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={waitingRoomCapInput}
                    onChange={(e) => setWaitingRoomCapInput(parseInt(e.target.value, 10) || 20)}
                    className="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-xs bg-white dark:bg-stone-950"
                  />
                </div>
              </div>
              <div className="pt-3 flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-4 py-2 bg-[#2C8279] hover:bg-[#236b63] disabled:opacity-60 text-white font-semibold rounded-lg transition"
                >
                  {savingSettings ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Tab 6: Emergency Controls */}
      {activeTab === 'emergency' && (
        <div className="bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 p-6 rounded-2xl shadow-sm space-y-6">
          <div className="flex items-center gap-3 text-rose-800 dark:text-rose-300">
            <AlertOctagon className="w-6 h-6 text-rose-600" />
            <div>
              <h2 className="text-base font-bold">Emergency Operations & Campus Kill Switch</h2>
              <p className="text-xs text-rose-600 dark:text-rose-400">
                Restricted administrative procedures. Exercised exclusively under Chief Warden authority during system anomalies.
              </p>
            </div>
          </div>

          <div className="p-5 bg-white dark:bg-stone-900 border border-rose-200 dark:border-rose-900 rounded-xl space-y-4">
            <h3 className="text-xs font-bold text-rose-800 dark:text-rose-300 uppercase tracking-wider">
              1. Emergency Allocation Engine Kill Switch
            </h3>
            <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
              Instantly halts all active allocation cycles campus-wide, prevents turn increments, and locks seats against confirmation.
            </p>
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">
                Institutional Justification (Mandatory for Audit Log)
              </label>
              <input
                type="text"
                value={emergencyReason}
                onChange={(e) => setEmergencyReason(e.target.value)}
                placeholder="e.g. Server maintenance outage / network incident in BVB block"
                className="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-xs bg-stone-50 dark:bg-stone-800 text-stone-900 dark:text-white"
              />
              <button
                onClick={handleEmergencyPause}
                className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-xl text-xs transition flex items-center gap-2"
              >
                <Pause className="w-4 h-4" />
                Activate Kill Switch (Pause Active Cycles)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
