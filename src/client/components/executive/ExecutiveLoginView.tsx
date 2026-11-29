import React, { useState } from 'react';
import { Shield, Lock, User, Loader2, AlertCircle, Database, Building2 } from 'lucide-react';
import { apiFetch } from '../../api/client.js';

interface ExecutiveLoginViewProps {
  onLoginSuccess: (executive: { username: string; role: string }, token: string) => void;
}

export const ExecutiveLoginView: React.FC<ExecutiveLoginViewProps> = ({ onLoginSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch('/api/executive/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.token) {
        setError(data.error || 'Authentication failed');
        return;
      }
      try {
        localStorage.setItem('dormex_exec_token', data.token);
      } catch {}
      onLoginSuccess(data.executive, data.token);
    } catch (err: any) {
      setError(err.message || 'Network error while contacting Executive Auth');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#07111E] text-slate-100 flex flex-col justify-between p-6">
      <div className="max-w-5xl w-full mx-auto flex items-center justify-between py-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#2C8279] flex items-center justify-center shadow-lg shadow-[#2C8279]/20">
            <Shield className="w-5 h-5 text-white" />
          </div>
          <div>
            <span className="font-bold tracking-tight text-sm text-white block">DORMEX EXECUTIVE</span>
            <span className="text-[11px] font-mono text-slate-400">PLATFORM &amp; DATABASE CONTROL PLANE</span>
          </div>
        </div>
        <a
          href="/"
          className="text-xs font-semibold text-slate-300 hover:text-white px-3 py-1.5 rounded-lg border border-slate-700 hover:border-slate-500 transition"
        >
          Institutional Portal &rarr;
        </a>
      </div>

      <div className="max-w-md w-full mx-auto my-auto py-8">
        <div className="bg-[#0D1B2E] border border-slate-800 rounded-2xl p-7 shadow-2xl space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#2C8279]/15 border border-[#2C8279]/30 text-[#63D6C6] text-[11px] font-mono font-semibold">
              <Database className="w-3.5 h-3.5" />
              SINGLE-ACCOUNT PLATFORM ACCESS
            </div>
            <h1 className="text-xl font-bold text-white tracking-tight">Platform Executive Sign In</h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              Restricted to the platform developer / owner account for registering institutions, issuing Operator IDs, inspecting PostgreSQL migrations, and managing database snapshots.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-950/60 border border-rose-800/70 text-rose-200 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="exec-username" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Executive Username
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="exec-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="executive"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#07111E] border border-slate-700 focus:border-[#2C8279] focus:outline-none text-sm text-white placeholder-slate-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="exec-password" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Executive Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="exec-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#07111E] border border-slate-700 focus:border-[#2C8279] focus:outline-none text-sm text-white placeholder-slate-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl bg-[#2C8279] hover:bg-[#246d65] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shield className="w-4 h-4" />}
              {loading ? 'Verifying Executive Session...' : 'Unlock Executive Console'}
            </button>
          </form>

          <div className="pt-4 border-t border-slate-800 flex items-center gap-2 text-[11px] text-slate-400">
            <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>College wardens, students, and hostel office operators cannot sign in here.</span>
          </div>
        </div>
      </div>

      <div className="max-w-5xl w-full mx-auto text-center text-[11px] text-slate-500">
        DORMEX Platform Control Plane &middot; Isolated Executive Authentication
      </div>
    </div>
  );
};
