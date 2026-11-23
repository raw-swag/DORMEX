/**
 * Generates formatted sharing URLs and messages for DORMEX social distribution.
 * Strictly adheres to security rules:
 * - Only uses validated public HTTPS application URLs.
 * - Never includes private query parameters, access tokens, credentials or personal student routes.
 */

export const DORMEX_SHARE_TITLE = 'DORMEX — College Hostel Allocation Platform';

export const DORMEX_SHARE_DESCRIPTION =
  'Discover DORMEX — the smarter way to manage your hostel experience at SIT. Access hostel services, track your allocation and stay connected.';

export function getShareMessage(publicUrl: string): string {
  return `${DORMEX_SHARE_DESCRIPTION}\n\nExplore DORMEX: ${publicUrl}`;
}

export function getWhatsAppShareUrl(publicUrl: string): string {
  const text = getShareMessage(publicUrl);
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}

export function getTelegramShareUrl(publicUrl: string): string {
  const text = DORMEX_SHARE_DESCRIPTION;
  return `https://t.me/share/url?url=${encodeURIComponent(publicUrl)}&text=${encodeURIComponent(text)}`;
}

export function getEmailShareUrl(publicUrl: string): string {
  const subject = encodeURIComponent('Join DORMEX — SIT Hostel Allocation Platform');
  const body = encodeURIComponent(
    `Hello,\n\n${DORMEX_SHARE_DESCRIPTION}\n\nAccess the portal here:\n${publicUrl}\n\nBest regards,\nDORMEX Team`
  );
  return `mailto:?subject=${subject}&body=${body}`;
}

export interface NativeShareOptions {
  title?: string;
  text?: string;
  url: string;
}

export async function executeNativeShare(options: NativeShareOptions): Promise<{ shared: boolean; cancelled?: boolean; error?: string }> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return { shared: false, error: 'Web Share API not supported on this device' };
  }

  try {
    await navigator.share({
      title: options.title || DORMEX_SHARE_TITLE,
      text: options.text || DORMEX_SHARE_DESCRIPTION,
      url: options.url,
    });
    return { shared: true };
  } catch (err: any) {
    // User cancelled share sheet (AbortError in standard Web Share API)
    if (err?.name === 'AbortError') {
      return { shared: false, cancelled: true };
    }
    return { shared: false, error: err?.message || 'Failed to share' };
  }
}
