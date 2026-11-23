import React, { useEffect, useState, useRef } from 'react';
import QRCode from 'qrcode';
import { X, Copy, Check, Download, Smartphone, Share, ExternalLink, ShieldCheck, AlertCircle } from 'lucide-react';
import { DormexLogo } from './DormexLogo.js';
import { resolvePublicPwaUrl } from '../utils/pwaUrl.js';

interface PWAInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
  isInstallable?: boolean;
  onNativeInstall?: () => Promise<boolean>;
}

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({
  isOpen,
  onClose,
  isInstallable = false,
  onNativeInstall,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [installing, setInstalling] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedElementRef = useRef<HTMLElement | null>(null);

  const resolved = resolvePublicPwaUrl();

  // Background scroll locking, Focus Restoration & Focus Trap & Escape key handling
  useEffect(() => {
    if (!isOpen) return;

    // Save active element before modal opened for focus restoration
    if (document.activeElement instanceof HTMLElement) {
      previouslyFocusedElementRef.current = document.activeElement;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Focus close button on open
    setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      // Accessible Focus Trap: Tab & Shift+Tab within modal bounds
      if (e.key === 'Tab' && modalRef.current) {
        const focusableElements = modalRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          // Backward tab
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          // Forward tab
          if (document.activeElement === lastElement) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      // Restore focus to previously active element
      if (previouslyFocusedElementRef.current && typeof previouslyFocusedElementRef.current.focus === 'function') {
        previouslyFocusedElementRef.current.focus();
      }
    };
  }, [isOpen, onClose]);

  // Generate QR code whenever the modal opens with a valid public URL
  useEffect(() => {
    if (!isOpen) return;

    if (!resolved.isValid || !resolved.url) {
      setQrDataUrl(null);
      setQrError(resolved.reason || 'No valid public HTTPS URL found.');
      return;
    }

    setQrError(null);
    QRCode.toDataURL(resolved.url, {
      width: 280,
      margin: 2,
      color: {
        dark: '#07203C', // Institutional primary dark
        light: '#FFFFFF', // High-contrast clean white background
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        setQrDataUrl(url);
      })
      .catch((err) => {
        console.error('Failed to generate QR code:', err);
        setQrError('Failed to generate QR code image.');
      });
  }, [isOpen, resolved.isValid, resolved.url, resolved.reason]);

  const handleCopyLink = async () => {
    if (!resolved.url) return;
    try {
      await navigator.clipboard.writeText(resolved.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.warn('Clipboard write failed:', err);
    }
  };

  const handleNativeInstallClick = async () => {
    if (!onNativeInstall) return;
    setInstalling(true);
    try {
      const outcome = await onNativeInstall();
      if (outcome) {
        onClose();
      }
    } finally {
      setInstalling(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-modal-title"
      aria-describedby="pwa-modal-description"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#07203C]/75 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        className="w-full max-w-lg bg-white dark:bg-[#0B1528] border border-[#E2E6E8] dark:border-[#203653] rounded-2xl shadow-2xl overflow-hidden flex flex-col text-[#203653] dark:text-[#E2E8F0] transform transition-transform animate-in zoom-in-95 duration-150 max-h-[90vh]"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4.5 border-b border-[#E2E6E8] dark:border-[#203653] bg-[#F7F6F1] dark:bg-[#07172C]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#07203C] p-2 flex items-center justify-center shadow-xs border border-[#203653]/40 shrink-0">
              <DormexLogo theme="symbol" size="custom" className="w-6 h-6 object-contain" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="pwa-modal-title" className="font-bold text-lg text-[#07203C] dark:text-white tracking-tight">
                  Take DORMEX with you
                </h2>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase bg-[#E7F2ED] dark:bg-[#1E7B54]/30 text-[#1E7B54] dark:text-[#63D6C6] border border-[#A8D5C2] dark:border-[#1E7B54]">
                  PWA
                </span>
              </div>
              <p id="pwa-modal-description" className="text-xs text-[#627084] dark:text-slate-400 font-medium">
                Scan this QR code with your phone to open DORMEX.
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            onClick={onClose}
            aria-label="Close modal"
            className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-[#627084] dark:text-slate-400 hover:text-[#07203C] dark:hover:text-white transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#2C8279]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* QR Code Presentation Box */}
          <div className="flex flex-col items-center justify-center">
            {resolved.isValid && qrDataUrl ? (
              <div className="flex flex-col items-center">
                <div className="p-3 bg-white border border-[#D5DCDF] rounded-2xl shadow-md">
                  <img
                    src={qrDataUrl}
                    alt="Scan this QR code to open DORMEX on mobile"
                    className="w-[240px] h-[240px] sm:w-[260px] sm:h-[260px] object-contain block"
                  />
                </div>
                <div className="mt-3 flex items-center gap-1.5 text-[11px] text-[#627084] dark:text-slate-400 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#2C8279]" />
                  <span>Secure public PWA destination</span>
                </div>
              </div>
            ) : (
              <div className="w-full max-w-sm p-5 rounded-2xl bg-[#FAF4E6] dark:bg-[#2A2312] border border-[#D4B779] dark:border-[#856404] text-center flex flex-col items-center gap-2.5">
                <div className="w-10 h-10 rounded-full bg-[#E8D4A2] dark:bg-[#5C450C] flex items-center justify-center text-[#9C7A2E] dark:text-[#E8D4A2]">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-sm text-[#07203C] dark:text-[#F1E5C8]">
                  Public URL Required for QR Code
                </h3>
                <p className="text-xs text-[#627084] dark:text-[#D1C5A5] leading-relaxed">
                  {qrError || resolved.reason}
                </p>
              </div>
            )}
          </div>

          {/* URL & Copy Link Action */}
          {resolved.isValid && resolved.url && (
            <div className="flex items-center gap-2 p-2 bg-[#F7F6F1] dark:bg-[#07172C] border border-[#E2E6E8] dark:border-[#203653] rounded-xl">
              <span className="text-xs font-mono text-[#07203C] dark:text-slate-200 truncate flex-1 pl-2" title={resolved.url}>
                {resolved.url}
              </span>
              <button
                type="button"
                onClick={handleCopyLink}
                aria-label="Copy public application URL"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-[#112947] hover:bg-[#F0F4F6] dark:hover:bg-[#1B3A63] border border-[#D5DCDF] dark:border-[#203653] text-xs font-semibold text-[#07203C] dark:text-white transition-all shadow-2xs focus:outline-hidden focus:ring-2 focus:ring-[#2C8279] shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#1E7B54]" />
                    <span className="text-[#1E7B54]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#2C8279]" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Simple Step-by-Step Instructions */}
          <div className="bg-[#F0F4F6] dark:bg-[#0E1F36] border border-[#D5DCDF] dark:border-[#203653] rounded-xl p-4">
            <h4 className="font-bold text-xs text-[#07203C] dark:text-white uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-[#2C8279]" />
              <span>How to Install on Mobile</span>
            </h4>
            <ol className="text-xs space-y-1.5 text-[#203653] dark:text-slate-300 font-medium">
              <li className="flex items-start gap-2">
                <span className="font-bold text-[#2C8279] dark:text-[#63D6C6]">1.</span>
                <span>Open your phone camera or QR scanner.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold text-[#2C8279] dark:text-[#63D6C6]">2.</span>
                <span>Scan the QR code shown above.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold text-[#2C8279] dark:text-[#63D6C6]">3.</span>
                <span>Open the DORMEX link in your mobile browser.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold text-[#2C8279] dark:text-[#63D6C6]">4.</span>
                <span>
                  <strong>Install DORMEX from your browser:</strong>
                  <br />
                  <span className="text-[11px] text-[#627084] dark:text-slate-400 block mt-0.5">
                    • <strong>Android (Chrome):</strong> Tap <em>Install App</em> from the popup or browser menu.
                    <br />
                    • <strong>iPhone (Safari):</strong> Tap <em>Share</em> <Share className="w-3 h-3 inline text-[#2C8279]" /> → <em>Add to Home Screen</em>.
                  </span>
                </span>
              </li>
            </ol>
          </div>
        </div>

        {/* Modal Footer Controls */}
        <div className="px-6 py-4 border-t border-[#E2E6E8] dark:border-[#203653] bg-[#F7F6F1] dark:bg-[#07172C] flex flex-col sm:flex-row items-center justify-between gap-3">
          {/* Native Install Action if supported on current machine */}
          {isInstallable && onNativeInstall ? (
            <button
              type="button"
              onClick={handleNativeInstallClick}
              disabled={installing}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2C8279] hover:bg-[#20635C] active:scale-[0.99] text-white font-bold text-xs shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-[#2C8279]"
            >
              <Download className="w-4 h-4" />
              <span>{installing ? 'Opening Prompt...' : 'Install on this device'}</span>
            </button>
          ) : (
            <div className="text-[11px] text-[#627084] dark:text-slate-400 italic">
              Desktop PWA Ready
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2 rounded-xl bg-white dark:bg-[#112947] hover:bg-[#E2E6E8] dark:hover:bg-[#1B3A63] border border-[#D5DCDF] dark:border-[#203653] text-[#203653] dark:text-white font-semibold text-xs transition-all focus:outline-hidden"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
