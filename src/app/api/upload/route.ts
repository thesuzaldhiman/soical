import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { saveMediaToDb } from '@/lib/db/mysql';


export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ success: false, error: 'No file provided' }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Ensure public/uploads directory exists
    const uploadsDir = path.join(process.cwd(), 'public', 'uploads');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }

    // Determine extension
    let ext = path.extname(file.name || '').toLowerCase();
    if (!ext) {
      if (file.type.includes('png')) ext = '.png';
      else if (file.type.includes('jpeg') || file.type.includes('jpg')) ext = '.jpg';
      else if (file.type.includes('mp4')) ext = '.mp4';
      else if (file.type.includes('webm')) ext = '.webm';
      else if (file.type.includes('gif')) ext = '.gif';
      else ext = '.bin';
    }

    // Safe random filename
    const cleanBase = (file.name || 'media')
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 30);
    const filename = `${cleanBase}_${Date.now()}_${Math.floor(Math.random() * 10000)}${ext}`;
    const filePath = path.join(uploadsDir, filename);

    fs.writeFileSync(filePath, buffer);

    // Also persist to Hostinger's persistent public_html/uploads directory if present
    // so Next.js standalone rebuilds/deployments never wipe scheduled videos.
    const persistentUploadsDir = '/home/u941411339/domains/game.khabarmonkey.com/public_html/uploads';
    try {
      const parentDir = path.dirname(persistentUploadsDir);
      if (fs.existsSync(parentDir)) {
        if (!fs.existsSync(persistentUploadsDir)) {
          fs.mkdirSync(persistentUploadsDir, { recursive: true });
        }
        fs.writeFileSync(path.join(persistentUploadsDir, filename), buffer);
      }
    } catch (persistErr) {
      console.warn('[Upload API] Persistent public_html/uploads write warning:', persistErr);
    }

    // Mirror upload to Hostinger's persistent public_html/uploads directories so scheduled
    // images and videos survive git-push / Next.js rebuild deployments.
    const persistentUploadDirs = [
      path.join(process.cwd(), 'public_html', 'uploads'),
      path.join(process.cwd(), '..', 'public_html', 'uploads'),
      '/home/u941411339/domains/game.khabarmonkey.com/public_html/uploads',
    ];
    for (const pDir of persistentUploadDirs) {
      try {
        if (!fs.existsSync(pDir)) fs.mkdirSync(pDir, { recursive: true });
        const pFile = path.join(pDir, filename);
        fs.writeFileSync(pFile, buffer);
        try { fs.chmodSync(pFile, 0o644); } catch {}
      } catch {
        // Non-blocking fallback for local dev or restricted paths
      }
    }

    // Persist assets (including videos up to 16 MB) to MySQL app_media_storage as cloud backup
    if (buffer.length <= 16 * 1024 * 1024) {
      saveMediaToDb(filename, file.type || 'application/octet-stream', buffer).catch(() => {});
    }

    const publicUrl = `/uploads/${filename}`;

    return NextResponse.json({
      success: true,
      url: publicUrl,
      filename: file.name,
      size: file.size,
      type: file.type,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Upload failed';
    console.error('[Upload API] Error saving file:', msg);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
