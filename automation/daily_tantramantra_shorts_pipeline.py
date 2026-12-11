import os
import sys
import json
import subprocess
import urllib.request
import urllib.parse
from datetime import datetime, timezone, timedelta
import zoneinfo

WORKSPACE_DIR = "/Users/suzaldhiman/Desktop/own work"
DOWNLOAD_DIR = os.path.join(WORKSPACE_DIR, "downloads", "tantra_shorts")
TRACKING_FILE = os.path.join(WORKSPACE_DIR, "social-auto-poster-app", "automation", "posted_tantramantra_shorts.json")

CHANNEL_URL = "https://www.youtube.com/@Podtak30/shorts"

APP_URL = "https://game.khabarmonkey.com"
MCP_SECRET = "sap_mcp_live_secret_99x8a7b6c5d4e3"
USER_EMAIL = "suzaldhiman@gmail.com"
TARGET_PAGE_IDS = ["pg_fb_1325764087287748_1", "pg_fb_103691892593593_8"]  # Daily तंत्र मंत्र & Dharam Sathi

YTDLP_BIN = "/Users/suzaldhiman/Desktop/own work/neonclipping/.venv/bin/yt-dlp"
PYTHON_BIN = "/Users/suzaldhiman/Desktop/own work/neonclipping/.venv/bin/python"
FFMPEG_BIN = "/Users/suzaldhiman/bin/ffmpeg"

os.makedirs(DOWNLOAD_DIR, exist_ok=True)

def fetch_sync_posts():
    for attempt in range(3):
        try:
            cmd = ["curl", "-sS", "-m", "25", f"{APP_URL}/api/user/sync?email={USER_EMAIL}"]
            res = subprocess.run(cmd, capture_output=True, text=True)
            if res.returncode == 0 and res.stdout.strip():
                return json.loads(res.stdout).get("data", {}).get("posts", [])
        except Exception as e:
            print(f"Sync fetch attempt {attempt+1} failed: {e}")
    return []

def get_posted_ids():
    posted = set()
    if os.path.exists(TRACKING_FILE):
        try:
            with open(TRACKING_FILE, "r") as f:
                data = json.load(f)
                posted.update(data.get("posted_ids", []))
        except Exception:
            pass

    # Live sync from database: ensure anything already scheduled or published is never re-picked
    for p in fetch_sync_posts():
        media_url = p.get("mediaUrl") or ""
        if media_url:
            base = os.path.basename(media_url)
            vid = base.split("_")[0]
            if len(vid) == 11:
                posted.add(vid)

    return posted

def get_existing_scheduled_dts():
    scheduled_dts = []
    tz = zoneinfo.ZoneInfo("Asia/Kolkata")
    target_set = set(TARGET_PAGE_IDS)
    for p in fetch_sync_posts():
        if p.get("status") not in ["scheduled", "publishing"]:
            continue
        pids = set(p.get("pageIds") or [])
        rpids = {r.get("pageId") for r in (p.get("results") or []) if isinstance(r, dict) and r.get("pageId")}
        if (pids | rpids) & target_set:
            sch_at = p.get("scheduledAt")
            if sch_at:
                try:
                    dt = datetime.fromisoformat(sch_at.replace("Z", "+00:00")).astimezone(tz)
                    scheduled_dts.append(dt)
                except Exception:
                    pass
    return scheduled_dts

def save_posted_id(vid_id):
    current = get_posted_ids()
    current.add(vid_id)
    with open(TRACKING_FILE, "w") as f:
        json.dump({"posted_ids": list(current)}, f, indent=2)

def fetch_shorts_list(url, limit=30):
    cmd = [
        YTDLP_BIN,
        "--cookies-from-browser", "chrome",
        "--flat-playlist",
        "--print", "%(id)s|||%(title)s",
        "--playlist-end", str(limit),
        url
    ]
    env = os.environ.copy()
    env["PATH"] = f"/Users/suzaldhiman/bin:/usr/local/bin:{env.get('PATH', '')}"
    cert_proc = subprocess.run([PYTHON_BIN, "-m", "certifi"], capture_output=True, text=True)
    if cert_proc.returncode == 0:
        env["SSL_CERT_FILE"] = cert_proc.stdout.strip()

    res = subprocess.run(cmd, capture_output=True, text=True, env=env)
    if res.returncode != 0:
        print(f"Error fetching shorts from {url}: {res.stderr}")
        return []

    shorts = []
    for line in res.stdout.strip().split("\n"):
        if "|||" in line:
            parts = line.split("|||", 1)
            shorts.append({"id": parts[0].strip(), "title": parts[1].strip()})
    return shorts

def get_candidate_shorts(target_count=3):
    posted = get_posted_ids()
    print(f"Already posted {len(posted)} tantra shorts previously.")

    latest_shorts = fetch_shorts_list(CHANNEL_URL, limit=25)
    candidates = [s for s in latest_shorts if s["id"] not in posted]
    print(f"Found {len(candidates)} unposted latest shorts from @Podtak30.")

    selected = candidates[:target_count]

    if len(selected) < target_count:
        needed = target_count - len(selected)
        print(f"Need {needed} more shorts. Falling back to channel's popular library...")
        popular_url = f"{CHANNEL_URL}?view=0&sort=p"
        popular_shorts = fetch_shorts_list(popular_url, limit=250)
        
        existing_ids = set([s["id"] for s in selected]) | posted
        for pop in popular_shorts:
            if pop["id"] not in existing_ids:
                selected.append(pop)
                existing_ids.add(pop["id"])
                if len(selected) >= target_count:
                    break

    return selected

def download_short(vid_id):
    url = f"https://www.youtube.com/shorts/{vid_id}"
    raw_path = os.path.join(DOWNLOAD_DIR, f"{vid_id}_raw.webm")
    mp4_path = os.path.join(DOWNLOAD_DIR, f"{vid_id}.mp4")

    if os.path.exists(mp4_path) and os.path.getsize(mp4_path) > 100000:
        return mp4_path

    cmd = [
        YTDLP_BIN,
        "--cookies-from-browser", "chrome",
        "--remote-components", "ejs:github",
        "-f", "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
        "--merge-output-format", "mp4",
        "-o", mp4_path,
        url
    ]
    env = os.environ.copy()
    env["PATH"] = f"/Users/suzaldhiman/bin:/usr/local/bin:{env.get('PATH', '')}"
    cert_proc = subprocess.run([PYTHON_BIN, "-m", "certifi"], capture_output=True, text=True)
    if cert_proc.returncode == 0:
        env["SSL_CERT_FILE"] = cert_proc.stdout.strip()

    res = subprocess.run(cmd, capture_output=True, text=True, env=env)
    if res.returncode != 0 or not os.path.exists(mp4_path):
        print(f"Direct mp4 download failed, trying fallback: {res.stderr}")
        fallback_cmd = [
            YTDLP_BIN,
            "--cookies-from-browser", "chrome",
            "--remote-components", "ejs:github",
            "-o", raw_path,
            url
        ]
        res2 = subprocess.run(fallback_cmd, capture_output=True, text=True, env=env)
        if res2.returncode == 0 and os.path.exists(raw_path):
            ff_cmd = [
                FFMPEG_BIN, "-y", "-i", raw_path,
                "-c:v", "libx264", "-c:a", "aac",
                mp4_path
            ]
            subprocess.run(ff_cmd, capture_output=True)
            if os.path.exists(raw_path):
                os.remove(raw_path)

    return mp4_path if os.path.exists(mp4_path) else None

def upload_to_app(file_path):
    for attempt in range(3):
        cmd = [
            "curl", "-sS", "--max-time", "120",
            "-X", "POST", f"{APP_URL}/api/upload",
            "-F", f"file=@{file_path}"
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        try:
            data = json.loads(res.stdout)
            if data.get("success") and data.get("url"):
                full_url = data["url"]
                if not full_url.startswith("http"):
                    full_url = f"{APP_URL}{full_url}"
                return full_url
        except Exception as e:
            print(f"Upload attempt {attempt+1} failed: {e}, rc={res.returncode}, stderr={res.stderr.strip()}, stdout={res.stdout[:200]}")
    return None

def craft_viral_caption(original_title):
    clean_title = original_title
    for tag in ["#shortsfeed", "#viralshorts", "#shorts", "#viral", "#trending"]:
        clean_title = clean_title.replace(tag, "").replace(tag.upper(), "")
    clean_title = " ".join(clean_title.split()).strip()

    title = f"{clean_title} 🙏✨"
    caption = (
        f"{clean_title} 🙏✨\n\n"
        f"हर हर महादेव! 🔱 कमेंट में 'ॐ नमः शिवाय' ज़रूर लिखें। 🌸\n\n"
        f"#DailyTantraMantra #DharamSathi #TantraMantra #Jyotish #Astrology #Rashifal "
        f"#SanatanDharma #Bhakti #SpiritualReels #TrendingReels #Viral"
    )
    return title, caption

def schedule_reel(title, caption, video_url, scheduled_at_iso=None):
    payload = {
        "action": "schedule",
        "publishNow": False if scheduled_at_iso else True,
        "email": USER_EMAIL,
        "targetMode": "social_only",
        "targetPageIds": TARGET_PAGE_IDS,
        "posts": [
            {
                "postType": "video",
                "title": title[:100],
                "message": caption,
                "mediaUrl": video_url,
                "scheduledAt": scheduled_at_iso
            }
        ]
    }

    req = urllib.request.Request(
        f"{APP_URL}/api/mcp",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-mcp-secret": MCP_SECRET
        },
        method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            res_body = response.read().decode("utf-8")
            data = json.loads(res_body)
            return data
    except Exception as e:
        print(f"Failed to schedule via MCP: {e}")
        return None

def compute_4_slots(base_offset_minutes=24, existing_scheduled_dts=None):
    import random
    if existing_scheduled_dts is None:
        existing_scheduled_dts = []

    tz = zoneinfo.ZoneInfo("Asia/Kolkata")
    now = datetime.now(tz)
    today = now.date()

    # 4 daily windows: ~5:40 AM, ~11:40 AM, ~4:40 PM, ~8:40 PM IST
    slot_hours = [5, 11, 16, 20]
    candidate_slots = []
    for day_offset in range(2):
        d = today + timedelta(days=day_offset)
        for h in slot_hours:
            jitter = random.randint(1, 5)
            slot_dt = datetime(d.year, d.month, d.day, h, 15, tzinfo=tz) + timedelta(minutes=base_offset_minutes + jitter)
            if slot_dt > now + timedelta(minutes=5):
                candidate_slots.append(slot_dt)

    # Next 4 upcoming daily windows
    next_4_windows = candidate_slots[:4]
    open_slots = []
    for slot_dt in next_4_windows:
        if any(abs((slot_dt - ex).total_seconds()) < 5400 for ex in existing_scheduled_dts):
            continue
        open_slots.append(slot_dt)

    return open_slots

def main():
    target_reels = 4
    existing_dts = get_existing_scheduled_dts()
    open_slots = compute_4_slots(existing_scheduled_dts=existing_dts)
    if not open_slots:
        print("All 4 upcoming daily slots for Daily तंत्र मंत्र & Dharam Sathi are already scheduled.")
        return

    print(f"Found {len(open_slots)} open slot(s) out of {target_reels} daily slots.")
    candidates = get_candidate_shorts(target_count=len(open_slots) + 6)
    if not candidates:
        print("No shorts available to process.")
        return

    slot_idx = 0
    for idx, item in enumerate(candidates):
        if slot_idx >= len(open_slots):
            break

        vid_id = item["id"]
        orig_title = item["title"]
        slot_dt = open_slots[slot_idx]
        slot_iso = slot_dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

        print(f"\nProcessing candidate [{idx+1}/{len(candidates)}] for slot [{slot_idx+1}/{len(open_slots)}]: {vid_id} - {orig_title}")
        mp4_file = download_short(vid_id)
        if not mp4_file:
            print(f"Failed to download {vid_id}")
            continue

        print(f"Uploading to App server...")
        media_url = upload_to_app(mp4_file)
        if not media_url:
            print(f"Failed to upload media for {vid_id}")
            continue

        title, caption = craft_viral_caption(orig_title)
        print(f"Scheduling for Daily तंत्र मंत्र & Dharam Sathi: {slot_dt.strftime('%d %b %I:%M %p IST')} (UTC: {slot_iso})...")
        res = schedule_reel(title, caption, media_url, slot_iso)
        print(f"Scheduled response: {res}")

        if res and res.get("success"):
            save_posted_id(vid_id)
            print(f"Successfully recorded {vid_id}")
            slot_idx += 1

if __name__ == "__main__":
    main()
