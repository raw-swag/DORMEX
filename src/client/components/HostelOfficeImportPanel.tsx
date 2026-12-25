import React, { useState, useEffect } from 'react';
import { apiFetch } from '../context/AuthContext.js';
import {
  Upload,
  UserPlus,
  Mail,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  FileSpreadsheet,
  ShieldAlert,
} from 'lucide-react';

interface HostelOfficeImportPanelProps {
  onStudentsUpdated: () => void;
}

export const HostelOfficeImportPanel: React.FC<HostelOfficeImportPanelProps> = ({
  onStudentsUpdated,
}) => {
  const [activeMode, setActiveMode] = useState<'import' | 'manual' | 'delivery'>('import');
  const [preview, setPreview] = useState<any | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [approving, setApproving] = useState(false);
  const [sendEmailsOnApprove, setSendEmailsOnApprove] = useState(true);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Manual student registration form
  const [manualUsn, setManualUsn] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualYear, setManualYear] = useState(1);
  const [manualSem, setManualSem] = useState(1);
  const [manualGender, setManualGender] = useState<'MALE' | 'FEMALE' | 'OTHER'>('MALE');
  const [manualQuota, setManualQuota] = useState('GENERAL');
  const [manualPriority, setManualPriority] = useState('');
  const [manualPriorityReason, setManualPriorityReason] = useState('');
  const [manualSendEmail, setManualSendEmail] = useState(true);
  const [manualSubmitting, setManualSubmitting] = useState(false);

  const normalizedManualUsn = manualUsn.trim().toUpperCase();
  const manualEmailPreview = normalizedManualUsn
    ? `${normalizedManualUsn.toLowerCase()}@sit.ac.in`
    : 'lowercase(usn)@sit.ac.in';
  const manualDeptMatch = normalizedManualUsn.match(/^[0-9][A-Z]{2}[0-9]{2}([A-Z]{2,4})[0-9]{2,4}$/);
  const manualDeptPreview = manualDeptMatch ? manualDeptMatch[1] : 'Auto-derived from USN';

  // Import & Email delivery history
  const [historyData, setHistoryData] = useState<{
    batches: any[];
    emailLogs: any[];
    activationStatus: any[];
    auditRecords: any[];
  } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [resendingUsn, setResendingUsn] = useState<string | null>(null);

  const loadImportHistory = async () => {
    setHistoryLoading(true);
    try {
      const res = await apiFetch('/api/institutional-students/imports');
      if (res.ok) {
        setHistoryData(await res.json());
      }
    } catch {}
    finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (activeMode === 'delivery') {
      loadImportHistory();
    }
  }, [activeMode]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusBanner(null);
    setPreviewLoading(true);
    try {
      const lower = file.name.toLowerCase();
      let payload: any = { filename: file.name, persistBatch: true };
      if (lower.endsWith('.csv')) {
        payload.csvText = await file.text();
      } else {
        const ab = await file.arrayBuffer();
        const bytes = new Uint8Array(ab);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        payload.fileBase64 = btoa(binary);
      }

      const res = await apiFetch('/api/institutional-students/import-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to parse student import workbook');
      }
      setPreview(data);
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err.message || 'Preview failed' });
    } finally {
      setPreviewLoading(false);
      e.target.value = '';
    }
  };

  const handleApproveImport = async () => {
    if (!preview?.batchId) return;
    setApproving(true);
    setStatusBanner(null);
    try {
      const res = await apiFetch('/api/institutional-students/import-approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId: preview.batchId,
          sendActivationEmails: sendEmailsOnApprove,
          appBaseUrl: window.location.origin,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Import approval failed');
      }
      setStatusBanner({
        type: 'success',
        text: `Approved batch ${data.batchId}: created ${data.importedCount} accounts, skipped ${data.skippedExistingCount} existing. Emails via ${data.emailDelivery.provider || 'no provider'}: attempted ${data.emailDelivery.attempted} (sent: ${data.emailDelivery.sent}, failed: ${data.emailDelivery.failed}, unavailable: ${data.emailDelivery.unavailable}).`,
      });
      setPreview(null);
      onStudentsUpdated();
      loadImportHistory();
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err.message || 'Approval failed' });
    } finally {
      setApproving(false);
    }
  };

  const handleManualCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualSubmitting(true);
    setStatusBanner(null);
    try {
      const trimmedPriority = manualPriority.trim();
      let parsedPriority: number | undefined;
      if (trimmedPriority !== '') {
        const numeric = Number(trimmedPriority);
        if (!Number.isInteger(numeric) || numeric < 1) {
          throw new Error('Priority number must be a positive whole number (1 or greater), or left blank for Priority Pending.');
        }
        parsedPriority = numeric;
      }

      const res = await apiFetch('/api/institutional-students', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          usn: normalizedManualUsn,
          full_name: manualName.trim(),
          academic_year: Number(manualYear) || 1,
          current_semester: Number(manualSem) || 1,
          gender: manualGender,
          quota_category: manualQuota,
          assigned_priority: parsedPriority,
          priority_reason: manualPriorityReason.trim() || undefined,
          sendActivationEmail: manualSendEmail,
          appBaseUrl: window.location.origin,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to register student');
      }
      const deliveryNote = data.emailDelivery?.attempted
        ? data.emailDelivery.status === 'SENT'
          ? ` Activation email sent via ${data.emailDelivery.provider || 'configured provider'}.`
          : data.emailDelivery.status === 'UNAVAILABLE'
            ? ' Activation email unavailable: email provider is not configured.'
            : ` Warning: Activation email failed via ${data.emailDelivery.provider || 'configured provider'} (${data.emailDelivery.error || 'delivery error'}).`
        : '';
      const priorityNote =
        data.assignedPriority != null
          ? ` Priority #${data.assignedPriority} assigned.`
          : ' Priority Pending (assign after admission verification).';
      setStatusBanner({
        type: 'success',
        text: `Student ${data.student?.usn} created (${data.student?.email}) in PENDING_ACTIVATION state.${priorityNote}${deliveryNote}`,
      });
      setManualUsn('');
      setManualName('');
      setManualPriority('');
      setManualPriorityReason('');
      onStudentsUpdated();
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err.message || 'Registration failed' });
    } finally {
      setManualSubmitting(false);
    }
  };

  const handleResendActivation = async (usn: string) => {
    setResendingUsn(usn);
    setStatusBanner(null);
    try {
      const res = await apiFetch(`/api/institutional-students/${encodeURIComponent(usn)}/resend-activation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appBaseUrl: window.location.origin }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to resend activation email');
      }
      setStatusBanner({
        type: data.status === 'SENT' ? 'success' : 'error',
        text: data.status === 'SENT'
          ? `Activation email sent to ${data.email} via ${data.provider}.`
          : data.status === 'UNAVAILABLE'
            ? 'Activation email unavailable: the configured provider is not ready.'
            : `Activation email delivery failed for ${data.email} via ${data.provider}: ${data.error || 'Unknown error'}`,
      });
      await loadImportHistory();
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err.message || 'Resend failed' });
    } finally {
      setResendingUsn(null);
    }
  };

  return (
    <div className="bg-white dark:bg-[#111F32] p-5 rounded-xl border border-[#E2E6E8] dark:border-[#293B52] shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E6E8] dark:border-[#293B52] pb-3">
        <div>
          <h3 className="text-sm font-bold text-[#203653] dark:text-[#F1F5F9] flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#2C8279]" />
            <span>Hostel Office — Institutional Student Onboarding &amp; Import</span>
          </h3>
          <p className="text-[11px] text-[#627084] dark:text-[#91A4BA]">
            Restricted to authorized Hostel Office accounts. Every import batch, manual registration, and activation dispatch is audited.
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-[#F7F6F1] dark:bg-[#0A1626] p-1 rounded-lg border border-[#E2E6E8] dark:border-[#293B52]">
          <button
            type="button"
            onClick={() => setActiveMode('import')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${
              activeMode === 'import'
                ? 'bg-[#2C8279] text-white'
                : 'text-[#627084] dark:text-[#91A4BA] hover:text-[#203653]'
            }`}
          >
            Spreadsheet Import
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('manual')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${
              activeMode === 'manual'
                ? 'bg-[#2C8279] text-white'
                : 'text-[#627084] dark:text-[#91A4BA] hover:text-[#203653]'
            }`}
          >
            Manual Registration
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('delivery')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${
              activeMode === 'delivery'
                ? 'bg-[#2C8279] text-white'
                : 'text-[#627084] dark:text-[#91A4BA] hover:text-[#203653]'
            }`}
          >
            Activation &amp; Email Status
          </button>
        </div>
      </div>

      {statusBanner && (
        <div
          className={`p-3 rounded-lg text-xs flex items-start gap-2 border ${
            statusBanner.type === 'success'
              ? 'bg-[#E7F2ED] dark:bg-[#0E2F2B] border-[#A8D5C2] text-[#1E7B54] dark:text-[#63D6C6]'
              : 'bg-[#FDE8E8] dark:bg-[#2D1214] border-[#F8B4B4] text-[#C93B3B] dark:text-[#F87171]'
          }`}
        >
          {statusBanner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {activeMode === 'import' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#07203C] hover:bg-[#112947] text-white text-xs font-bold cursor-pointer">
              {previewLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              <span>Upload Approved .xlsx / .csv Workbook</span>
              <input
                type="file"
                accept=".xlsx,.csv"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
            <span className="text-[11px] text-[#627084] dark:text-[#91A4BA]">
              Dry-run preview validates USNs, generated <code>@sit.ac.in</code> emails, duplicates, exclusions, and Review Required flags before creating accounts.
            </span>
          </div>

          {preview && (
            <div className="space-y-3 border border-[#E2E6E8] dark:border-[#293B52] rounded-xl p-4 bg-[#F7F6F1]/60 dark:bg-[#0A1626]/60">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-center">
                <div className="p-2 rounded-lg bg-white dark:bg-[#111F32] border border-[#E2E6E8] dark:border-[#293B52]">
                  <div className="text-[10px] text-[#627084] uppercase font-bold">Total Rows</div>
                  <div className="text-base font-bold font-mono text-[#203653] dark:text-white">{preview.summary.totalWorkbookRows}</div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-[#111F32] border border-[#E2E6E8] dark:border-[#293B52]">
                  <div className="text-[10px] text-[#627084] uppercase font-bold">Regular 2025</div>
                  <div className="text-base font-bold font-mono text-[#203653] dark:text-white">{preview.summary.regular2025Count}</div>
                </div>
                <div className="p-2 rounded-lg bg-[#E7F2ED] dark:bg-[#0E2F2B] border border-[#A8D5C2]">
                  <div className="text-[10px] text-[#1E7B54] uppercase font-bold">Valid Candidates</div>
                  <div className="text-base font-bold font-mono text-[#1E7B54] dark:text-[#63D6C6]">{preview.summary.validCandidateCount}</div>
                </div>
                <div className="p-2 rounded-lg bg-[#FAF4E6] dark:bg-[#252219] border border-[#E8DFC9]">
                  <div className="text-[10px] text-[#9C7A2E] uppercase font-bold">Manual Review</div>
                  <div className="text-base font-bold font-mono text-[#9C7A2E]">{preview.summary.manualReviewCount}</div>
                </div>
                <div className="p-2 rounded-lg bg-[#FDE8E8] dark:bg-[#2D1214] border border-[#F8B4B4]">
                  <div className="text-[10px] text-[#C93B3B] uppercase font-bold">Excluded</div>
                  <div className="text-base font-bold font-mono text-[#C93B3B]">{preview.summary.excludedCount}</div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-[#111F32] border border-[#E2E6E8] dark:border-[#293B52]">
                  <div className="text-[10px] text-[#627084] uppercase font-bold">Dup / Existing</div>
                  <div className="text-base font-bold font-mono text-[#203653] dark:text-white">
                    {preview.summary.duplicateCount + preview.summary.alreadyExistsCount}
                  </div>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-[#FAF4E6] dark:bg-[#252219] border border-[#E8DFC9] text-xs text-[#7D5E1F] dark:text-[#FBBF24] flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  <strong>Priority Assignment Required:</strong>{' '}
                  {preview.summary.priorityAssignmentRequiredCount ?? preview.summary.validCandidateCount} valid candidates will be imported as{' '}
                  <strong>Priority Pending</strong> and excluded from priority allocation turns until Hostel Office verifies admission and assigns priority numbers.
                </span>
              </div>

              <div className="max-h-60 overflow-y-auto border border-[#E2E6E8] dark:border-[#293B52] rounded-lg bg-white dark:bg-[#111F32]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F0F4F6] dark:bg-[#0E1A29] text-[10px] font-bold uppercase text-[#627084]">
                    <tr>
                      <th className="py-2 px-3">Row</th>
                      <th className="py-2 px-3">USN</th>
                      <th className="py-2 px-3">Full Name</th>
                      <th className="py-2 px-3">SIT Email</th>
                      <th className="py-2 px-3">Dept</th>
                      <th className="py-2 px-3">Priority</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFE3E5] dark:divide-[#293B52]">
                    {preview.manifest.map((row: any) => (
                      <tr key={`${row.sourceRow}_${row.usn}`}>
                        <td className="py-1.5 px-3 font-mono">{row.sourceRow}</td>
                        <td className="py-1.5 px-3 font-mono font-bold">{row.usn}</td>
                        <td className="py-1.5 px-3">{row.fullName}</td>
                        <td className="py-1.5 px-3 font-mono text-[11px]">{row.generatedEmail}</td>
                        <td className="py-1.5 px-3">{row.departmentCode}</td>
                        <td className="py-1.5 px-3">
                          <span className="px-2 py-0.5 rounded bg-[#FAF4E6] text-[#9C7A2E] text-[10px] font-bold">
                            {row.assignedPriority != null ? `#${row.assignedPriority}` : 'Priority Pending'}
                          </span>
                        </td>
                        <td className="py-1.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              row.verificationStatus === 'VALID'
                                ? 'bg-[#E7F2ED] text-[#1E7B54]'
                                : row.verificationStatus === 'MANUAL_REVIEW_REQUIRED'
                                ? 'bg-[#FAF4E6] text-[#9C7A2E]'
                                : 'bg-[#FDE8E8] text-[#C93B3B]'
                            }`}
                          >
                            {row.verificationStatus}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs text-[#203653] dark:text-[#F1F5F9]">
                  <input
                    type="checkbox"
                    checked={sendEmailsOnApprove}
                    onChange={(e) => setSendEmailsOnApprove(e.target.checked)}
                    className="rounded border-[#E2E6E8]"
                  />
                  <span>Send account activation links automatically upon approval</span>
                </label>

                <button
                  type="button"
                  disabled={approving || preview.summary.validCandidateCount === 0}
                  onClick={handleApproveImport}
                  className="px-4 py-2 rounded-lg bg-[#2C8279] hover:bg-[#20635C] text-white text-xs font-bold flex items-center gap-2 disabled:opacity-50"
                >
                  {approving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Approve &amp; Create {preview.summary.validCandidateCount} Valid Accounts</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {activeMode === 'manual' && (
        <form onSubmit={handleManualCreate} className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-[#203653] dark:text-[#F1F5F9] mb-1">
              Canonical USN
            </label>
            <input
              type="text"
              required
              value={manualUsn}
              onChange={(e) => setManualUsn(e.target.value)}
              placeholder="e.g. 1SI25CS217"
              className="w-full text-xs font-mono bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-lg px-3 py-2 text-[#203653] dark:text-[#F1F5F9]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-[#203653] dark:text-[#F1F5F9] mb-1">
              Official Full Name
            </label>
            <input
              type="text"
              required
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder="Student full name"
              className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-lg px-3 py-2 text-[#203653] dark:text-[#F1F5F9]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-[#203653] dark:text-[#F1F5F9] mb-1">
              Acad. Year
            </label>
            <select
              value={manualYear}
              onChange={(e) => setManualYear(Number(e.target.value))}
              className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-lg px-2.5 py-2"
            >
              {[1, 2, 3, 4].map((y) => (
                <option key={y} value={y}>Year {y}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-[#203653] dark:text-[#F1F5F9] mb-1">
              Gender
            </label>
            <select
              value={manualGender}
              onChange={(e) => setManualGender(e.target.value as any)}
              className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-lg px-2.5 py-2"
            >
              <option value="MALE">MALE</option>
              <option value="FEMALE">FEMALE</option>
              <option value="OTHER">OTHER</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-[#203653] dark:text-[#F1F5F9] mb-1">
              Semester
            </label>
            <select
              value={manualSem}
              onChange={(e) => setManualSem(Number(e.target.value))}
              className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-lg px-2.5 py-2"
            >
              {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                <option key={s} value={s}>Sem {s}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-[#203653] dark:text-[#F1F5F9] mb-1">
              Quota
            </label>
            <select
              value={manualQuota}
              onChange={(e) => setManualQuota(e.target.value)}
              className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-lg px-2.5 py-2"
            >
              <option value="GENERAL">GENERAL</option>
              <option value="MERIT">MERIT</option>
              <option value="MANAGEMENT">MANAGEMENT</option>
              <option value="NRI">NRI</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-[#203653] dark:text-[#F1F5F9] mb-1">
              Priority Number <span className="font-normal text-[#627084]">(Optional)</span>
            </label>
            <input
              type="number"
              min={1}
              step={1}
              value={manualPriority}
              onChange={(e) => setManualPriority(e.target.value)}
              placeholder="Leave blank for Priority Pending"
              className="w-full text-xs font-mono bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-lg px-3 py-2 text-[#203653] dark:text-[#F1F5F9]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-[#203653] dark:text-[#F1F5F9] mb-1">
              Priority Assignment Note <span className="font-normal text-[#627084]">(Optional)</span>
            </label>
            <input
              type="text"
              value={manualPriorityReason}
              onChange={(e) => setManualPriorityReason(e.target.value)}
              placeholder="e.g. Verified admission & fee ledger priority"
              className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-lg px-3 py-2 text-[#203653] dark:text-[#F1F5F9]"
            />
          </div>
          <div className="sm:col-span-6 p-2.5 rounded-lg bg-[#F0F4F6] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] text-[11px] flex flex-wrap items-center justify-between gap-2 text-[#627084] dark:text-[#91A4BA]">
            <span>
              Institutional Email: <strong className="font-mono text-[#203653] dark:text-white">{manualEmailPreview}</strong>
            </span>
            <span>
              Derived Branch: <strong className="font-mono text-[#203653] dark:text-white">{manualDeptPreview}</strong>
            </span>
          </div>
          <div className="sm:col-span-4 flex items-center gap-2 text-xs text-[#627084] dark:text-[#91A4BA]">
            <input
              type="checkbox"
              checked={manualSendEmail}
              onChange={(e) => setManualSendEmail(e.target.checked)}
              id="manual-send-activation"
            />
            <label htmlFor="manual-send-activation">
              Email a single-use account activation link to <code>lowercase(usn)@sit.ac.in</code> using the configured email provider
            </label>
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={manualSubmitting}
              className="px-4 py-2 rounded-lg bg-[#2C8279] hover:bg-[#20635C] text-white text-xs font-bold flex items-center gap-1.5"
            >
              {manualSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
              <span>Register Student</span>
            </button>
          </div>
        </form>
      )}

      {activeMode === 'delivery' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#203653] dark:text-[#F1F5F9]">
              Activation &amp; Resend Email Delivery Tracker
            </span>
            <button
              type="button"
              onClick={loadImportHistory}
              className="text-xs font-semibold text-[#2C8279] flex items-center gap-1 hover:underline"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {!historyData ? (
            <div className="text-xs text-[#627084] py-4 text-center">Loading activation &amp; import records...</div>
          ) : (
            <div className="space-y-4">
              <div className="max-h-56 overflow-y-auto border border-[#E2E6E8] dark:border-[#293B52] rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F0F4F6] dark:bg-[#0E1A29] text-[10px] font-bold uppercase text-[#627084]">
                    <tr>
                      <th className="py-2 px-3">USN</th>
                      <th className="py-2 px-3">Name</th>
                      <th className="py-2 px-3">Email</th>
                      <th className="py-2 px-3">Account</th>
                      <th className="py-2 px-3">Onboarding</th>
                      <th className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFE3E5] dark:divide-[#293B52]">
                    {historyData.activationStatus.map((s: any) => (
                      <tr key={s.usn}>
                        <td className="py-2 px-3 font-mono font-bold">{s.usn}</td>
                        <td className="py-2 px-3">{s.full_name}</td>
                        <td className="py-2 px-3 font-mono text-[11px]">{s.email}</td>
                        <td className="py-2 px-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              s.is_active && s.activated_at
                                ? 'bg-[#E7F2ED] text-[#1E7B54]'
                                : 'bg-[#FAF4E6] text-[#9C7A2E]'
                            }`}
                          >
                            {s.account_status}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-mono text-[10px]">{s.onboarding_status}</td>
                        <td className="py-2 px-3 text-right">
                          {!(s.is_active && s.activated_at) && (
                            <button
                              type="button"
                              disabled={resendingUsn === s.usn}
                              onClick={() => handleResendActivation(s.usn)}
                              className="px-2.5 py-1 rounded bg-[#07203C] hover:bg-[#203653] text-white text-[10px] font-bold inline-flex items-center gap-1"
                            >
                              {resendingUsn === s.usn ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Mail className="w-3 h-3" />
                              )}
                              <span>Send / Retry Email</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {historyData.emailLogs.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-bold text-[#627084] uppercase">Recent Email Delivery Logs</div>
                  <div className="max-h-40 overflow-y-auto border border-[#E2E6E8] dark:border-[#293B52] rounded-lg">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-[#F0F4F6] dark:bg-[#0E1A29] text-[10px] font-bold uppercase text-[#627084]">
                        <tr>
                          <th className="py-1.5 px-2.5">Recipient</th>
                          <th className="py-1.5 px-2.5">Purpose</th>
                          <th className="py-1.5 px-2.5">Provider</th>
                          <th className="py-1.5 px-2.5">Status</th>
                          <th className="py-1.5 px-2.5">Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DFE3E5] dark:divide-[#293B52]">
                        {historyData.emailLogs.map((l: any) => (
                          <tr key={l.id}>
                            <td className="py-1.5 px-2.5 font-mono">{l.recipient_email}</td>
                            <td className="py-1.5 px-2.5">{l.purpose}</td>
                            <td className="py-1.5 px-2.5">{l.provider}</td>
                            <td className="py-1.5 px-2.5">
                              <span
                                className={`px-1.5 py-0.5 rounded font-bold ${
                                  l.status === 'SENT'
                                    ? 'bg-[#E7F2ED] text-[#1E7B54]'
                                    : 'bg-[#FDE8E8] text-[#C93B3B]'
                                }`}
                              >
                                {l.status}
                              </span>
                            </td>
                            <td className="py-1.5 px-2.5 text-[#627084] truncate max-w-[200px]">
                              {l.error_message || l.provider_message_id || 'OK'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {historyData.batches.length === 0 && historyData.activationStatus.length === 0 && (
                <div className="text-xs text-[#627084] flex items-center gap-2 p-2">
                  <ShieldAlert className="w-4 h-4 text-[#9C7A2E]" />
                  <span>No institutional import batches recorded yet.</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
