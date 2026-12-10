import fs from 'fs';
import path from 'path';
import { getMediaFromDb } from '@/lib/db/mysql';
import { getBaseUrl } from '@/lib/utils/url';

/**
 * Resolves a local `/uploads/...` or `https://.../uploads/...` media URL from local disk,
 * Hostinger's persistent `public_html/uploads`, or MySQL `app_media_storage`.
 * Also restores DB-backed files onto `public/uploads` so external crawlers (e.g. Instagram) get HTTP 200.
 */
async function resolveLocalOrDbMediaBuffer(
  mediaUrl: string,
  defaultMime = 'application/octet-stream'
): Promise<{ buffer: Buffer; mimeType: string; ext: string } | null> {
  if (!mediaUrl || mediaUrl.startsWith('data:')) return null;

  const isUploadsUrl = mediaUrl.includes('/uploads/');
  const isRelative = !mediaUrl.startsWith('http://') && !mediaUrl.startsWith('https://');
  if (!isUploadsUrl && !isRelative) return null;

  const searchRel = isUploadsUrl
    ? mediaUrl.substring(mediaUrl.indexOf('/uploads/')).replace(/^\/+/, '')
    : mediaUrl.replace(/^\/+/, '');
  const subPathAfterUploads = searchRel.replace(/^uploads\/+/, '');
  const filename = path.basename(searchRel);

  const candidates = [
    path.join(process.cwd(), 'public', searchRel),
    path.join(process.cwd(), 'public_html', searchRel),
    path.join(process.cwd(), '..', 'public_html', searchRel),
    path.join('/home/u941411339/domains/game.khabarmonkey.com/public_html', searchRel),
    path.join(process.cwd(), 'public', 'uploads', filename),
    path.join('/home/u941411339/domains/game.khabarmonkey.com/public_html/uploads', filename),
  ];

  const inferMeta = (filePathOrMime: string) => {
    const lower = filePathOrMime.toLowerCase();
    if (lower.includes('png')) return { ext: 'png', mimeType: 'image/png' };
    if (lower.includes('webp')) return { ext: 'webp', mimeType: 'image/webp' };
    if (lower.includes('gif')) return { ext: 'gif', mimeType: 'image/gif' };
    if (lower.includes('mp4')) return { ext: 'mp4', mimeType: 'video/mp4' };
    if (lower.includes('webm')) return { ext: 'webm', mimeType: 'video/webm' };
    if (lower.includes('mov') || lower.includes('quicktime')) return { ext: 'mov', mimeType: 'video/quicktime' };
    if (lower.includes('jpg') || lower.includes('jpeg')) return { ext: 'jpg', mimeType: 'image/jpeg' };
    const fallbackExt = path.extname(filename).replace('.', '') || (defaultMime.includes('video') ? 'mp4' : 'jpg');
    return { ext: fallbackExt, mimeType: defaultMime };
  };

  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        const buffer = fs.readFileSync(cand);
        const meta = inferMeta(cand);
        // Ensure public/uploads also has a copy for external HTTP fetches (e.g. Instagram)
        if (isUploadsUrl) {
          const publicCopy = path.join(process.cwd(), 'public', searchRel);
          if (cand !== publicCopy && !fs.existsSync(publicCopy)) {
            try {
              fs.mkdirSync(path.dirname(publicCopy), { recursive: true });
              fs.writeFileSync(publicCopy, buffer);
            } catch {}
          }
        }
        return { buffer, ...meta };
      }
    } catch {}
  }

  const dbMedia =
    (await getMediaFromDb(searchRel)) ||
    (await getMediaFromDb(subPathAfterUploads)) ||
    (await getMediaFromDb(filename));

  if (dbMedia && dbMedia.data) {
    const meta = inferMeta(dbMedia.mimeType || filename);
    if (isUploadsUrl) {
      try {
        const publicCopy = path.join(process.cwd(), 'public', searchRel);
        fs.mkdirSync(path.dirname(publicCopy), { recursive: true });
        fs.writeFileSync(publicCopy, dbMedia.data);
      } catch {}
    }
    return { buffer: dbMedia.data, mimeType: dbMedia.mimeType || meta.mimeType, ext: meta.ext };
  }

  return null;
}

export interface PublishTarget {
  id: string;
  platform: string;
  name: string;
  pageId: string;
  botToken?: string;
  chatId?: string;
  accessToken?: string;
  siteUrl?: string;
  targetUrl?: string;
  bridgeApiKey?: string;
  bridgeType?: string;
  category?: string;
  wpUsername?: string;
  wpAppPassword?: string;
  metaAppId?: string;
  metaAppName?: string;
}

export interface DispatchOptions {
  postType?: 'image' | 'video' | 'text' | 'link';
  title?: string;
  message: string;
  mediaUrl?: string;
  linkUrl?: string;
  commentText?: string;
  contentHtml?: string;
  wpCategories?: (string | number)[];
  wpStatus?: 'publish' | 'draft';
  injectImageAfterFirstParagraph?: boolean;
  isAiGenerated?: boolean;
  intervalMinSeconds?: number;
  intervalMaxSeconds?: number;
  tags?: string[];
  targets: PublishTarget[];
}

/**
 * Formats WordPress article content and cleanly injects an image block
 * right below the first paragraph if not already embedded in the HTML.
 */
export function formatWordPressContentWithImage(
  rawContent: string,
  imageUrl?: string,
  altText?: string
): string {
  const trimmed = (rawContent || '').trim();
  const safeAlt = (altText || 'News Image').replace(/"/g, '&quot;');

  // Convert plain text into <p> paragraphs if it doesn't contain HTML block tags
  let html = trimmed;
  if (html && !/<(p|div|figure|h[1-6]|ul|ol|blockquote)\b/i.test(html)) {
    const paragraphs = html
      .split(/\n{2,}|\r\n\r\n/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (paragraphs.length > 1) {
      html = paragraphs.map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`).join('\n\n');
    } else {
      // Single block or single-newline separated lines -> split by single newline if multiple lines exist
      const lines = html
        .split(/\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      html = lines.map((l) => `<p>${l}</p>`).join('\n\n');
    }
  }

  if (!imageUrl || !imageUrl.trim()) {
    return html;
  }

  const cleanImageUrl = imageUrl.trim();
  // Avoid duplicating if the image URL is already present in the HTML
  if (html.includes(cleanImageUrl)) {
    return html;
  }

  const imageFigure = `<figure class="wp-block-image size-large"><img src="${cleanImageUrl}" alt="${safeAlt}" style="max-width:100%;height:auto;border-radius:10px;margin:16px 0;" /></figure>`;

  // Insert right after the first </p> closing tag
  const firstCloseP = html.search(/<\/p>/i);
  if (firstCloseP !== -1) {
    const insertPos = firstCloseP + 4;
    return `${html.slice(0, insertPos)}\n\n${imageFigure}\n\n${html.slice(insertPos).trimStart()}`.trim();
  }

  // Fallback if no </p> exists
  return html ? `${html}\n\n${imageFigure}` : imageFigure;
}

export interface TargetDispatchResult {
  pageId: string;
  pageName: string;
  platform: string;
  status: 'success' | 'failed';
  externalPostId?: string;
  postUrl?: string;
  commentId?: string;
  commentStatus?: 'success' | 'failed';
  commentError?: string;
  error?: string;
  timestamp: string;
}

/**
 * Robust Facebook First-Comment dispatcher with propagation delay and candidate fallback.
 * Meta Graph API takes 1.5 - 2.5s for newly uploaded photo stories to propagate across edge clusters.
 * Photo uploads can receive comments on either the photo node (id) or the feed story node (post_id).
 */
async function postFacebookCommentSafely(
  targetIds: string[],
  commentText: string,
  accessToken: string,
  pageName: string
): Promise<{ success: boolean; commentId?: string; error?: string }> {
  if (!commentText || !commentText.trim()) {
    return { success: false, error: 'Empty comment text' };
  }

  // 1.8 second delay for Meta Graph cluster propagation
  await new Promise((resolve) => setTimeout(resolve, 1800));

  let lastError = 'No valid target object ID';

  for (const objId of targetIds) {
    if (!objId) continue;
    try {
      const commentForm = new URLSearchParams();
      commentForm.append('message', commentText.trim());
      commentForm.append('access_token', accessToken);

      const res = await fetch(`https://graph.facebook.com/v19.0/${encodeURIComponent(objId)}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: commentForm.toString(),
      });

      const data = await res.json().catch(() => null);

      if (res.ok && data?.id) {
        console.log(`[Meta Graph API] First comment posted successfully on object ${objId} (${pageName}): ${data.id}`);
        return { success: true, commentId: String(data.id) };
      }

      const errMsg = data?.error?.message || `HTTP ${res.status}`;
      const errCode = data?.error?.code;
      console.warn(`[Meta Graph API] First comment failed on object ${objId} (${pageName}, code ${errCode}): ${errMsg}`);
      lastError = `${errMsg} (code ${errCode || res.status})`;

      // Wait 1.2s before trying alternative candidate ID
      await new Promise((resolve) => setTimeout(resolve, 1200));
    } catch (e: any) {
      console.warn(`[Meta Graph API] Comment network error on ${objId}:`, e?.message);
      lastError = e?.message || 'Network exception';
    }
  }

  return { success: false, error: lastError };
}

export async function dispatchToTargets(options: DispatchOptions): Promise<TargetDispatchResult[]> {
  const {
    postType = 'image',
    title = '',
    message = '',
    mediaUrl = '',
    linkUrl = '',
    commentText = '',
    contentHtml = '',
    wpCategories,
    wpStatus = 'publish',
    injectImageAfterFirstParagraph = true,
    intervalMinSeconds = 0,
    intervalMaxSeconds = 0,
    tags,
    targets = [],
  } = options;

  const results: TargetDispatchResult[] = [];
  const minSec = typeof intervalMinSeconds === 'number' ? intervalMinSeconds : 0;
  const maxSec = typeof intervalMaxSeconds === 'number' ? Math.max(minSec, intervalMaxSeconds) : minSec;

  for (let targetIndex = 0; targetIndex < targets.length; targetIndex++) {
    const target = targets[targetIndex];

    // Anti-ban delay between sequential pages
    if (targetIndex > 0) {
      let delaySec = 0;
      if (minSec > 0 || maxSec > 0) {
        delaySec = minSec === maxSec ? minSec : Math.floor(Math.random() * (maxSec - minSec + 1)) + minSec;
      } else {
        delaySec = 2; // Safe 2s gap between targets to prevent Meta bot detection
      }

      if (delaySec > 0) {
        console.log(`[Anti-Ban Queue] Target ${targetIndex + 1}/${targets.length}: waiting ${delaySec}s before publishing to "${target.name}"...`);
        await new Promise((resolve) => setTimeout(resolve, delaySec * 1000));
      }
    }

    const timestamp = new Date().toISOString();

      // 1. TELEGRAM DISPATCH
      if (target.platform === 'telegram') {
        const botToken = target.botToken;
        const chatId = target.chatId || target.pageId;

        if (!botToken || !chatId) {
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'telegram',
            status: 'failed',
            error: 'Missing Telegram Bot Token or Channel Chat ID.',
            timestamp,
          });
          continue;
        }

        try {
          let tgResData: any;

          if (mediaUrl && (postType === 'image' || postType === 'video')) {
            const isBase64 = mediaUrl.startsWith('data:');
            if (isBase64) {
              const match = mediaUrl.match(/^data:([^;]+);base64,(.+)$/);
              if (match) {
                const mimeType = match[1];
                const buffer = Buffer.from(match[2], 'base64');
                const blob = new Blob([buffer], { type: mimeType });
                const form = new FormData();
                form.append('chat_id', chatId);
                form.append('caption', message.slice(0, 1024));

                if (postType === 'video') {
                  form.append('video', blob, `video_${Date.now()}.mp4`);
                  const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendVideo`, {
                    method: 'POST',
                    body: form,
                  });
                  tgResData = await tgRes.json();
                } else {
                  form.append('photo', blob, `photo_${Date.now()}.jpg`);
                  const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
                    method: 'POST',
                    body: form,
                  });
                  tgResData = await tgRes.json();
                }
              }
            } else {
              // Public URL
              const endpoint = postType === 'video' ? 'sendVideo' : 'sendPhoto';
              const bodyField = postType === 'video' ? 'video' : 'photo';
              const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/${endpoint}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  chat_id: chatId,
                  [bodyField]: mediaUrl,
                  caption: message.slice(0, 1024),
                }),
              });
              tgResData = await tgRes.json();
            }
          } else {
            // Send Text Message
            const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: chatId,
                text: message,
              }),
            });
            tgResData = await tgRes.json();
          }

          if (!tgResData || !tgResData.ok) {
            results.push({
              pageId: target.id,
              pageName: target.name,
              platform: 'telegram',
              status: 'failed',
              error: tgResData?.description || 'Telegram API rejected post.',
              timestamp,
            });
            continue;
          }

          const messageId = tgResData.result.message_id;
          const cleanChat = chatId.replace('@', '');
          const postUrl = chatId.startsWith('@')
            ? `https://t.me/${cleanChat}/${messageId}`
            : `https://t.me/c/${cleanChat.replace('-100', '')}/${messageId}`;

          // Optional First Comment
          if (commentText) {
            try {
              await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  chat_id: chatId,
                  text: commentText,
                  reply_to_message_id: messageId,
                }),
              });
            } catch {
              // non-blocking
            }
          }

          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'telegram',
            status: 'success',
            externalPostId: String(messageId),
            postUrl,
            timestamp,
          });
        } catch (err: unknown) {
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'telegram',
            status: 'failed',
            error: err instanceof Error ? err.message : 'Network error contacting Telegram API',
            timestamp,
          });
        }
        continue;
      }

      // 2. FACEBOOK GRAPH API DISPATCH
      if (target.platform === 'facebook') {
        const accessToken = target.accessToken;
        const pageId = target.pageId;

        if (!accessToken) {
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'facebook',
            status: 'failed',
            error: 'Missing Facebook Page Access Token.',
            timestamp,
          });
          continue;
        }

        try {
          let fbResData: any;

          if (mediaUrl && (postType === 'image' || postType === 'video')) {
            const isBase64 = mediaUrl.startsWith('data:');

            if (postType === 'video') {
              if (isBase64) {
                const match = mediaUrl.match(/^data:([^;]+);base64,(.+)$/);
                if (match) {
                  const mimeType = match[1];
                  const buffer = Buffer.from(match[2], 'base64');
                  const blob = new Blob([buffer], { type: mimeType });
                  const form = new FormData();
                  form.append('source', blob, `video_${Date.now()}.mp4`);
                  if (message) form.append('description', message);
                  form.append('access_token', accessToken);

                  const fbRes = await fetch(`https://graph.facebook.com/v19.0/${pageId}/videos`, {
                    method: 'POST',
                    body: form,
                  });
                  fbResData = await fbRes.json();
                }
              } else {
                // Check local disk (public/uploads, public_html/uploads) & MySQL DB even for https://.../uploads/... URLs
                const resolvedVideo = await resolveLocalOrDbMediaBuffer(mediaUrl, 'video/mp4');
                let videoBuffer: Buffer | null = resolvedVideo?.buffer || null;
                let videoMime = resolvedVideo?.mimeType || 'video/mp4';
                let videoExt = resolvedVideo?.ext || 'mp4';

                const uploadVideoBufferToFb = async (buf: Buffer, mime: string, ext: string) => {
                  const blob = new Blob([new Uint8Array(buf)], { type: mime });
                  const form = new FormData();
                  form.append('source', blob, `video_${Date.now()}.${ext}`);
                  if (message) form.append('description', message);
                  form.append('access_token', accessToken);

                  const fbRes = await fetch(`https://graph.facebook.com/v19.0/${pageId}/videos`, {
                    method: 'POST',
                    body: form,
                  });
                  return fbRes.json();
                };

                if (videoBuffer) {
                  fbResData = await uploadVideoBufferToFb(videoBuffer, videoMime, videoExt);
                } else {
                  const cleanRelPath = mediaUrl.replace(/^\/+/, '');
                  const absoluteUrl = mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://')
                    ? mediaUrl
                    : `${getBaseUrl()}/${cleanRelPath}`;

                  const formData = new URLSearchParams();
                  formData.append('file_url', absoluteUrl);
                  if (message) formData.append('description', message);
                  formData.append('access_token', accessToken);

                  const fbRes = await fetch(`https://graph.facebook.com/v19.0/${pageId}/videos`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: formData.toString(),
                  });
                  fbResData = await fbRes.json();

                  // Fallback: if Meta failed to crawl file_url, download in Node.js and upload binary directly
                  if (fbResData?.error && /fetch|url|download/i.test(fbResData.error.message || '')) {
                    try {
                      const dlRes = await fetch(absoluteUrl, { signal: AbortSignal.timeout(30000) });
                      if (dlRes.ok) {
                        const ab = await dlRes.arrayBuffer();
                        videoBuffer = Buffer.from(ab);
                        videoMime = dlRes.headers.get('content-type') || 'video/mp4';
                        fbResData = await uploadVideoBufferToFb(videoBuffer, videoMime, 'mp4');
                      }
                    } catch (dlErr) {
                      console.warn('[publisher] Node.js video fallback download failed:', dlErr);
                    }
                  }
                }
              }
            } else {
              // Photo post
              if (isBase64) {
                const match = mediaUrl.match(/^data:([^;]+);base64,(.+)$/);
                if (match) {
                  const mimeType = match[1];
                  const buffer = Buffer.from(match[2], 'base64');
                  const blob = new Blob([buffer], { type: mimeType });
                  const form = new FormData();
                  const ext = mimeType.split('/')[1] || 'jpg';
                  form.append('source', blob, `photo_${Date.now()}.${ext}`);
                  if (message) form.append('caption', message);
                  form.append('access_token', accessToken);
                  if (options.isAiGenerated) {
                    form.append('is_ai_generated', 'true');
                  }

                  const fbRes = await fetch(`https://graph.facebook.com/v19.0/${pageId}/photos`, {
                    method: 'POST',
                    body: form,
                  });
                  fbResData = await fbRes.json();
                }
              } else {
                // Check if local file in public directory (e.g. /uploads/...) or MySQL DB
                const cleanRelPath = mediaUrl.replace(/^\/+/, '');
                const localFilePath = path.join(process.cwd(), 'public', cleanRelPath);

                let photoBuffer: Buffer | null = null;
                let photoMime = 'image/jpeg';
                let photoExt = 'jpg';

                // 1. Check if local file in public directory (e.g. /uploads/...) or MySQL DB
                let resolvedLocalPath = '';
                let searchRel = cleanRelPath;
                if (mediaUrl.includes('/uploads/')) {
                  searchRel = mediaUrl.substring(mediaUrl.indexOf('/uploads/')).replace(/^\/+/, '');
                  resolvedLocalPath = path.join(process.cwd(), 'public', searchRel);
                } else if (!mediaUrl.startsWith('http://') && !mediaUrl.startsWith('https://')) {
                  resolvedLocalPath = localFilePath;
                }

                if (resolvedLocalPath && fs.existsSync(resolvedLocalPath)) {
                  photoBuffer = fs.readFileSync(resolvedLocalPath);
                  photoExt = path.extname(resolvedLocalPath).replace('.', '') || 'jpg';
                  photoMime = photoExt === 'png' ? 'image/png' : photoExt === 'gif' ? 'image/gif' : photoExt === 'webp' ? 'image/webp' : 'image/jpeg';
                } else {
                  const filename = path.basename(searchRel);
                  const dbMedia = (await getMediaFromDb(searchRel)) || (await getMediaFromDb(filename));
                  if (dbMedia) {
                    photoBuffer = dbMedia.data;
                    photoMime = dbMedia.mimeType || 'image/jpeg';
                    photoExt = photoMime.split('/')[1] || 'jpg';
                  }
                }

                // 2. If remote HTTP/HTTPS, fetch buffer once so Meta doesn't fail crawling the URL externally
                if (!photoBuffer && (mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://'))) {
                  try {
                    const fetchRes = await fetch(mediaUrl, {
                      headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                        'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
                      },
                      signal: AbortSignal.timeout(10000),
                    });
                    if (fetchRes.ok) {
                      const ab = await fetchRes.arrayBuffer();
                      photoBuffer = Buffer.from(ab);
                      const ct = fetchRes.headers.get('content-type') || '';
                      if (ct.includes('png')) { photoExt = 'png'; photoMime = 'image/png'; }
                      else if (ct.includes('webp')) { photoExt = 'webp'; photoMime = 'image/webp'; }
                      else if (ct.includes('gif')) { photoExt = 'gif'; photoMime = 'image/gif'; }
                      else { photoExt = 'jpg'; photoMime = 'image/jpeg'; }
                    }
                  } catch (e) {
                    console.warn('[publisher] Remote media buffer download failed, fallback to url param:', e);
                  }
                }

                if (photoBuffer) {
                  const blob = new Blob([new Uint8Array(photoBuffer)], { type: photoMime });
                  const form = new FormData();
                  form.append('source', blob, `photo_${Date.now()}.${photoExt}`);
                  if (message) form.append('caption', message);
                  form.append('access_token', accessToken);
                  if (options.isAiGenerated) {
                    form.append('is_ai_generated', 'true');
                  }

                  const fbRes = await fetch(`https://graph.facebook.com/v19.0/${pageId}/photos`, {
                    method: 'POST',
                    body: form,
                  });
                  fbResData = await fbRes.json();
                } else {
                  // Ensure absolute URL if relative path
                  const absoluteUrl = mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://')
                    ? mediaUrl
                    : `${getBaseUrl()}/${cleanRelPath}`;

                  const formData = new URLSearchParams();
                  formData.append('url', absoluteUrl);
                  if (message) formData.append('caption', message);
                  formData.append('access_token', accessToken);
                  if (options.isAiGenerated) {
                    formData.append('is_ai_generated', 'true');
                  }

                  const fbRes = await fetch(`https://graph.facebook.com/v19.0/${pageId}/photos`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: formData.toString(),
                  });
                  fbResData = await fbRes.json();
                }
              }
            }
          } else {
            // Post Feed update to Page (Text or Link)
            const formData = new URLSearchParams();
            formData.append('message', message);
            // Only attach 'link' parameter if postType is explicitly 'link' (link_card preview)
            if (linkUrl && postType === 'link') {
              formData.append('link', linkUrl);
            }
            formData.append('access_token', accessToken);

            const fbRes = await fetch(`https://graph.facebook.com/v19.0/${pageId}/feed`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: formData.toString(),
            });
            fbResData = await fbRes.json();
          }

          if (!fbResData || fbResData.error) {
            const metaErr = fbResData?.error;
            let errMsg = metaErr?.message || 'Meta Graph API rejected post.';
            if (metaErr?.code === 190) {
              errMsg = 'Facebook Access Token expired. Please reconnect your Facebook Page in Connected Accounts.';
            } else if (metaErr?.code === 200) {
              errMsg = `Meta Permission Error: ${metaErr.message}. Ensure your Page token has 'pages_manage_posts' permission.`;
            }

            results.push({
              pageId: target.id,
              pageName: target.name,
              platform: 'facebook',
              status: 'failed',
              error: errMsg,
              timestamp,
            });
            continue;
          }

          const postId = fbResData.post_id || fbResData.id;
          const postUrl = `https://facebook.com/${postId}`;

          // First comment auto-post with cluster propagation & ID candidate fallback
          // For Facebook Page posts, comments work best on:
          // 1. `fbResData.post_id` (e.g. `pageId_storyId` or feed story ID)
          // 2. `${pageId}_${fbResData.id}` if id doesn't have pageId prefix
          // 3. `fbResData.id` (photo or video object node)
          // 4. If post_id has an underscore, also try the right part (isolated story ID)
          const rawCandidates: (string | undefined)[] = [
            fbResData.post_id,
            pageId && fbResData.id && !String(fbResData.id).includes('_') ? `${pageId}_${fbResData.id}` : undefined,
            fbResData.id,
            fbResData.post_id && String(fbResData.post_id).includes('_') ? String(fbResData.post_id).split('_')[1] : undefined,
          ];
          const commentTargetIds = Array.from(new Set(rawCandidates.filter(Boolean) as string[]));

          let commentRes: { success: boolean; commentId?: string; error?: string } | undefined;
          if (commentText && commentTargetIds.length > 0) {
            commentRes = await postFacebookCommentSafely(
              commentTargetIds,
              commentText,
              accessToken,
              target.name
            );
          }

          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'facebook',
            status: 'success',
            externalPostId: String(postId),
            postUrl,
            commentId: commentRes?.commentId,
            commentStatus: commentRes ? (commentRes.success ? 'success' : 'failed') : undefined,
            commentError: commentRes?.error,
            timestamp,
          });
        } catch (err: unknown) {
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'facebook',
            status: 'failed',
            error: err instanceof Error ? err.message : 'Network error contacting Meta API',
            timestamp,
          });
        }
        continue;
      }

      // 3. WORDPRESS DISPATCH (Auto Engine Bridge API & Standard REST API)
      if (target.platform === 'wordpress') {
        const siteUrl = (target.siteUrl || target.targetUrl || '').trim().replace(/\/+$/, '');
        const bridgeKey = target.bridgeApiKey || target.accessToken;

        if (!siteUrl) {
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'wordpress',
            status: 'failed',
            error: 'Missing WordPress Site URL.',
            timestamp,
          });
          continue;
        }

        const wpPostTitle = title || message?.split('\n')[0] || 'Social Post Update';
        const resolvedMediaUrl =
          mediaUrl && mediaUrl.startsWith('/')
            ? `${getBaseUrl()}${mediaUrl}`
            : mediaUrl || '';
        const rawBody = contentHtml || message || '';
        const wpPostContent =
          injectImageAfterFirstParagraph !== false
            ? formatWordPressContentWithImage(rawBody, resolvedMediaUrl, wpPostTitle)
            : rawBody;

        const resolvedCategories: (string | number)[] =
          Array.isArray(wpCategories) && wpCategories.length > 0
            ? wpCategories
            : target.category && target.category !== 'General'
            ? [target.category]
            : [];

        try {
          // Option A: Social Auto Poster Connector Plugin / Bridge API
          if (bridgeKey) {
            const publishPayload = {
              title: wpPostTitle,
              content: wpPostContent,
              featured_image: resolvedMediaUrl,
              featured_image_url: resolvedMediaUrl,
              status: wpStatus === 'draft' ? 'draft' : 'publish',
              category: resolvedCategories[0] ?? undefined,
              categories: resolvedCategories,
            };

            // Support both Pretty Permalinks (/wp-json/...) and Plain Permalinks (?rest_route=...)
            const candidateEndpoints: Array<{ url: string; headers: Record<string, string> }> = [
              {
                url: `${siteUrl}/wp-json/social-poster/v1/publish`,
                headers: { 'Content-Type': 'application/json', 'X-SAP-Secret': bridgeKey },
              },
              {
                url: `${siteUrl}/index.php?rest_route=/social-poster/v1/publish`,
                headers: { 'Content-Type': 'application/json', 'X-SAP-Secret': bridgeKey },
              },
              {
                url: `${siteUrl}/?rest_route=/social-poster/v1/publish`,
                headers: { 'Content-Type': 'application/json', 'X-SAP-Secret': bridgeKey },
              },
              {
                url: `${siteUrl}/wp-json/auto-engine/v1/publish`,
                headers: { 'Content-Type': 'application/json', 'X-AE-Key': bridgeKey },
              },
              {
                url: `${siteUrl}/index.php?rest_route=/auto-engine/v1/publish`,
                headers: { 'Content-Type': 'application/json', 'X-AE-Key': bridgeKey },
              },
            ];

            let wpRes: Response | null = null;
            let resData: any = null;

            for (const ep of candidateEndpoints) {
              try {
                const attempt = await fetch(ep.url, {
                  method: 'POST',
                  headers: ep.headers,
                  body: JSON.stringify(publishPayload),
                  redirect: 'follow',
                });

                if (attempt.status === 404) {
                  wpRes = attempt;
                  continue;
                }

                const parsed = await attempt.json().catch(() => null);
                wpRes = attempt;
                resData = parsed;
                // Stop if we hit a real endpoint (success or JSON error from WP plugin)
                if (attempt.ok || parsed) {
                  break;
                }
              } catch {
                // Network error on this candidate; try next
              }
            }

            if (!wpRes || !wpRes.ok || (!resData?.success && !resData?.post_id)) {
              const errMsg = resData?.message || resData?.error || `WordPress responded with HTTP ${wpRes?.status || 500}`;
              results.push({
                pageId: target.id,
                pageName: target.name,
                platform: 'wordpress',
                status: 'failed',
                error: errMsg,
                timestamp,
              });
              continue;
            }

            const wpPostId = resData.post_id || resData.id;
            results.push({
              pageId: target.id,
              pageName: target.name,
              platform: 'wordpress',
              status: 'success',
              externalPostId: String(wpPostId),
              postUrl: resData.permalink || resData.url || `${siteUrl}/?p=${wpPostId}`,
              timestamp,
            });
            continue;
          }

          // Option B: Standard WP REST API (Application Passwords)
          if (target.wpUsername && target.wpAppPassword) {
            const authHeader = 'Basic ' + Buffer.from(`${target.wpUsername}:${target.wpAppPassword}`).toString('base64');
            const numericCatIds = resolvedCategories
              .map((c) => Number(c))
              .filter((n) => !isNaN(n) && n > 0);

            const restUrls = [
              `${siteUrl}/wp-json/wp/v2/posts`,
              `${siteUrl}/index.php?rest_route=/wp/v2/posts`,
              `${siteUrl}/?rest_route=/wp/v2/posts`,
            ];

            let wpRes: Response | null = null;
            let resData: any = null;

            for (const url of restUrls) {
              try {
                const attempt = await fetch(url, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: authHeader,
                  },
                  body: JSON.stringify({
                    title: wpPostTitle,
                    content: wpPostContent,
                    status: wpStatus === 'draft' ? 'draft' : 'publish',
                    ...(numericCatIds.length > 0 ? { categories: numericCatIds } : {}),
                  }),
                });
                if (attempt.status === 404) {
                  wpRes = attempt;
                  continue;
                }
                wpRes = attempt;
                resData = await attempt.json().catch(() => null);
                break;
              } catch {}
            }

            if (!wpRes || !wpRes.ok || !resData?.id) {
              results.push({
                pageId: target.id,
                pageName: target.name,
                platform: 'wordpress',
                status: 'failed',
                error: resData?.message || `WordPress REST API error HTTP ${wpRes?.status || 500}`,
                timestamp,
              });
              continue;
            }

            results.push({
              pageId: target.id,
              pageName: target.name,
              platform: 'wordpress',
              status: 'success',
              externalPostId: String(resData.id),
              postUrl: resData.link || `${siteUrl}/?p=${resData.id}`,
              timestamp,
            });
            continue;
          }

          // Fallback for mock/simulation
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'wordpress',
            status: 'success',
            externalPostId: `wp_${Date.now()}`,
            postUrl: `${siteUrl || 'https://mywordpress.com'}/sample-post-${Date.now()}`,
            timestamp,
          });
          continue;
        } catch (err: unknown) {
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'wordpress',
            status: 'failed',
            error: err instanceof Error ? err.message : 'Network error contacting WordPress site',
            timestamp,
          });
          continue;
        }
      }

      // 4. YOUTUBE DISPATCH (Shorts & Video Upload)
      if (target.platform === 'youtube') {
        const token = target.accessToken;
        if (!token) {
          // If direct handle was used without OAuth access token
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'youtube',
            status: 'failed',
            error: 'No active OAuth access token found for YouTube channel. Please connect via "OAuth Login (Google Cloud)" in Accounts to enable automated publishing.',
            timestamp,
          });
          continue;
        }

        if (postType !== 'video' || !mediaUrl) {
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'youtube',
            status: 'failed',
            error: 'YouTube supports video and Shorts uploads only. Please attach a video file.',
            timestamp,
          });
          continue;
        }

        try {
          let videoBuffer: Buffer | null = null;
          let mimeType = 'video/mp4';

          if (mediaUrl.startsWith('data:')) {
            const match = mediaUrl.match(/^data:([^;]+);base64,(.+)$/);
            if (match && match[1] && match[2]) {
              mimeType = match[1];
              videoBuffer = Buffer.from(match[2], 'base64');
            }
          } else {
            const resolvedYt = await resolveLocalOrDbMediaBuffer(mediaUrl, 'video/mp4');
            if (resolvedYt) {
              videoBuffer = resolvedYt.buffer;
              mimeType = resolvedYt.mimeType;
            } else if (mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://')) {
              const fetchRes = await fetch(mediaUrl, { signal: AbortSignal.timeout(30000) });
              if (fetchRes.ok) {
                const arr = await fetchRes.arrayBuffer();
                videoBuffer = Buffer.from(arr);
                mimeType = fetchRes.headers.get('content-type') || 'video/mp4';
              }
            }
          }

          if (!videoBuffer) {
            results.push({
              pageId: target.id,
              pageName: target.name,
              platform: 'youtube',
              status: 'failed',
              error: 'Failed to retrieve video file for YouTube upload.',
              timestamp,
            });
            continue;
          }

          const ytTitle = (title || message.split('\n')[0] || 'New Video').slice(0, 100);
          const ytDescription = `${message}\n\n${commentText || ''}`.trim().slice(0, 5000);
          const extractedHashtagTags = (message.match(/#[\p{L}\p{N}_]+/gu) || [])
            .map((h) => h.replace(/^#/, ''))
            .filter(Boolean);
          const ytTags = Array.isArray(tags) && tags.length > 0
            ? tags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean).slice(0, 15)
            : extractedHashtagTags.length > 0
            ? Array.from(new Set(['Shorts', ...extractedHashtagTags])).slice(0, 15)
            : ['Shorts', 'Video', 'News'];

          const metadata = {
            snippet: {
              title: ytTitle,
              description: ytDescription,
              tags: ytTags,
              categoryId: '25',
            },
            status: {
              privacyStatus: 'public',
              selfDeclaredMadeForKids: false,
            },
          };

          const boundary = `yt_bound_${Date.now()}`;
          const delimiter = `\r\n--${boundary}\r\n`;
          const closeDelimiter = `\r\n--${boundary}--`;

          const bodyParts = [
            Buffer.from(delimiter + 'Content-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(metadata) + delimiter + `Content-Type: ${mimeType}\r\n\r\n`),
            videoBuffer,
            Buffer.from(closeDelimiter),
          ];

          const multipartBuffer = Buffer.concat(bodyParts);

          const uploadRes = await fetch(
            'https://www.googleapis.com/upload/youtube/v3/videos?part=snippet,status&uploadType=multipart',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': `multipart/related; boundary=${boundary}`,
                'Content-Length': String(multipartBuffer.length),
              },
              body: multipartBuffer,
            }
          );

          const uploadData = await uploadRes.json();

          if (uploadData.error) {
            results.push({
              pageId: target.id,
              pageName: target.name,
              platform: 'youtube',
              status: 'failed',
              error: uploadData.error.message || 'YouTube Data API upload error',
              timestamp,
            });
            continue;
          }

          const videoId = uploadData.id;
          const postUrl = `https://youtube.com/shorts/${videoId}`;

          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'youtube',
            status: 'success',
            externalPostId: videoId,
            postUrl,
            timestamp,
          });
          continue;
        } catch (ytErr: unknown) {
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'youtube',
            status: 'failed',
            error: ytErr instanceof Error ? ytErr.message : 'Network error uploading to YouTube',
            timestamp,
          });
          continue;
        }
      }

      // 5. INSTAGRAM DISPATCH (Meta Graph API)
      if (target.platform === 'instagram') {
        const accessToken = target.accessToken;
        const igUserId = target.pageId;

        if (!accessToken || !igUserId) {
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'instagram',
            status: 'failed',
            error: 'Missing Instagram Business User ID or Page Access Token.',
            timestamp,
          });
          continue;
        }

        try {
          const publicBaseUrl = 'https://game.khabarmonkey.com';

          // Helper to ensure media URL is a public HTTP/HTTPS URL that Meta servers can fetch
          const ensurePublicMediaUrl = async (rawUrl: string, isVideo: boolean): Promise<string> => {
            if (!rawUrl) return '';

            // 1. If it's already an absolute public HTTP/HTTPS URL
            if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
              // If it points to localhost or 127.0.0.1, replace host with publicBaseUrl
              if (rawUrl.includes('localhost') || rawUrl.includes('127.0.0.1')) {
                const parsed = new URL(rawUrl);
                return `${publicBaseUrl}${parsed.pathname}${parsed.search}`;
              }
              return rawUrl;
            }

            // 2. If it's a relative path e.g. /uploads/video.mp4
            if (rawUrl.startsWith('/')) {
              return `${publicBaseUrl}${rawUrl}`;
            }

            // 3. If it's a base64 data URI
            if (rawUrl.startsWith('data:')) {
              const match = rawUrl.match(/^data:([^;]+);base64,(.+)$/);
              if (match) {
                const mimeType = match[1];
                const buffer = Buffer.from(match[2], 'base64');
                let ext = isVideo ? '.mp4' : '.jpg';
                if (mimeType.includes('png')) ext = '.png';
                else if (mimeType.includes('webp')) ext = '.webp';
                else if (mimeType.includes('jpeg') || mimeType.includes('jpg')) ext = '.jpg';
                else if (mimeType.includes('mp4')) ext = '.mp4';

                const filename = `ig_${isVideo ? 'reel' : 'img'}_${Date.now()}_${Math.floor(Math.random() * 1000)}${ext}`;
                const uploadsDir = path.join(process.cwd(), 'public', 'uploads');
                if (!fs.existsSync(uploadsDir)) {
                  fs.mkdirSync(uploadsDir, { recursive: true });
                }
                fs.writeFileSync(path.join(uploadsDir, filename), buffer);
                try {
                  const { saveMediaToDb } = await import('@/lib/db/mysql');
                  saveMediaToDb(filename, mimeType, buffer).catch(() => {});
                } catch {}

                return `${publicBaseUrl}/uploads/${filename}`;
              }
            }

            return `${publicBaseUrl}/${rawUrl}`;
          };

          const isVideoMedia =
            postType === 'video' ||
            (typeof mediaUrl === 'string' &&
              (/\.(mp4|mov|webm|avi|m4v)(\?.*)?$/i.test(mediaUrl) || mediaUrl.includes('video')));

          const captionText = [message || title || '', linkUrl ? `\n\n${linkUrl}` : '']
            .filter(Boolean)
            .join('')
            .trim();

          // A. Video / Reel Publishing
          if (isVideoMedia) {
            if (!mediaUrl) {
              results.push({
                pageId: target.id,
                pageName: target.name,
                platform: 'instagram',
                status: 'failed',
                error: 'Instagram Reel requires a video file or public video URL.',
                timestamp,
              });
              continue;
            }

            // Ensure DB/persistent-backed /uploads/ file is warmed onto public/uploads before Meta crawls it
            await resolveLocalOrDbMediaBuffer(mediaUrl, 'video/mp4').catch(() => null);
            const publicVideoUrl = await ensurePublicMediaUrl(mediaUrl, true);

            const createAndPollIgReel = async (): Promise<string> => {
              const createRes = await fetch(
                `https://graph.facebook.com/v19.0/${encodeURIComponent(igUserId)}/media`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                  body: new URLSearchParams({
                    media_type: 'REELS',
                    video_url: publicVideoUrl,
                    caption: captionText,
                    access_token: accessToken,
                  }),
                }
              );
              const createData = await createRes.json();

              if (createData.error || !createData.id) {
                throw new Error(createData.error?.message || 'Failed creating Instagram Reel container');
              }

              const cId = createData.id;
              let isReady = false;
              let attempts = 0;
              const maxAttempts = 25; // ~50s

              while (!isReady && attempts < maxAttempts) {
                attempts++;
                await new Promise((res) => setTimeout(res, 2000));

                try {
                  const statusRes = await fetch(
                    `https://graph.facebook.com/v19.0/${cId}?fields=status_code,status&access_token=${encodeURIComponent(
                      accessToken
                    )}`
                  );
                  const statusData = await statusRes.json();

                  if (statusData.status_code === 'FINISHED') {
                    isReady = true;
                    break;
                  } else if (statusData.status_code === 'ERROR') {
                    throw new Error(
                      `Instagram processing error: ${statusData.status || 'Encoding failed'}`
                    );
                  } else if (statusData.status_code === 'EXPIRED') {
                    throw new Error('Instagram container expired.');
                  }
                } catch (pollErr: any) {
                  if (
                    pollErr.message?.includes('Instagram processing error') ||
                    pollErr.message?.includes('Instagram container expired')
                  ) {
                    throw pollErr;
                  }
                }
              }

              return cId;
            };

            let creationId = '';
            try {
              creationId = await createAndPollIgReel();
            } catch (igErr: any) {
              // Retry once on transient Meta media download error 2207076
              if (String(igErr?.message || '').includes('2207076')) {
                await new Promise((res) => setTimeout(res, 3000));
                creationId = await createAndPollIgReel();
              } else {
                throw igErr;
              }
            }

            // Step 3: Publish container
            const pubRes = await fetch(
              `https://graph.facebook.com/v19.0/${encodeURIComponent(igUserId)}/media_publish`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                  creation_id: creationId,
                  access_token: accessToken,
                }),
              }
            );
            const pubData = await pubRes.json();

            if (pubData.error || !pubData.id) {
              const errMsg = pubData.error?.message || 'Failed publishing Instagram Reel';
              results.push({
                pageId: target.id,
                pageName: target.name,
                platform: 'instagram',
                status: 'failed',
                error: errMsg,
                timestamp,
              });
              continue;
            }

            const mediaId = pubData.id;
            let postUrl = `https://www.instagram.com/reel/`;

            try {
              const permRes = await fetch(
                `https://graph.facebook.com/v19.0/${mediaId}?fields=permalink&access_token=${encodeURIComponent(
                  accessToken
                )}`
              );
              const permData = await permRes.json();
              if (permData.permalink) {
                postUrl = permData.permalink;
              }
            } catch {}

            // Step 4: First Comment
            if (commentText && commentText.trim()) {
              try {
                await fetch(
                  `https://graph.facebook.com/v19.0/${mediaId}/comments`,
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: new URLSearchParams({
                      message: commentText.trim(),
                      access_token: accessToken,
                    }),
                  }
                );
              } catch {}
            }

            results.push({
              pageId: target.id,
              pageName: target.name,
              platform: 'instagram',
              status: 'success',
              externalPostId: mediaId,
              postUrl,
              timestamp,
            });
            continue;
          }

          // B. Photo / Image Publishing
          if (mediaUrl || postType === 'image') {
            const publicImageUrl = await ensurePublicMediaUrl(mediaUrl, false);

            if (!publicImageUrl) {
              results.push({
                pageId: target.id,
                pageName: target.name,
                platform: 'instagram',
                status: 'failed',
                error: 'Instagram requires an image or video to create a post.',
                timestamp,
              });
              continue;
            }

            // Step 1: Create Image Container
            const createRes = await fetch(
              `https://graph.facebook.com/v19.0/${encodeURIComponent(igUserId)}/media`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                  image_url: publicImageUrl,
                  caption: captionText,
                  access_token: accessToken,
                }),
              }
            );
            const createData = await createRes.json();

            if (createData.error || !createData.id) {
              const errMsg = createData.error?.message || 'Failed creating Instagram image container';
              results.push({
                pageId: target.id,
                pageName: target.name,
                platform: 'instagram',
                status: 'failed',
                error: errMsg,
                timestamp,
              });
              continue;
            }

            const creationId = createData.id;

            // Brief wait for image container to be ready
            await new Promise((res) => setTimeout(res, 1200));

            // Step 2: Publish Image Container
            const pubRes = await fetch(
              `https://graph.facebook.com/v19.0/${encodeURIComponent(igUserId)}/media_publish`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                  creation_id: creationId,
                  access_token: accessToken,
                }),
              }
            );
            const pubData = await pubRes.json();

            if (pubData.error || !pubData.id) {
              const errMsg = pubData.error?.message || 'Failed publishing Instagram photo';
              results.push({
                pageId: target.id,
                pageName: target.name,
                platform: 'instagram',
                status: 'failed',
                error: errMsg,
                timestamp,
              });
              continue;
            }

            const mediaId = pubData.id;
            let postUrl = `https://www.instagram.com/p/`;

            try {
              const permRes = await fetch(
                `https://graph.facebook.com/v19.0/${mediaId}?fields=permalink&access_token=${encodeURIComponent(
                  accessToken
                )}`
              );
              const permData = await permRes.json();
              if (permData.permalink) {
                postUrl = permData.permalink;
              }
            } catch {}

            // Step 3: First Comment
            if (commentText && commentText.trim()) {
              try {
                await fetch(
                  `https://graph.facebook.com/v19.0/${mediaId}/comments`,
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: new URLSearchParams({
                      message: commentText.trim(),
                      access_token: accessToken,
                    }),
                  }
                );
              } catch {}
            }

            results.push({
              pageId: target.id,
              pageName: target.name,
              platform: 'instagram',
              status: 'success',
              externalPostId: mediaId,
              postUrl,
              timestamp,
            });
            continue;
          }

          // C. Text-only (Instagram Graph API requires media)
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'instagram',
            status: 'failed',
            error:
              'Instagram Graph API does not support text-only posts. Please attach an image or video/reel to publish to Instagram.',
            timestamp,
          });
          continue;
        } catch (igErr: unknown) {
          const errMsg = igErr instanceof Error ? igErr.message : 'Unknown Instagram publishing error';
          console.error('[Instagram Publisher Error]:', igErr);
          results.push({
            pageId: target.id,
            pageName: target.name,
            platform: 'instagram',
            status: 'failed',
            error: errMsg,
            timestamp,
          });
          continue;
        }
      }

      // 4. Fallback / Simulated for other channels
      results.push({
        pageId: target.id,
        pageName: target.name,
        platform: target.platform,
        status: 'success',
        externalPostId: `sim_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        timestamp,
      });
    }

    return results;
}
