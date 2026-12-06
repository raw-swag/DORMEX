import React, { useState } from 'react';
import { apiFetch } from '../context/AuthContext.js';
import {
  KeyRound,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  X,
} from 'lucide-react';

interface AccountSettingsModalProps {
  collegeId: string;
  fullName: string;
  onClose: () => void;
}

export const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({
  collegeId,
  fullName,
  onClose,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!currentPassword) {
      setError('Current password is required');
      return;
    }
    if (
      newPassword.length < 8 ||
      !/[A-Z]/.test(newPassword) ||
      !/[a-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword)
    ) {
      setError('New password must be at least 8 characters and include uppercase, lowercase, and a number');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to change password');
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMsg(
        data.message ||
          'Password changed successfully. Prior sessions were invalidated and confirmation email dispatched.'
      );
    } catch (err: any) {
      setError(err.message || 'Password change failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#080F1C]/80 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-settings-title"
    >
      <div className="bg-white dark:bg-[#111F32] rounded-2xl max-w-md w-full p-6 space-y-5 border border-[#E2E6E8] dark:border-[#293B52] shadow-2xl">
        <div className="flex items-start justify-between border-b border-[#E2E6E8] dark:border-[#293B52] pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#E7F2ED] dark:bg-[#0E2F2B] text-[#016A62] dark:text-[#63D6C6] flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 id="account-settings-title" className="text-base font-bold text-[#203653] dark:text-[#F1F5F9]">
                Account Settings &amp; Security
              </h3>
              <p className="text-xs text-[#627084] dark:text-[#91A4BA] font-mono">
                {fullName} · {collegeId}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-lg text-[#627084] dark:text-[#91A4BA] hover:bg-slate-100 dark:hover:bg-[#17283D]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 bg-[#FDE8E8] dark:bg-[#2D1214] border border-[#F8B4B4] rounded-xl flex items-start gap-2 text-xs text-[#C93B3B] dark:text-[#F87171]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="p-3 bg-[#E7F2ED] dark:bg-[#0E2F2B] border border-[#A8D5C2] rounded-xl flex items-start gap-2 text-xs text-[#1E7B54] dark:text-[#63D6C6]"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#203653] dark:text-[#F1F5F9] uppercase tracking-wider">
              Change Password
            </span>
            <button
              type="button"
              onClick={() => setShowPasswords(!showPasswords)}
              className="text-[11px] font-semibold text-[#2C8279] hover:underline flex items-center gap-1"
            >
              {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPasswords ? 'Hide' : 'Show'}</span>
            </button>
          </div>

          <div>
            <label htmlFor="settings-current-pw" className="block text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] mb-1">
              Current Password
            </label>
            <input
              id="settings-current-pw"
              type={showPasswords ? 'text' : 'password'}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              autoComplete="current-password"
              className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3.5 py-2.5 text-[#203653] dark:text-[#F1F5F9] outline-none"
            />
          </div>

          <div>
            <label htmlFor="settings-new-pw" className="block text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] mb-1">
              New Password
            </label>
            <input
              id="settings-new-pw"
              type={showPasswords ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              autoComplete="new-password"
              className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3.5 py-2.5 text-[#203653] dark:text-[#F1F5F9] outline-none"
            />
          </div>

          <div>
            <label htmlFor="settings-confirm-pw" className="block text-xs font-semibold text-[#203653] dark:text-[#F1F5F9] mb-1">
              Confirm New Password
            </label>
            <input
              id="settings-confirm-pw"
              type={showPasswords ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              autoComplete="new-password"
              className="w-full text-xs bg-[#F7F6F1] dark:bg-[#0A1626] border border-[#E2E6E8] dark:border-[#293B52] rounded-xl px-3.5 py-2.5 text-[#203653] dark:text-[#F1F5F9] outline-none"
            />
          </div>

          <div className="p-2.5 rounded-lg bg-[#F0F4F6] dark:bg-[#0E1A29] text-[11px] text-[#627084] dark:text-[#91A4BA] flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[#2C8279] shrink-0 mt-0.5" />
            <span>Changing your password revokes all older sessions across other browsers and sends confirmation to your email.</span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#F7F6F1] dark:bg-[#17283D] text-[#263345] dark:text-[#E2E6E8] border border-[#E2E6E8] dark:border-[#293B52]"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-[#2C8279] hover:bg-[#20635C] text-white flex items-center gap-1.5 disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Update Password</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
