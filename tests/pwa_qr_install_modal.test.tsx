/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { PWAInstallModal } from '../src/client/components/PWAInstallModal.js';
import { resolvePublicPwaUrl, isPrivateOrInternalHost } from '../src/client/utils/pwaUrl.js';
import {
  getWhatsAppShareUrl,
  getTelegramShareUrl,
  getEmailShareUrl,
  executeNativeShare,
  DORMEX_SHARE_DESCRIPTION,
} from '../src/client/utils/socialShare.js';

describe('PWA Install QR Modal & Social App Sharing Suite', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.head.innerHTML = '';
  });

  describe('1. Social App Sharing URL Formatting & Security', () => {
    const testPublicUrl = 'https://dormex.sit.ac.in/';

    it('generates correct WhatsApp sharing URL with pre-filled message and public link', () => {
      const url = getWhatsAppShareUrl(testPublicUrl);
      expect(url.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
      expect(url).toContain(encodeURIComponent('Discover DORMEX'));
      expect(url).toContain(encodeURIComponent(testPublicUrl));
      // Invariant: Never contains private routes or tokens
      expect(url).not.toContain('token');
      expect(url).not.toContain('password');
      expect(url).not.toContain('student');
    });

    it('generates correct Telegram sharing URL with encoded parameters', () => {
      const url = getTelegramShareUrl(testPublicUrl);
      expect(url.startsWith('https://t.me/share/url?')).toBe(true);
      expect(url).toContain(`url=${encodeURIComponent(testPublicUrl)}`);
      expect(url).toContain(encodeURIComponent(DORMEX_SHARE_DESCRIPTION));
    });

    it('generates correct mailto link with encoded subject and body', () => {
      const url = getEmailShareUrl(testPublicUrl);
      expect(url.startsWith('mailto:?subject=')).toBe(true);
      expect(url).toContain(encodeURIComponent('Join DORMEX'));
      expect(url).toContain(encodeURIComponent(testPublicUrl));
    });

    it('executes native Web Share API when supported', async () => {
      const shareMock = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'share', {
        value: shareMock,
        writable: true,
        configurable: true,
      });

      const res = await executeNativeShare({
        title: 'DORMEX',
        text: 'Hostel Portal',
        url: testPublicUrl,
      });

      expect(res.shared).toBe(true);
      expect(shareMock).toHaveBeenCalledWith({
        title: 'DORMEX',
        text: 'Hostel Portal',
        url: testPublicUrl,
      });
    });

    it('gracefully handles user cancellation of native share without reporting false error', async () => {
      const abortError = new Error('Share canceled by user');
      abortError.name = 'AbortError';

      const shareMock = vi.fn().mockRejectedValue(abortError);
      Object.defineProperty(navigator, 'share', {
        value: shareMock,
        writable: true,
        configurable: true,
      });

      const res = await executeNativeShare({
        url: testPublicUrl,
      });

      expect(res.shared).toBe(false);
      expect(res.cancelled).toBe(true);
      expect(res.error).toBeUndefined();
    });
  });

  describe('2. Public HTTPS URL Resolution & Security Guardrails', () => {
    it('rejects localhost, 127.0.0.1, and ::1 loopback development origins', () => {
      expect(isPrivateOrInternalHost('localhost')).toBe(true);
      expect(isPrivateOrInternalHost('app.localhost')).toBe(true);
      expect(isPrivateOrInternalHost('127.0.0.1')).toBe(true);
      expect(isPrivateOrInternalHost('::1')).toBe(true);
      expect(isPrivateOrInternalHost('[::1]')).toBe(true);

      Object.defineProperty(window, 'location', {
        value: new URL('http://localhost:3000/some/path?param=secret#token'),
        writable: true,
      });

      const res = resolvePublicPwaUrl();
      expect(res.isValid).toBe(false);
      expect(res.url).toBeNull();
      expect(res.reason).toContain('localhost');
    });

    it('rejects RFC1918 private IPv4 ranges (10.x, 172.16-31.x, 192.168.x)', () => {
      expect(isPrivateOrInternalHost('10.0.0.5')).toBe(true);
      expect(isPrivateOrInternalHost('172.16.0.1')).toBe(true);
      expect(isPrivateOrInternalHost('192.168.1.1')).toBe(true);

      Object.defineProperty(window, 'location', {
        value: new URL('http://192.168.1.100:8080/app'),
        writable: true,
      });

      const res = resolvePublicPwaUrl();
      expect(res.isValid).toBe(false);
      expect(res.reason).toContain('private network addresses');
    });

    it('rejects IPv6 link-local and unique local addresses (fe80::, fc00::, fd00::)', () => {
      expect(isPrivateOrInternalHost('fe80::1')).toBe(true);
      expect(isPrivateOrInternalHost('fc00::1')).toBe(true);
      expect(isPrivateOrInternalHost('fd12:3456:789a::1')).toBe(true);
    });

    it('rejects internal development host suffixes (.local, .internal, .lan, .test)', () => {
      expect(isPrivateOrInternalHost('dormex.local')).toBe(true);
      expect(isPrivateOrInternalHost('staging.internal')).toBe(true);
      expect(isPrivateOrInternalHost('server.lan')).toBe(true);
      expect(isPrivateOrInternalHost('myhost.test')).toBe(true);
    });

    it('rejects URL credentials in destination links (e.g. user:pass@host)', () => {
      Object.defineProperty(window, 'location', {
        value: new URL('https://admin:secret123@dormex.sit.ac.in/'),
        writable: true,
      });

      const res = resolvePublicPwaUrl();
      expect(res.isValid).toBe(false);
      expect(res.reason).toContain('credentials are not permitted');
    });

    it('resolves valid public HTTPS URL and strips sensitive parameters, hashes, and user routes', () => {
      Object.defineProperty(window, 'location', {
        value: new URL('https://dormex.sit.ac.in/student/dashboard?token=xyz123#selection'),
        writable: true,
      });

      const res = resolvePublicPwaUrl();
      expect(res.isValid).toBe(true);
      expect(res.url).toBe('https://dormex.sit.ac.in/');
      expect(res.url).not.toContain('student');
      expect(res.url).not.toContain('dashboard');
      expect(res.url).not.toContain('token');
    });

    it('preserves legitimate application deployment subpaths while stripping user routes', () => {
      Object.defineProperty(window, 'location', {
        value: new URL('https://campus.sit.ac.in/dormex/student/allocation?query=test'),
        writable: true,
      });

      const res = resolvePublicPwaUrl();
      expect(res.isValid).toBe(true);
      expect(res.url).toBe('https://campus.sit.ac.in/dormex/');
      expect(res.url).not.toContain('student');
    });

    it('prefers canonical link element on same host, but rejects third-party foreign canonical links (anti-phishing)', () => {
      Object.defineProperty(window, 'location', {
        value: new URL('https://dormex.sit.ac.in/page'),
        writable: true,
      });

      const badLink = document.createElement('link');
      badLink.rel = 'canonical';
      badLink.href = 'https://malicious-site.com/phish';
      document.head.appendChild(badLink);

      const resBad = resolvePublicPwaUrl();
      expect(resBad.isValid).toBe(true);
      expect(resBad.url).toBe('https://dormex.sit.ac.in/page/');
      expect(resBad.url).not.toContain('malicious-site.com');

      badLink.href = 'https://dormex.sit.ac.in/canonical-root/';
      const resGood = resolvePublicPwaUrl();
      expect(resGood.isValid).toBe(true);
      expect(resGood.url).toBe('https://dormex.sit.ac.in/canonical-root/');
    });
  });

  describe('3. PWAInstallModal Redesign & Accessibility Behavior', () => {
    beforeEach(() => {
      Object.defineProperty(window, 'location', {
        value: new URL('https://dormex.sit.ac.in/'),
        writable: true,
      });
    });

    it('renders heading, redesigned subtitle, QR section, and Share DORMEX section', async () => {
      render(<PWAInstallModal isOpen={true} onClose={vi.fn()} />);

      expect(screen.getByText('Take DORMEX with you')).toBeDefined();
      expect(screen.getByText('Install the app or share it with your friends.')).toBeDefined();
      expect(screen.getAllByText('Share DORMEX').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByRole('link', { name: /share on whatsapp/i })).toBeDefined();
      expect(screen.getByRole('link', { name: /share on telegram/i })).toBeDefined();
      expect(screen.getByRole('link', { name: /share via email/i })).toBeDefined();
      expect(screen.getByRole('button', { name: /copy public application url/i })).toBeDefined();
    });

    it('displays helpful explanation when running on localhost and disables social links', () => {
      Object.defineProperty(window, 'location', {
        value: new URL('http://localhost:3000/'),
        writable: true,
      });

      render(<PWAInstallModal isOpen={true} onClose={vi.fn()} />);

      expect(screen.getByText('Public HTTPS Required')).toBeDefined();
      expect(screen.getByText(/QR Code sharing is disabled on local development/i)).toBeDefined();

      const waLink = screen.getByRole('link', { name: /share on whatsapp/i });
      expect(waLink.getAttribute('href')).toBe('#');
    });

    it('locks background scroll on mount and cleans up overflow on unmount', () => {
      const { unmount } = render(<PWAInstallModal isOpen={true} onClose={vi.fn()} />);
      expect(document.body.style.overflow).toBe('hidden');

      unmount();
      expect(document.body.style.overflow).toBe('');
    });

    it('calls onClose when close button or Escape key is pressed', () => {
      const handleClose = vi.fn();
      const { unmount } = render(<PWAInstallModal isOpen={true} onClose={handleClose} />);

      const closeButtons = screen.getAllByRole('button', { name: /close/i });
      fireEvent.click(closeButtons[0]);
      expect(handleClose).toHaveBeenCalledTimes(1);

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(handleClose).toHaveBeenCalledTimes(2);

      unmount();
    });

    it('traps keyboard focus with Tab and Shift+Tab navigation', () => {
      render(
        <PWAInstallModal
          isOpen={true}
          onClose={vi.fn()}
          isInstallable={true}
          onNativeInstall={vi.fn()}
        />
      );

      const closeBtn = screen.getByRole('button', { name: 'Close modal' });
      const footerCloseBtn = screen.getByRole('button', { name: 'Close' });

      closeBtn.focus();
      expect(document.activeElement).toBe(closeBtn);

      fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(footerCloseBtn);

      fireEvent.keyDown(window, { key: 'Tab', shiftKey: false });
      expect(document.activeElement).toBe(closeBtn);
    });

    it('restores focus to previously active trigger element when modal unmounts', () => {
      const triggerBtn = document.createElement('button');
      triggerBtn.textContent = 'Trigger';
      document.body.appendChild(triggerBtn);
      triggerBtn.focus();
      expect(document.activeElement).toBe(triggerBtn);

      const { unmount } = render(<PWAInstallModal isOpen={true} onClose={vi.fn()} />);

      unmount();
      expect(document.activeElement).toBe(triggerBtn);
      document.body.removeChild(triggerBtn);
    });

    it('shows "Install on this device" button when native installation is supported', async () => {
      const handleNativeInstall = vi.fn().mockResolvedValue(true);
      render(
        <PWAInstallModal
          isOpen={true}
          onClose={vi.fn()}
          isInstallable={true}
          onNativeInstall={handleNativeInstall}
        />
      );

      const installBtn = screen.getByRole('button', { name: /install on this device/i });
      expect(installBtn).toBeDefined();

      fireEvent.click(installBtn);
      expect(handleNativeInstall).toHaveBeenCalled();
    });

    it('copies public URL to clipboard with fallback and displays "Copied!" feedback', async () => {
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: writeTextMock,
        },
        writable: true,
        configurable: true,
      });

      render(<PWAInstallModal isOpen={true} onClose={vi.fn()} />);

      const copyBtn = screen.getByRole('button', { name: /copy public application url/i });
      fireEvent.click(copyBtn);

      expect(writeTextMock).toHaveBeenCalledWith('https://dormex.sit.ac.in/');
      await waitFor(() => {
        expect(screen.getByText('Copied!')).toBeDefined();
      });
    });
  });
});
