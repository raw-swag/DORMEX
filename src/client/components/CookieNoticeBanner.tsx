import React, { useState, useEffect } from 'react';
import { ShieldCheck, ChevronDown, ChevronUp } from 'lucide-react';

export const CookieNoticeBanner: React.FC = () => {
  const [dismissed, setDismissed] = useState<boolean>(true);
  const [showDetails, setShowDetails] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('dormex_cookie_acknowledged');
      if (!stored) {
        setDismissed(false);
      }
    }
  }, []);

  const handleAcknowledge = () => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('dormex_cookie_acknowledged', 'true');
    }
    setDismissed(true);
  };

  if (dismissed) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label="Security and Essential Cookies Notice"
      className="fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#0D1929]/95 backdrop-blur-md border-t border-[#E2E6E8] dark:border-[#293B52] p-3 sm:p-4 shadow-xl animate-fadeIn text-xs text-[#203653] dark:text-[#F1F5F9]"
    >
      <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 max-w-3xl">
          <ShieldCheck className="w-5 h-5 text-[#016A62] dark:text-[#63D6C6] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold text-xs leading-snug">
              Essential Security &amp; Login Cookies
            </p>
            <p className="text-[11px] text-[#627084] dark:text-[#91A4BA] leading-relaxed">
              DORMEX only uses essential security cookies required to keep your session securely signed in and protect your hostel room allocation. We do not use advertising, marketing, or tracking cookies.
            </p>
            {showDetails && (
              <div className="mt-2 p-2.5 bg-[#F0F4F6] dark:bg-[#111F32] rounded-lg border border-[#E2E6E8] dark:border-[#293B52] text-[11px] space-y-1 animate-fadeIn">
                <div className="flex items-center gap-1.5 font-medium text-[#203653] dark:text-[#F1F5F9]">
                  <span>Technical Details:</span>
                </div>
                <div><strong>Purpose:</strong> Authenticated session token and state verification.</div>
                <div><strong>Cookie Name:</strong> <code className="font-mono text-[10px] bg-black/5 dark:bg-white/10 px-1 py-0.5 rounded">token</code></div>
                <div><strong>Security Safeguards:</strong> Cryptographically signed JWT session, HttpOnly (inaccessible to browser scripts), SameSite=Lax, Secure transmission over HTTPS.</div>
                <div><strong>Third-Party Trackers:</strong> None. Zero tracking or analytical cookies deployed.</div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 self-end sm:self-center shrink-0">
          <button
            type="button"
            onClick={() => setShowDetails(!showDetails)}
            className="px-2.5 py-1.5 text-[11px] text-[#016A62] dark:text-[#63D6C6] hover:underline font-semibold flex items-center gap-1"
          >
            <span>{showDetails ? 'Hide Details' : 'Technical Details'}</span>
            {showDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={handleAcknowledge}
            className="px-4 py-2 bg-[#016A62] hover:bg-[#0d6f66] active:scale-[0.98] text-white text-xs font-bold rounded-xl shadow-xs transition-all focus:outline-none focus:ring-2 focus:ring-[#016A62]"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
