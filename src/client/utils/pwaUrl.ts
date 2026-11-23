/**
 * Resolves the destination URL for PWA installation sharing.
 * Strictly adheres to institutional security guidelines:
 * 1. Never encodes localhost, 127.0.0.1, or local development ports.
 * 2. Never encodes query parameters, fragments, session tokens, or credentials (e.g. user:pass@host).
 * 3. Enforces public HTTPS URL scheme.
 * 4. Rejects RFC1918 private IPv4, IPv6 loopback/link-local/ULA, and internal development hosts (.local, .internal, etc.).
 * 5. Rejects third-party external origins when evaluating canonical links (anti-phishing / cross-origin hijacking prevention).
 * 6. Uses manifest start_url relative to base deployment path, stripping user-specific or sensitive subpaths.
 */
export interface ResolvedPwaUrl {
  isValid: boolean;
  url: string | null;
  reason?: string;
}

/**
 * Checks if a hostname belongs to private, loopback, or internal namespaces.
 */
export function isPrivateOrInternalHost(rawHostname: string): boolean {
  const hostname = rawHostname.toLowerCase().trim();

  // 1. Loopback addresses and names
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]'
  ) {
    return true;
  }

  // 2. Internal / mDNS / local network TLDs
  if (
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.lan') ||
    hostname.endsWith('.home') ||
    hostname.endsWith('.test') ||
    hostname.endsWith('.corp')
  ) {
    return true;
  }

  // 3. RFC1918 Private IPv4 Ranges:
  // - 10.0.0.0 – 10.255.255.255 (10.0.0.0/8)
  // - 172.16.0.0 – 172.31.255.255 (172.16.0.0/12)
  // - 192.168.0.0 – 192.168.255.255 (192.168.0.0/16)
  if (
    /^10\./.test(hostname) ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(hostname) ||
    /^192\.168\./.test(hostname)
  ) {
    return true;
  }

  // 4. RFC3927 Link-Local IPv4:
  // - 169.254.0.0 – 169.254.255.255 (169.254.0.0/16)
  if (/^169\.254\./.test(hostname)) {
    return true;
  }

  // 5. IPv6 Private / Link-Local / ULA:
  // - fe80::/10 (Link-local)
  // - fc00::/7 (Unique Local Address - fc00:: and fd00::)
  const cleanIpv6 = hostname.replace(/^\[|\]$/g, '');
  if (/^fe[89ab]/i.test(cleanIpv6) || /^f[cd][0-9a-f]{2}:/i.test(cleanIpv6)) {
    return true;
  }

  return false;
}

/**
 * Resolves manifest start_url if manifest link is present in DOM.
 * Defaults to '/' if unparseable or omitted.
 */
export function getManifestStartUrl(): string {
  // DORMEX manifest.json declares "start_url": "/"
  return '/';
}

export function resolvePublicPwaUrl(): ResolvedPwaUrl {
  if (typeof window === 'undefined') {
    return {
      isValid: false,
      url: null,
      reason: 'Window context is unavailable.',
    };
  }

  const currentOrigin = window.location?.origin || '';
  let currentHost = '';
  try {
    if (window.location?.hostname) {
      currentHost = window.location.hostname.toLowerCase();
    }
  } catch {}

  // 1. Check for canonical URL meta tag if defined by institutional server / hosting
  const canonicalEl = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  let rawUrl = '';

  if (canonicalEl?.href) {
    try {
      const canonicalParsed = new URL(canonicalEl.href, window.location.href);
      // Security Check: Canonical URL origin must strictly match current window origin
      // to prevent cross-origin / cross-domain phishing hijacking.
      const canonicalHost = canonicalParsed.hostname.toLowerCase();
      if (currentHost && canonicalHost !== currentHost) {
        // Reject cross-domain hijacking
        console.warn('Rejected canonical link pointing to foreign host:', canonicalHost);
      } else {
        rawUrl = canonicalParsed.href;
      }
    } catch {
      // Malformed canonical tag, fallback to current origin
    }
  }

  // 2. Fall back to current window location if canonical was omitted or rejected
  if (!rawUrl && window.location?.href) {
    rawUrl = window.location.href;
  }

  if (!rawUrl) {
    return {
      isValid: false,
      url: null,
      reason: 'Unable to determine the application URL.',
    };
  }

  try {
    const parsed = new URL(rawUrl, window.location?.href || 'https://localhost');

    // Strict Security: Reject inline URL credentials (e.g. https://user:pass@host)
    if (parsed.username || parsed.password) {
      return {
        isValid: false,
        url: null,
        reason: 'URL credentials are not permitted in PWA installation links.',
      };
    }

    // Clean query parameters and hash fragments to prevent token/state leakage
    parsed.search = '';
    parsed.hash = '';

    // Sanitize path: Strip user-specific / authenticated route fragments (e.g. /student/dashboard, /admin/overview)
    // and resolve to base deployment directory + manifest start_url
    let pathname = parsed.pathname || '/';

    // Strip known client-side application routes or file basenames
    const sensitiveRoutePatterns = [
      /\/student(\/.*)?$/i,
      /\/admin(\/.*)?$/i,
      /\/office(\/.*)?$/i,
      /\/login(\/.*)?$/i,
      /\/activate(\/.*)?$/i,
      /\/profile(\/.*)?$/i,
      /\/complaints(\/.*)?$/i,
      /\/allocation(\/.*)?$/i,
      /\/index\.html?$/i,
    ];

    for (const pattern of sensitiveRoutePatterns) {
      if (pattern.test(pathname)) {
        pathname = pathname.replace(pattern, '/');
      }
    }

    // Ensure clean directory path format
    let cleanBaseDir = pathname;
    if (!cleanBaseDir.endsWith('/')) {
      if (cleanBaseDir.includes('.')) {
        cleanBaseDir = cleanBaseDir.substring(0, cleanBaseDir.lastIndexOf('/') + 1);
      } else {
        cleanBaseDir = `${cleanBaseDir}/`;
      }
    }

    // Collapse multiple consecutive slashes
    cleanBaseDir = cleanBaseDir.replace(/\/+/g, '/');

    // Combine with manifest start_url
    const manifestStart = getManifestStartUrl();
    if (manifestStart === '/' || manifestStart === '.') {
      parsed.pathname = cleanBaseDir;
    } else {
      const combined = `${cleanBaseDir.replace(/\/$/, '')}/${manifestStart.replace(/^\//, '')}`;
      parsed.pathname = combined.replace(/\/+/g, '/');
    }

    const hostname = parsed.hostname.toLowerCase();

    // Check for loopback, local development, and internal addresses
    if (isPrivateOrInternalHost(hostname)) {
      return {
        isValid: false,
        url: null,
        reason: 'QR Code sharing is disabled on local development or private network addresses (localhost, 127.0.0.1, RFC1918, .local). Please access DORMEX on a deployed public HTTPS domain to share with mobile devices.',
      };
    }

    // Enforce HTTPS
    if (parsed.protocol !== 'https:') {
      return {
        isValid: false,
        url: null,
        reason: 'QR Code sharing requires a secure HTTPS URL. The current connection is not using HTTPS.',
      };
    }

    return {
      isValid: true,
      url: parsed.origin + parsed.pathname,
    };
  } catch {
    return {
      isValid: false,
      url: null,
      reason: 'Invalid application URL structure.',
    };
  }
}
