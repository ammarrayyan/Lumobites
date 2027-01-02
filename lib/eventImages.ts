import { assertPublicHost } from '@/lib/partnerEvents';

const MAX_HTML_BYTES = 600_000;
const PER_PAGE_TIMEOUT_MS = 6000;
const OVERALL_BUDGET_MS = 9000;

export function metaContent(html: string, names: string[]): string | null {
  for (const name of names) {
    const tag = new RegExp(
      `<meta[^>]+(?:property|name)=["']${name}["'][^>]*>|<meta[^>]+content=["'][^"']+["'][^>]+(?:property|name)=["']${name}["'][^>]*>`,
      'i'
    ).exec(html);
    if (!tag) continue;
    const content = /content=["']([^"']+)["']/i.exec(tag[0]);
    if (content?.[1]) return content[1].replace(/&amp;/g, '&').trim();
  }
  return null;
}

/** Logos, icons and vector art are not event photos. */
export function looksLikeRealPhoto(u: string): boolean {
  return !/(logo|favicon|sprite|placeholder|default[-_]?image|\.svg($|\?)|\.ico($|\?)|\.gif($|\?))/i.test(u);
}

/** The page's own preview picture (the one link previews use), or null. Nothing is copied: we only keep its link. */
export async function fetchPreviewImage(pageUrl: string): Promise<string | null> {
  try {
    let url = pageUrl;
    for (let hop = 0; hop < 3; hop += 1) {
      if (!/^https:\/\//i.test(url)) return null;
      await assertPublicHost(url);
      const res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(PER_PAGE_TIMEOUT_MS),
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
          // Link-preview style identity: many sites refuse requests that look like scripts.
          'User-Agent': 'Mozilla/5.0 (compatible; LumoBitesLinkPreview/1.0; +https://lumobites.net)',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return null;
        url = new URL(loc, url).toString();
        continue;
      }
      if (!res.ok || !res.body) return null;
      const type = res.headers.get('content-type') || '';
      if (!/text\/html|application\/xhtml/i.test(type)) return null;

      // Only the top of the page is needed (the <head>).
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let html = '';
      let bytes = 0;
      while (bytes < MAX_HTML_BYTES) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        bytes += value.length;
        html += decoder.decode(value, { stream: true });
        if (/<\/head>/i.test(html)) break;
      }
      reader.cancel().catch(() => {});

      const raw = metaContent(html, ['og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src']);
      if (!raw) return null;
      const abs = new URL(raw, url).toString();
      if (!/^https:\/\//i.test(abs) || abs.length > 500 || !looksLikeRealPhoto(abs)) return null;
      return abs;
    }
  } catch {
    // No picture is fine: the card shows an icon instead.
  }
  return null;
}

/** Adds `image` to each event (one page read per unique link, in small parallel batches, time-boxed). */
export async function attachPreviewImages<T extends { url: string; image?: string }>(events: T[]): Promise<T[]> {
  const unique = Array.from(new Set(events.map((e) => e.url)));
  const found = new Map<string, string | null>();
  const deadline = Date.now() + OVERALL_BUDGET_MS;
  let next = 0;
  const worker = async () => {
    while (next < unique.length && Date.now() < deadline) {
      const u = unique[next];
      next += 1;
      found.set(u, await fetchPreviewImage(u));
    }
  };
  await Promise.race([
    Promise.all(Array.from({ length: 6 }, worker)),
    new Promise((resolve) => setTimeout(resolve, OVERALL_BUDGET_MS + 500)),
  ]);
  return events.map((e) => {
    const image = found.get(e.url);
    return image ? { ...e, image } : e;
  });
}
