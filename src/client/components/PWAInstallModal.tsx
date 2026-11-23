import React, { useEffect, useState, useRef } from 'react';
import QRCode from 'qrcode';
import {
  X,
  Copy,
  Check,
  Download,
  Smartphone,
  Share2,
  Mail,
  Send,
  MessageCircle,
  ShieldCheck,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import { DormexLogo } from './DormexLogo.js';
import { resolvePublicPwaUrl } from '../utils/pwaUrl.js';
import {
  getShareMessage,
  getWhatsAppShareUrl,
  getTelegramShareUrl,
  getEmailShareUrl,
  executeNativeShare,
  DORMEX_SHARE_TITLE,
  DORMEX_SHARE_DESCRIPTION,
} from '../utils/socialShare.js';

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
  const [hasNativeShare, setHasNativeShare] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedElementRef = useRef<HTMLElement | null>(null);

  const resolved = resolvePublicPwaUrl();

  // Check Web Share API support
  useEffect(() => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      setHasNativeShare(true);
    }
  }, []);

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
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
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
      width: 220,
      margin: 1,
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
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(resolved.url);
      } else {
        // Graceful fallback for environments lacking navigator.clipboard
        const textarea = document.createElement('textarea');
        textarea.value = resolved.url;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.warn('Clipboard write failed:', err);
    }
  };

  const handleNativeShareClick = async () => {
    if (!resolved.url) return;
    await executeNativeShare({
      title: DORMEX_SHARE_TITLE,
      text: DORMEX_SHARE_DESCRIPTION,
      url: resolved.url,
    });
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

  const publicUrl = resolved.url || '';
  const whatsAppUrl = resolved.isValid && publicUrl ? getWhatsAppShareUrl(publicUrl) : '#';
  const telegramUrl = resolved.isValid && publicUrl ? getTelegramShareUrl(publicUrl) : '#';
  const emailUrl = resolved.isValid && publicUrl ? getEmailShareUrl(publicUrl) : '#';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-modal-title"
      aria-describedby="pwa-modal-description"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#07203C]/75 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        className="w-full max-w-2xl bg-white dark:bg-[#0B1528] border border-[#E2E6E8] dark:border-[#203653] rounded-2xl shadow-2xl overflow-hidden flex flex-col text-[#203653] dark:text-[#E2E8F0] transform transition-transform animate-in zoom-in-95 duration-150 max-h-[92vh]"
      >
        {/* Compact Branded Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E2E6E8] dark:border-[#203653] bg-[#F7F6F1] dark:bg-[#07172C]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#07203C] p-1.5 flex items-center justify-center shadow-xs border border-[#203653]/40 shrink-0">
              <DormexLogo theme="symbol" size="custom" className="w-5 h-5 object-contain" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="pwa-modal-title" className="font-bold text-base text-[#07203C] dark:text-white tracking-tight">
                  Take DORMEX with you
                </h2>
                <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase bg-[#E7F2ED] dark:bg-[#1E7B54]/30 text-[#1E7B54] dark:text-[#63D6C6] border border-[#A8D5C2] dark:border-[#1E7B54]">
                  PWA
                </span>
              </div>
              <p id="pwa-modal-description" className="text-xs text-[#627084] dark:text-slate-400 font-medium">
                Install the app or share it with your friends.
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-[#627084] dark:text-slate-400 hover:text-[#07203C] dark:hover:text-white transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#2C8279]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body: 2-Column Responsive Layout (QR Code on Left, Sharing & Actions on Right) */}
        <div className="p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* Left Column: QR Code & Mobile Instructions */}
            <div className="md:col-span-5 flex flex-col items-center">
              <div className="w-full bg-[#F7F6F1] dark:bg-[#07172C] border border-[#E2E6E8] dark:border-[#203653] rounded-2xl p-4 flex flex-col items-center">
                {resolved.isValid && qrDataUrl ? (
                  <div className="flex flex-col items-center">
                    <div className="p-2.5 bg-white border border-[#D5DCDF] rounded-xl shadow-xs">
                      <img
                        src={qrDataUrl}
                        alt="Scan QR code to open DORMEX on mobile"
                        className="w-[190px] h-[190px] sm:w-[210px] sm:h-[210px] object-contain block"
                      />
                    </div>
                    <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[#627084] dark:text-slate-400 font-medium">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#2C8279] dark:text-[#63D6C6]" />
                      <span>Scan with phone camera</span>
                    </div>
                  </div>
                ) : (
                  <div className="w-full py-6 px-3 rounded-xl bg-[#FAF4E6] dark:bg-[#2A2312] border border-[#D4B779] dark:border-[#856404] text-center flex flex-col items-center gap-2">
                    <AlertCircle className="w-5 h-5 text-[#9C7A2E] dark:text-[#E8D4A2]" />
                    <h4 className="font-bold text-xs text-[#07203C] dark:text-[#F1E5C8]">
                      Public HTTPS Required
                    </h4>
                    <p className="text-[11px] text-[#627084] dark:text-[#D1C5A5] leading-relaxed">
                      {qrError || resolved.reason}
                    </p>
                  </div>
                )}

                {/* Concise Installation Steps */}
                <div className="w-full mt-3 pt-3 border-t border-[#E2E6E8] dark:border-[#203653] text-[11px] text-[#627084] dark:text-slate-400">
                  <div className="font-bold text-[#07203C] dark:text-slate-200 mb-1 flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-[#2C8279]" />
                    <span>How to Install on Phone</span>
                  </div>
                  <p className="leading-tight">
                    • <strong>Android:</strong> Open link → tap <em>Install App</em>.<br />
                    • <strong>iOS Safari:</strong> Tap <em>Share</em> → <em>Add to Home Screen</em>.
                  </p>
                </div>
              </div>
            </div>

            {/* Right Column: Dedicated "Share DORMEX" Section & Copy Link */}
            <div className="md:col-span-7 flex flex-col gap-3.5">
              {/* Copyable Public URL Bar */}
              {resolved.isValid && resolved.url && (
                <div>
                  <label className="block text-[11px] font-bold text-[#627084] dark:text-slate-400 uppercase tracking-wider mb-1">
                    Application URL
                  </label>
                  <div className="flex items-center gap-1.5 p-1.5 bg-[#F7F6F1] dark:bg-[#07172C] border border-[#E2E6E8] dark:border-[#203653] rounded-xl">
                    <span
                      className="text-xs font-mono text-[#07203C] dark:text-slate-200 truncate flex-1 pl-2 select-all"
                      title={resolved.url}
                    >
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
                          <span className="text-[#1E7B54]">Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#2C8279]" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Dedicated Share DORMEX Section */}
              <div className="bg-[#F0F4F6] dark:bg-[#0E1F36] border border-[#D5DCDF] dark:border-[#203653] rounded-2xl p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-xs uppercase tracking-wider text-[#07203C] dark:text-white flex items-center gap-1.5">
                    <Share2 className="w-3.5 h-3.5 text-[#2C8279] dark:text-[#63D6C6]" />
                    <span>Share DORMEX</span>
                  </h3>
                  <span className="text-[10px] text-[#627084] dark:text-slate-400">Institutional Access</span>
                </div>

                <p className="text-xs text-[#203653] dark:text-slate-300 leading-snug">
                  Invite your peers to SIT hostel management. Send the direct portal link via your preferred app.
                </p>

                {/* Primary Action Button: "Share DORMEX" */}
                {hasNativeShare && resolved.isValid && (
                  <button
                    type="button"
                    onClick={handleNativeShareClick}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2C8279] hover:bg-[#20635C] active:scale-[0.99] text-white font-bold text-xs shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-[#2C8279]"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>Share DORMEX</span>
                  </button>
                )}

                {/* Direct Social Sharing Buttons (WhatsApp, Telegram, Email) */}
                <div className="grid grid-cols-3 gap-2">
                  <a
                    href={whatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Share on WhatsApp"
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-all ${
                      resolved.isValid
                        ? 'bg-[#25D366]/10 text-[#128C7E] dark:text-[#25D366] border-[#25D366]/30 hover:bg-[#25D366]/20'
                        : 'opacity-50 pointer-events-none bg-slate-100 border-slate-200'
                    }`}
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>WhatsApp</span>
                  </a>

                  <a
                    href={telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Share on Telegram"
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-all ${
                      resolved.isValid
                        ? 'bg-[#0088CC]/10 text-[#0088CC] dark:text-[#29B6F6] border-[#0088CC]/30 hover:bg-[#0088CC]/20'
                        : 'opacity-50 pointer-events-none bg-slate-100 border-slate-200'
                    }`}
                  >
                    <Send className="w-4 h-4 shrink-0" />
                    <span>Telegram</span>
                  </a>

                  <a
                    href={emailUrl}
                    aria-label="Share via Email"
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-all ${
                      resolved.isValid
                        ? 'bg-slate-200/50 dark:bg-slate-800 text-[#07203C] dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-200'
                        : 'opacity-50 pointer-events-none bg-slate-100 border-slate-200'
                    }`}
                  >
                    <Mail className="w-4 h-4 shrink-0" />
                    <span>Email</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer Controls */}
        <div className="px-5 py-3 border-t border-[#E2E6E8] dark:border-[#203653] bg-[#F7F6F1] dark:bg-[#07172C] flex items-center justify-between gap-3">
          {/* Native Install Action if supported on current machine */}
          {isInstallable && onNativeInstall ? (
            <button
              type="button"
              onClick={handleNativeInstallClick}
              disabled={installing}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#2C8279] hover:bg-[#20635C] active:scale-[0.99] text-white font-bold text-xs shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-[#2C8279]"
            >
              <Download className="w-3.5 h-3.5" />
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
            className="px-4 py-2 rounded-xl bg-white dark:bg-[#112947] hover:bg-[#E2E6E8] dark:hover:bg-[#1B3A63] border border-[#D5DCDF] dark:border-[#203653] text-[#203653] dark:text-white font-semibold text-xs transition-all focus:outline-hidden"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
