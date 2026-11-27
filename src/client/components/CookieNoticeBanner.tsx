import React, { useState, useEffect } from 'react';
import { ShieldCheck, Info, X } from 'lucide-react';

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
      aria-label="Essential Cookies Notice"
      className="fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#0D1929]/95 backdrop-blur-md border-t border-[#E2E6E8] dark:border-[#293B52] p-3 sm:p-4 shadow-lg animate-fadeIn text-xs text-[#203653] dark:text-[#F1F5F9]"
    >
      <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 max-w-3xl">
          <ShieldCheck className="w-4 h-4 text-[#016A62] dark:text-[#63D6C6] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold text-xs leading-snug">
              Essential Authentication &amp; Institutional Security Cookies Only
            </p>
            <p className="text-[11px] text-[#627084] dark:text-[#91A4BA] leading-relaxed">
              DORMEX strictly uses essential, HttpOnly, SameSite=Lax session cookies required for institutional identity authentication, CSRF defense, and quota turn allocation. No third-party, analytics, or behavioral advertising cookies are deployed.
            </p>
            {showDetails && (
              <div className="mt-2 p-2.5 bg-[#F0F4F6] dark:bg-[#111F32] rounded-lg border border-[#E2E6E8] dark:border-[#293B52] text-[11px] space-y-1">
                <div><strong>Cookie Name:</strong> <code className="font-mono">token</code> (Session Auth &amp; Versioning)</div>
                <div><strong>Attributes:</strong> HttpOnly, Secure in Production, SameSite=Lax, Path=/</div>
                <div><strong>Tracking / Third-party cookies:</strong> None. Essential operations only.</div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
          <button
            type="button"
            onClick={() => setShowDetails(!showDetails)}
            className="px-2.5 py-1 text-[11px] text-[#016A62] dark:text-[#63D6C6] hover:underline font-medium"
          >
            {showDetails ? 'Hide Details' : 'Cookie Details'}
          </button>
          <button
            type="button"
            onClick={handleAcknowledge}
            className="px-3.5 py-1.5 bg-[#016A62] hover:bg-[#0d6f66] text-white text-xs font-bold rounded-lg shadow-xs transition-colors"
          >
            Acknowledge
          </button>
        </div>
      </div>
    </div>
  );
};
