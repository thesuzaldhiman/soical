import { Platform, SocialAccount, SocialPage } from '@/types';

export function isRealYouTubeChannelId(id?: string): boolean {
  if (!id) return false;
  return /^UC[a-zA-Z0-9_-]{18,}$/.test(id.trim());
}

export function isSyntheticSocialId(id?: string): boolean {
  if (!id || !id.trim()) return true;
  const trimmed = id.trim();
  return (
    /^(pid_|ext_|fb_|acc_youtube_|acc_facebook_|pg_yt_|pg_\d+)\d*/i.test(trimmed) ||
    trimmed.startsWith('yt_')
  );
}

export function normalizeUrlKey(url?: string): string {
  if (!url) return '';
  return url.trim().toLowerCase().replace(/\/+$/, '');
}

export function normalizeYouTubeTargetUrl(url?: string): string {
  if (!url) return '';
  const clean = url.trim();
  const handleMatch = clean.match(/\/@([a-zA-Z0-9_.-]+)/);
  if (handleMatch?.[1]) {
    return `@${handleMatch[1].toLowerCase()}`;
  }
  const channelMatch = clean.match(/\/channel\/(UC[a-zA-Z0-9_-]{18,})/i);
  if (channelMatch?.[1]) {
    return channelMatch[1].toLowerCase();
  }
  return '';
}

export function normalizeSocialName(name?: string, platform?: Platform | string): string {
  if (!name) return '';
  let s = name.trim();
  const plat = String(platform || '').toLowerCase();
  if (plat === 'youtube') {
    s = s.replace(/\s*\((YouTube Account|YouTube)\)\s*$/i, '');
  } else if (plat === 'facebook') {
    s = s.replace(/\s*\(Meta Account\)\s*$/i, '');
  } else if (plat === 'wordpress') {
    s = s.replace(/\s*\(WP\)\s*$/i, '');
  } else if (plat === 'telegram') {
    s = s.replace(/\s*\(Telegram\)\s*$/i, '');
  }
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function isSameSocialPage(a: Partial<SocialPage>, b: Partial<SocialPage>): boolean {
  const platA = String(a.platform || 'facebook').toLowerCase();
  const platB = String(b.platform || 'facebook').toLowerCase();
  if (platA !== platB) return false;

  if (a.id && b.id && a.id.trim() === b.id.trim()) {
    return true;
  }

  if (platA === 'wordpress') {
    const urlA = normalizeUrlKey(a.siteUrl || a.targetUrl);
    const urlB = normalizeUrlKey(b.siteUrl || b.targetUrl);
    if (urlA && urlB) return urlA === urlB;
    if (a.pageId && b.pageId && !isSyntheticSocialId(a.pageId) && !isSyntheticSocialId(b.pageId)) {
      return a.pageId.trim() === b.pageId.trim();
    }
    return false;
  }

  if (platA === 'telegram') {
    const chatA = String(a.chatId || a.pageId || '').trim().replace(/^@/, '').toLowerCase();
    const chatB = String(b.chatId || b.pageId || '').trim().replace(/^@/, '').toLowerCase();
    if (chatA && chatB && !isSyntheticSocialId(chatA) && !isSyntheticSocialId(chatB)) {
      return chatA === chatB;
    }
    const urlA = normalizeUrlKey(a.targetUrl);
    const urlB = normalizeUrlKey(b.targetUrl);
    if (urlA && urlB) return urlA === urlB;
    const nameA = normalizeSocialName(a.name, 'telegram');
    const nameB = normalizeSocialName(b.name, 'telegram');
    return Boolean(nameA && nameB && nameA === nameB);
  }

  if (platA === 'youtube') {
    const pidA = String(a.pageId || '').trim();
    const pidB = String(b.pageId || '').trim();
    const realA = isRealYouTubeChannelId(pidA);
    const realB = isRealYouTubeChannelId(pidB);

    // If both have authoritative UC... channel IDs, only match if they are identical
    if (realA && realB) {
      return pidA === pidB;
    }

    if (pidA && pidB && !isSyntheticSocialId(pidA) && !isSyntheticSocialId(pidB) && pidA === pidB) {
      return true;
    }

    const ytUrlA = normalizeYouTubeTargetUrl(a.targetUrl);
    const ytUrlB = normalizeYouTubeTargetUrl(b.targetUrl);
    if (ytUrlA && ytUrlB && ytUrlA === ytUrlB) {
      return true;
    }

    const nameA = normalizeSocialName(a.name, 'youtube');
    const nameB = normalizeSocialName(b.name, 'youtube');
    if (nameA && nameB && nameA === nameB) {
      return true;
    }
    return false;
  }

  // Facebook & Instagram
  const pidA = String(a.pageId || '').trim();
  const pidB = String(b.pageId || '').trim();
  const synthA = isSyntheticSocialId(pidA);
  const synthB = isSyntheticSocialId(pidB);

  if (!synthA && !synthB) {
    if (pidA === pidB) return true;
    if (
      platA === 'instagram' &&
      a.linkedInstagramId &&
      b.linkedInstagramId &&
      String(a.linkedInstagramId).trim() === String(b.linkedInstagramId).trim()
    ) {
      return true;
    }
    return false;
  }

  const nameA = normalizeSocialName(a.name, platA);
  const nameB = normalizeSocialName(b.name, platB);
  if (nameA && nameB && nameA === nameB) {
    return true;
  }
  return false;
}

export function isSameSocialAccount(a: Partial<SocialAccount>, b: Partial<SocialAccount>): boolean {
  const platA = String(a.platform || 'facebook').toLowerCase();
  const platB = String(b.platform || 'facebook').toLowerCase();
  if (platA !== platB) return false;

  if (a.id && b.id && a.id.trim() === b.id.trim()) {
    return true;
  }

  if (platA === 'wordpress') {
    const urlA = normalizeUrlKey(a.siteUrl);
    const urlB = normalizeUrlKey(b.siteUrl);
    return Boolean(urlA && urlB && urlA === urlB);
  }

  if (platA === 'youtube') {
    const accA = String(a.accountId || '').trim();
    const accB = String(b.accountId || '').trim();
    const realA = isRealYouTubeChannelId(accA);
    const realB = isRealYouTubeChannelId(accB);
    if (realA && realB) {
      return accA === accB;
    }
    if (accA && accB && !isSyntheticSocialId(accA) && !isSyntheticSocialId(accB) && accA === accB) {
      return true;
    }
    const nameA = normalizeSocialName(a.name, 'youtube');
    const nameB = normalizeSocialName(b.name, 'youtube');
    return Boolean(nameA && nameB && nameA === nameB);
  }

  const accA = String(a.accountId || '').trim();
  const accB = String(b.accountId || '').trim();
  if (accA && accB && !isSyntheticSocialId(accA) && !isSyntheticSocialId(accB)) {
    if (accA === accB) return true;
    if (platA === 'facebook' && a.metaAppId && b.metaAppId && a.metaAppId === b.metaAppId) {
      return true;
    }
    return false;
  }

  if (platA === 'facebook' && a.metaAppId && b.metaAppId && a.metaAppId === b.metaAppId) {
    return true;
  }

  const nameA = normalizeSocialName(a.name, platA);
  const nameB = normalizeSocialName(b.name, platB);
  return Boolean(nameA && nameB && nameA === nameB);
}

function choosePreferredPageId(existingId: string, incomingId: string): string {
  if (isRealYouTubeChannelId(incomingId)) return incomingId;
  if (isRealYouTubeChannelId(existingId)) return existingId;
  if (!isSyntheticSocialId(incomingId)) return incomingId;
  if (!isSyntheticSocialId(existingId)) return existingId;
  return incomingId || existingId;
}

export function mergePageRecord(existing: SocialPage, incoming: SocialPage): SocialPage {
  const existingSynthetic = isSyntheticSocialId(existing.pageId);
  const incomingSynthetic = isSyntheticSocialId(incoming.pageId);
  const preferredId =
    existingSynthetic && !incomingSynthetic && incoming.id
      ? incoming.id
      : existing.id || incoming.id;

  const preferredPageId = choosePreferredPageId(
    String(existing.pageId || ''),
    String(incoming.pageId || '')
  );

  const preferredName =
    existingSynthetic && !incomingSynthetic
      ? incoming.name
      : existing.name && /\((YouTube Account|Meta Account)\)\s*$/i.test(existing.name) && incoming.name
      ? incoming.name
      : incoming.name || existing.name;

  const freshToken = incoming.accessToken || existing.accessToken;

  return {
    ...existing,
    ...incoming,
    id: preferredId,
    accountId: incoming.accountId || existing.accountId,
    pageId: preferredPageId,
    name: preferredName,
    avatarUrl: incoming.avatarUrl || existing.avatarUrl,
    fanCount: incoming.fanCount ?? existing.fanCount,
    followersCount: incoming.followersCount ?? incoming.fanCount ?? existing.followersCount,
    accessToken: freshToken,
    botToken: incoming.botToken || existing.botToken,
    chatId: incoming.chatId || existing.chatId,
    targetUrl:
      (!incomingSynthetic ? incoming.targetUrl : undefined) ||
      existing.targetUrl ||
      incoming.targetUrl,
    metaAppId: incoming.metaAppId || existing.metaAppId,
    metaAppName: incoming.metaAppName || existing.metaAppName,
    wpCategories:
      Array.isArray(incoming.wpCategories) && incoming.wpCategories.length > 0
        ? incoming.wpCategories
        : existing.wpCategories,
    monetization: incoming.monetization || existing.monetization,
    isActive: true,
    integrityStatus: freshToken ? 'ok' : existing.integrityStatus,
    integrityAlertReason: freshToken ? undefined : existing.integrityAlertReason,
    lastCheckedAt: incoming.lastCheckedAt || new Date().toISOString(),
  };
}

export function mergeAccountRecord(existing: SocialAccount, incoming: SocialAccount): SocialAccount {
  const existingRealYt = isRealYouTubeChannelId(existing.accountId);
  const incomingRealYt = isRealYouTubeChannelId(incoming.accountId);

  const preferredAccountId = incomingRealYt
    ? incoming.accountId
    : existingRealYt
    ? existing.accountId
    : !isSyntheticSocialId(incoming.accountId)
    ? incoming.accountId
    : !isSyntheticSocialId(existing.accountId)
    ? existing.accountId
    : incoming.accountId || existing.accountId;

  return {
    ...existing,
    ...incoming,
    id: existing.id || incoming.id,
    accountId: preferredAccountId,
    name: incoming.name || existing.name,
    avatarUrl: incoming.avatarUrl || existing.avatarUrl,
    status: 'active',
    accessToken: incoming.accessToken || existing.accessToken,
    refreshToken: incoming.refreshToken || existing.refreshToken,
    botToken: incoming.botToken || existing.botToken,
    tokenExpiresAt: incoming.tokenExpiresAt || existing.tokenExpiresAt,
    lastCheckedAt: incoming.lastCheckedAt || new Date().toISOString(),
    lastErrorMessage: undefined,
    metaAppId: incoming.metaAppId || existing.metaAppId,
    metaAppName: incoming.metaAppName || existing.metaAppName,
    wpCategories:
      Array.isArray(incoming.wpCategories) && incoming.wpCategories.length > 0
        ? incoming.wpCategories
        : existing.wpCategories,
  };
}

export function deduplicatePages(pages: SocialPage[]): SocialPage[] {
  const result: SocialPage[] = [];
  for (const item of pages) {
    if (!item) continue;
    const idx = result.findIndex((existing) => isSameSocialPage(existing, item));
    if (idx >= 0) {
      result[idx] = mergePageRecord(result[idx]!, item);
    } else {
      result.push(item);
    }
  }
  return result;
}

export function deduplicateAccounts(accounts: SocialAccount[]): SocialAccount[] {
  const result: SocialAccount[] = [];
  for (const item of accounts) {
    if (!item) continue;
    const idx = result.findIndex((existing) => isSameSocialAccount(existing, item));
    if (idx >= 0) {
      result[idx] = mergeAccountRecord(result[idx]!, item);
    } else {
      result.push(item);
    }
  }
  return result;
}
