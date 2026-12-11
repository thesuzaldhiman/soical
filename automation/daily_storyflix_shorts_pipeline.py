#!/usr/bin/env python3
"""
Daily Story Flix Shorts Automation Pipeline
- Channel: https://www.youtube.com/@newheightshow/shorts
- Target: Story Flix Facebook Page (pg_fb_1265321683334547_0)
- Sorting: Strictly Most Popular first (sorted descending by view_count)
- Frequency: Daily 2 reels
  Slot 1: Dopahar (11:15 - 11:45 AM IST)
  Slot 2: Shaam (04:15 - 04:45 PM IST)
"""

import os
import sys
import json
import random
import zoneinfo
import urllib.request
import urllib.parse
import subprocess
from datetime import datetime, timedelta

CHANNEL_URL = "https://www.youtube.com/@newheightshow/shorts"
TARGET_PAGE_IDS = ["pg_fb_1265321683334547_0"]  # Story Flix
TRACKING_FILE = "/Users/suzaldhiman/Desktop/own work/social-auto-poster-app/automation/posted_storyflix_shorts.json"
APP_URL = "https://game.khabarmonkey.com"
USER_EMAIL = "suzaldhiman@gmail.com"
MCP_SECRET = "sap_mcp_live_secret_99x8a7b6c5d4e3"

YTDLP_BIN = "/Users/suzaldhiman/Desktop/own work/social-auto-poster-app/bin/yt-dlp"
FFMPEG_BIN = "/Users/suzaldhiman/Desktop/own work/social-auto-poster-app/bin/ffmpeg"
PYTHON_BIN = "/Users/suzaldhiman/Desktop/own work/neonclipping/.venv/bin/python"
DOWNLOAD_DIR = "/Users/suzaldhiman/Desktop/own work/social-auto-poster-app/automation/downloads"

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

def fetch_most_popular_shorts(limit=250):
    """
    Fetches shorts metadata and sorts descending by view_count to get the genuine most popular shorts.
    """
    cmd = [
        YTDLP_BIN,
        "--cookies-from-browser", "chrome",
        "--flat-playlist",
        "--print", "%(id)s|||%(view_count)s|||%(title)s",
        "--playlist-end", str(limit),
        CHANNEL_URL
    ]
    env = os.environ.copy()
    env["PATH"] = f"/Users/suzaldhiman/bin:/usr/local/bin:{env.get('PATH', '')}"
    cert_proc = subprocess.run([PYTHON_BIN, "-m", "certifi"], capture_output=True, text=True)
    if cert_proc.returncode == 0:
        env["SSL_CERT_FILE"] = cert_proc.stdout.strip()

    res = subprocess.run(cmd, capture_output=True, text=True, env=env)
    if res.returncode != 0:
        print(f"Error fetching shorts list: {res.stderr}")
        return []

    shorts = []
    for line in res.stdout.strip().split("\n"):
        if "|||" in line:
            parts = line.split("|||")
            vid = parts[0].strip()
            try:
                views = int(parts[1].strip())
            except Exception:
                views = 0
            title = parts[2].strip() if len(parts) > 2 else ""
            shorts.append({"id": vid, "views": views, "title": title})

    # Sort descending by views: highest views first!
    shorts.sort(key=lambda x: x["views"], reverse=True)
    return shorts

def get_candidate_shorts(target_count=2):
    posted = get_posted_ids()
    print(f"Already posted {len(posted)} Story Flix shorts previously.")

    popular_shorts = fetch_most_popular_shorts(limit=250)
    print(f"Scanned {len(popular_shorts)} shorts from @newheightshow, ranked by popularity.")

    candidates = [s for s in popular_shorts if s["id"] not in posted]
    print(f"Found {len(candidates)} unposted popular shorts available.")

    return candidates[:target_count]

def download_short(vid_id):
    os.makedirs(DOWNLOAD_DIR, exist_ok=True)
    mp4_path = os.path.join(DOWNLOAD_DIR, f"storyflix_{vid_id}.mp4")

    if os.path.exists(mp4_path) and os.path.getsize(mp4_path) > 10000:
        return mp4_path

    url = f"https://www.youtube.com/shorts/{vid_id}"
    
    # 1. Try android client (bypasses SABR and n-challenge JS errors, very fast)
    cmd_android = [
        YTDLP_BIN,
        "--extractor-args", "youtube:player_client=android",
        "-o", mp4_path,
        url
    ]
    env = os.environ.copy()
    env["PATH"] = f"/Users/suzaldhiman/bin:/usr/local/bin:{env.get('PATH', '')}"
    cert_proc = subprocess.run([PYTHON_BIN, "-m", "certifi"], capture_output=True, text=True)
    if cert_proc.returncode == 0:
        env["SSL_CERT_FILE"] = cert_proc.stdout.strip()

    res = subprocess.run(cmd_android, capture_output=True, text=True, env=env)
    if res.returncode == 0 and os.path.exists(mp4_path) and os.path.getsize(mp4_path) > 10000:
        return mp4_path

    # 2. Fallback: web/default client
    cmd_fallback = [
        YTDLP_BIN,
        "--cookies-from-browser", "chrome",
        "-f", "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
        "--merge-output-format", "mp4",
        "-o", mp4_path,
        url
    ]
    res2 = subprocess.run(cmd_fallback, capture_output=True, text=True, env=env)
    return mp4_path if os.path.exists(mp4_path) and os.path.getsize(mp4_path) > 10000 else None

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
    for tag in ["#shorts", "#nfl", "#viral", "#trending", "@nike", "@pepsi", "@youtube", "@amex", "@xfinity"]:
        clean_title = clean_title.replace(tag, "").replace(tag.upper(), "")
    clean_title = " ".join(clean_title.split()).strip()

    title = f"{clean_title} 🎬🔥"
    caption = (
        f"{clean_title} 🎬🔥\n\n"
        f"What are your thoughts on this? Drop a comment below! 👇✨\n\n"
        f"#StoryFlix #NewHeights #JasonKelce #TravisKelce #PodcastClips #ViralReels #Reels #Trending #Explore"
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

def compute_2_slots(base_offset_minutes=22):
    """
    Computes 2 slots per day:
    Slot 1: Afternoon (11:00 AM - 12:00 PM IST)
    Slot 2: Evening (04:00 PM - 05:00 PM IST)
    Adds 1 to 4 minutes daily random jitter.
    """
    tz = zoneinfo.ZoneInfo("Asia/Kolkata")
    now = datetime.now(tz)
    today = now.date()
    tomorrow = today + timedelta(days=1)

    j1 = random.randint(1, 4)
    j2 = random.randint(1, 4)

    # Window 1: Afternoon (11:00 - 12:00 PM)
    afternoon_base = datetime(today.year, today.month, today.day, 11, base_offset_minutes, tzinfo=tz) + timedelta(minutes=j1)
    if now < afternoon_base:
        afternoon_slot = afternoon_base
    else:
        afternoon_slot = datetime(tomorrow.year, tomorrow.month, tomorrow.day, 11, base_offset_minutes, tzinfo=tz) + timedelta(minutes=j1)

    # Window 2: Evening (04:00 - 05:00 PM)
    evening_base = datetime(today.year, today.month, today.day, 16, base_offset_minutes, tzinfo=tz) + timedelta(minutes=j2)
    if now < evening_base:
        evening_slot = evening_base
    else:
        evening_slot = datetime(tomorrow.year, tomorrow.month, tomorrow.day, 16, base_offset_minutes, tzinfo=tz) + timedelta(minutes=j2)

    # Sort slots chronologically
    slots = sorted([afternoon_slot, evening_slot])
    return slots

def main():
    target_count = 2
    publish_now = False

    if "--now" in sys.argv:
        publish_now = True
        target_count = 1

    candidates = get_candidate_shorts(target_count=target_count)
    if not candidates:
        print("No unposted popular shorts found.")
        return

    slots = compute_2_slots(base_offset_minutes=22)

    for idx, item in enumerate(candidates):
        vid_id = item["id"]
        original_title = item["title"]
        views = item.get("views", 0)

        print(f"\nProcessing [{idx+1}/{len(candidates)}]: {vid_id} ({views:,} views) - {original_title}")

        mp4_path = download_short(vid_id)
        if not mp4_path:
            print(f"Failed to download video for {vid_id}")
            continue

        print("Uploading to App server...")
        video_url = upload_to_app(mp4_path)
        if not video_url:
            print(f"Failed to upload {mp4_path}")
            continue

        title, caption = craft_viral_caption(original_title)

        if publish_now:
            scheduled_iso = None
            print("Publishing NOW to Story Flix for live testing...")
        else:
            slot_dt = slots[idx]
            slot_utc = slot_dt.astimezone(zoneinfo.ZoneInfo("UTC"))
            scheduled_iso = slot_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
            print(f"Scheduling for Story Flix: {slot_dt.strftime('%d %b %I:%M %p IST')} (UTC: {scheduled_iso})...")

        res = schedule_reel(title, caption, video_url, scheduled_iso)
        print(f"Scheduled response: {res}")

        if res and res.get("success"):
            save_posted_id(vid_id)
            print(f"Successfully recorded {vid_id}")
        else:
            print(f"Failed scheduling {vid_id}")

        if os.path.exists(mp4_path):
            try:
                os.remove(mp4_path)
            except Exception:
                pass

if __name__ == "__main__":
    main()
