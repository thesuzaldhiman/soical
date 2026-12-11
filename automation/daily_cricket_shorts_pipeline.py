import os
import sys
import json
import subprocess
import urllib.request
import urllib.parse
from datetime import datetime, timezone, timedelta
import zoneinfo

WORKSPACE_DIR = "/Users/suzaldhiman/Desktop/own work"
DOWNLOAD_DIR = os.path.join(WORKSPACE_DIR, "downloads", "cricket_shorts")
TRACKING_FILE = os.path.join(WORKSPACE_DIR, "social-auto-poster-app", "automation", "posted_cricket_shorts.json")

# Channels to monitor
CHANNELS = [
    "https://www.youtube.com/@abcricinfo_fanpage/shorts",
    "https://www.youtube.com/@Crickettrendingnews-9/shorts"
]

APP_URL = "https://game.khabarmonkey.com"
MCP_SECRET = "sap_mcp_live_secret_99x8a7b6c5d4e3"
USER_EMAIL = "suzaldhiman@gmail.com"
TARGET_PAGE_ID = "pg_fb_101491389354381_9"  # Cricket Hunt

YTDLP_BIN = "/Users/suzaldhiman/Desktop/own work/neonclipping/.venv/bin/yt-dlp"
PYTHON_BIN = "/Users/suzaldhiman/Desktop/own work/neonclipping/.venv/bin/python"
FFMPEG_BIN = "/Users/suzaldhiman/bin/ffmpeg"

os.makedirs(DOWNLOAD_DIR, exist_ok=True)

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
    try:
        req = urllib.request.Request(f"{APP_URL}/api/user/sync?email={USER_EMAIL}")
        with urllib.request.urlopen(req, timeout=10) as resp:
            db_data = json.loads(resp.read().decode("utf-8")).get("data", {})
            for p in db_data.get("posts", []):
                media_url = p.get("mediaUrl") or ""
                if media_url:
                    base = os.path.basename(media_url)
                    vid = base.split("_")[0]
                    if len(vid) == 11:
                        posted.add(vid)
    except Exception:
        pass

    return posted

def save_posted_id(vid_id):
    current = get_posted_ids()
    current.add(vid_id)
    with open(TRACKING_FILE, "w") as f:
        json.dump({"posted_ids": list(current)}, f, indent=2)

def fetch_shorts_list(url, limit=25):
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
    print(f"Already posted {len(posted)} cricket shorts previously.")

    all_latest = []
    for ch_url in CHANNELS:
        ch_name = ch_url.split("@")[-1].split("/")[0]
        print(f"Scanning channel: @{ch_name}...")
        shorts = fetch_shorts_list(ch_url, limit=15)
        for s in shorts:
            s["channel"] = ch_name
        all_latest.extend(shorts)

    candidates = [s for s in all_latest if s["id"] not in posted]
    print(f"Found total {len(candidates)} unposted shorts across monitored channels.")

    selected = candidates[:target_count]

    if len(selected) < target_count:
        needed = target_count - len(selected)
        print(f"Need {needed} more shorts. Scanning popular library fallback...")
        existing_ids = set([s["id"] for s in selected]) | posted
        
        for ch_url in CHANNELS:
            popular_url = f"{ch_url}?view=0&sort=p"
            pop_shorts = fetch_shorts_list(popular_url, limit=25)
            for pop in pop_shorts:
                if pop["id"] not in existing_ids:
                    pop["channel"] = ch_url.split("@")[-1].split("/")[0]
                    selected.append(pop)
                    existing_ids.add(pop["id"])
                    if len(selected) >= target_count:
                        break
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
    cmd = [
        "curl", "-s", "-X", "POST", f"{APP_URL}/api/upload",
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
        print(f"Error parsing upload response: {e}, stdout: {res.stdout}")
    return None

def craft_viral_caption(original_title):
    clean_title = original_title
    for tag in ["#shorts", "#cricket", "#viral", "#trending", "#indvsnz", "#indvspak", "#shortsfeed", "#viralshorts", "#bgt", "#test"]:
        clean_title = clean_title.replace(tag, "").replace(tag.upper(), "")
    clean_title = " ".join(clean_title.split()).strip()

    title = f"{clean_title} 🏏🔥"
    caption = (
        f"{clean_title} 🏏🔥\n\n"
        f"Aapki is par kya raye hai? Comment karke zaroor batayein! 👇\n\n"
        f"#Cricket #CricketNews #TeamIndia #CricketShorts #CricketReels "
        f"#ViralCricket #CricketHunt #IndianCricket #ReelsIndia #Explore"
    )
    return title, caption

def schedule_reel(title, caption, video_url, scheduled_at_iso=None):
    payload = {
        "action": "schedule",
        "publishNow": False if scheduled_at_iso else True,
        "email": USER_EMAIL,
        "targetMode": "social_only",
        "targetPageIds": [TARGET_PAGE_ID],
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

def compute_3_slots(base_offset_minutes=0):
    import random
    tz = zoneinfo.ZoneInfo("Asia/Kolkata")
    now = datetime.now(tz)
    today = now.date()
    tomorrow = today + timedelta(days=1)

    # 1 to 5 min random daily jitter so posts never go out at the exact same minute
    j1 = random.randint(1, 5)
    j2 = random.randint(1, 5)
    j3 = random.randint(1, 5)

    # Window 1: Morning (05:00 - 06:00 AM)
    morning_slot = datetime(tomorrow.year, tomorrow.month, tomorrow.day, 5, 15, tzinfo=tz) + timedelta(minutes=base_offset_minutes + j1)

    # Window 2: Afternoon (11:00 - 12:00 PM)
    afternoon_base = datetime(today.year, today.month, today.day, 11, 15, tzinfo=tz) + timedelta(minutes=base_offset_minutes + j2)
    if now < afternoon_base:
        afternoon_slot = afternoon_base
    else:
        afternoon_slot = datetime(tomorrow.year, tomorrow.month, tomorrow.day, 11, 15, tzinfo=tz) + timedelta(minutes=base_offset_minutes + j2)

    # Window 3: Evening (04:00 - 05:00 PM)
    evening_base = datetime(today.year, today.month, today.day, 16, 15, tzinfo=tz) + timedelta(minutes=base_offset_minutes + j3)
    if now < evening_base:
        evening_slot = evening_base
    else:
        evening_slot = datetime(tomorrow.year, tomorrow.month, tomorrow.day, 16, 15, tzinfo=tz) + timedelta(minutes=base_offset_minutes + j3)

    slots = [morning_slot, afternoon_slot, evening_slot]
    slots.sort()
    return slots
def main():
    print("[DISABLED] Cricket Hunt video pipeline is disabled per user request.")
    return
    to_process = get_candidate_shorts(target_count=3)
    if not to_process:
        print("No new or fallback shorts available to process.")
        return

    slots = compute_3_slots()

    for idx, item in enumerate(to_process):
        vid_id = item["id"]
        orig_title = item["title"]
        channel = item.get("channel", "cricket")
        slot_dt = slots[idx]
        slot_iso = slot_dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

        print(f"\nProcessing [{idx+1}/{len(to_process)}] from @{channel}: {vid_id} - {orig_title}")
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
        print(f"Scheduling for: {slot_dt.strftime('%d %b %I:%M %p IST')} (UTC: {slot_iso})...")
        res = schedule_reel(title, caption, media_url, slot_iso)
        print(f"Scheduled response: {res}")

        if res and res.get("success"):
            save_posted_id(vid_id)
            print(f"Successfully recorded {vid_id}")

if __name__ == "__main__":
    main()
