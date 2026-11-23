/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { PWAInstallModal } from '../src/client/components/PWAInstallModal.js';
import { resolvePublicPwaUrl, isPrivateOrInternalHost } from '../src/client/utils/pwaUrl.js';

describe('PWA Install QR Modal & Public URL Resolution Suite', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.head.innerHTML = '';
  });

  describe('1. Public HTTPS URL Resolution & Security Guardrails', () => {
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
      expect(isPrivateOrInternalHost('10.254.1.1')).toBe(true);
      expect(isPrivateOrInternalHost('172.16.0.1')).toBe(true);
      expect(isPrivateOrInternalHost('172.24.10.2')).toBe(true);
      expect(isPrivateOrInternalHost('172.31.255.254')).toBe(true);
      expect(isPrivateOrInternalHost('192.168.1.1')).toBe(true);
      expect(isPrivateOrInternalHost('192.168.0.100')).toBe(true);

      // Verify a public IP is not falsely flagged
      expect(isPrivateOrInternalHost('172.32.0.1')).toBe(false);
      expect(isPrivateOrInternalHost('8.8.8.8')).toBe(false);
      expect(isPrivateOrInternalHost('dormex.sit.ac.in')).toBe(false);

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
      expect(isPrivateOrInternalHost('fe80:0000:0000:0000:0000:0000:0000:0001')).toBe(true);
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

    it('rejects insecure HTTP public URLs', () => {
      Object.defineProperty(window, 'location', {
        value: new URL('http://dormex.sit.ac.in/portal'),
        writable: true,
      });

      const res = resolvePublicPwaUrl();
      expect(res.isValid).toBe(false);
      expect(res.reason).toContain('secure HTTPS URL');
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
      expect(res.url).not.toContain('xyz123');
      expect(res.url).not.toContain('selection');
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
      expect(res.url).not.toContain('allocation');
    });

    it('prefers canonical link element on same host, but rejects third-party foreign canonical links (anti-phishing)', () => {
      Object.defineProperty(window, 'location', {
        value: new URL('https://dormex.sit.ac.in/page'),
        writable: true,
      });

      // 1. Phishing canonical attempt (pointing to malicious-site.com)
      const badLink = document.createElement('link');
      badLink.rel = 'canonical';
      badLink.href = 'https://malicious-site.com/phish';
      document.head.appendChild(badLink);

      const resBad = resolvePublicPwaUrl();
      // Should reject foreign host and fall back to current window location
      expect(resBad.isValid).toBe(true);
      expect(resBad.url).toBe('https://dormex.sit.ac.in/page/');
      expect(resBad.url).not.toContain('malicious-site.com');

      // 2. Legitimate same-host canonical link
      badLink.href = 'https://dormex.sit.ac.in/canonical-root/';
      const resGood = resolvePublicPwaUrl();
      expect(resGood.isValid).toBe(true);
      expect(resGood.url).toBe('https://dormex.sit.ac.in/canonical-root/');
    });
  });

  describe('2. PWAInstallModal Component & Accessibility Behavior', () => {
    beforeEach(() => {
      Object.defineProperty(window, 'location', {
        value: new URL('https://dormex.sit.ac.in/'),
        writable: true,
      });
    });

    it('renders heading, instructions, and copy link button when opened', async () => {
      render(<PWAInstallModal isOpen={true} onClose={vi.fn()} />);

      expect(screen.getByText('Take DORMEX with you')).toBeDefined();
      expect(screen.getByText('Scan this QR code with your phone to open DORMEX.')).toBeDefined();
      expect(screen.getByText('How to Install on Mobile')).toBeDefined();
      expect(screen.getByRole('button', { name: /copy public application url/i })).toBeDefined();
      expect(screen.getByText('https://dormex.sit.ac.in/')).toBeDefined();
    });

    it('displays helpful explanation when running on localhost instead of broken QR code', () => {
      Object.defineProperty(window, 'location', {
        value: new URL('http://localhost:3000/'),
        writable: true,
      });

      render(<PWAInstallModal isOpen={true} onClose={vi.fn()} />);

      expect(screen.getByText('Public URL Required for QR Code')).toBeDefined();
      expect(screen.getByText(/QR Code sharing is disabled on local development/i)).toBeDefined();
    });

    it('locks background scroll on mount and cleans up overflow on unmount', () => {
      const { unmount } = render(<PWAInstallModal isOpen={true} onClose={vi.fn()} />);
      expect(document.body.style.overflow).toBe('hidden');

      unmount();
      expect(document.body.style.overflow).toBe('');
    });

    it('calls onClose when close button is clicked', () => {
      const handleClose = vi.fn();
      render(<PWAInstallModal isOpen={true} onClose={handleClose} />);

      const closeButtons = screen.getAllByRole('button', { name: /close/i });
      fireEvent.click(closeButtons[0]);
      expect(handleClose).toHaveBeenCalled();
    });

    it('calls onClose when Escape key is pressed', () => {
      const handleClose = vi.fn();
      render(<PWAInstallModal isOpen={true} onClose={handleClose} />);

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(handleClose).toHaveBeenCalled();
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
      const copyBtn = screen.getByRole('button', { name: /copy public application url/i });
      const installBtn = screen.getByRole('button', { name: /install on this device/i });
      const footerCloseBtn = screen.getByRole('button', { name: 'Close' });

      // Focus close button initially
      closeBtn.focus();
      expect(document.activeElement).toBe(closeBtn);

      // Shift+Tab from first element wraps to last element
      fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(footerCloseBtn);

      // Tab from last element wraps to first element
      fireEvent.keyDown(window, { key: 'Tab', shiftKey: false });
      expect(document.activeElement).toBe(closeBtn);
    });

    it('restores focus to trigger element when modal unmounts', () => {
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

    it('copies public URL to clipboard when Copy Link is clicked', async () => {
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
        expect(screen.getByText('Copied')).toBeDefined();
      });
    });
  });
});
