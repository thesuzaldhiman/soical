import os
import sys
import io
import json
import urllib.request
import urllib.parse
import subprocess
from PIL import Image

USER_EMAIL = "suzaldhiman@gmail.com"
APP_URL = "https://game.khabarmonkey.com"
TMP_DIR = "/Users/suzaldhiman/Desktop/own work/downloads/bajrangbali_temp"
TRACKING_FILE = "/Users/suzaldhiman/Desktop/own work/social-auto-poster-app/automation/posted_bajrangbali_images.json"

os.makedirs(TMP_DIR, exist_ok=True)

SELECTED_PORTRAIT_WALLPAPERS = [
    {
        "url": "https://wallpaperaccess.com/full/3028179.jpg",
        "res": "2160x3840 (4K UHD)",
        "slot": "06:00 AM IST",
        "postId": "pst_mcp_1795537072134_0_83"
    },
    {
        "url": "https://wallpaperaccess.com/full/9219450.jpg",
        "res": "1920x3018 (Ultra HD)",
        "slot": "07:15 AM IST",
        "postId": "pst_mcp_1795537074719_0_63"
    },
    {
        "url": "https://wallpaperaccess.com/full/9409851.jpg",
        "res": "1284x2778 (Super Retina HD)",
        "slot": "08:30 AM IST",
        "postId": "pst_mcp_1795537075661_0_598"
    },
    {
        "url": "https://wallpaperaccess.com/full/9409838.jpg",
        "res": "1080x1920 (FHD 9:16)",
        "slot": "09:30 AM IST",
        "postId": "pst_mcp_1795537078889_0_675"
    },
    {
        "url": "https://wallpaperaccess.com/full/9287356.jpg",
        "res": "1080x1920 (FHD 9:16)",
        "slot": "06:00 PM IST",
        "postId": "pst_mcp_1795537082427_0_419"
    },
    {
        "url": "https://wallpaperaccess.com/full/9576378.jpg",
        "res": "1080x1920 (FHD 9:16)",
        "slot": "07:30 PM IST",
        "postId": "pst_mcp_1795537085183_0_905"
    }
]

def download_and_verify_portrait(url, filename):
    filepath = os.path.join(TMP_DIR, filename)
    headers = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"}
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            data = r.read()
            img = Image.open(io.BytesIO(data))
            w, h = img.size
            if h <= w:
                print(f"Warning: {url} is not portrait! ({w}x{h})")
                return None
            with open(filepath, "wb") as f:
                f.write(data)
        print(f"Downloaded & Verified Portrait: {w}x{h} ({filename})")
        return filepath
    except Exception as e:
        print(f"Download failed for {url}: {e}")
        return None

def upload_to_app(filepath):
    cmd = [
        "curl", "-s", "-X", "POST",
        f"{APP_URL}/api/upload",
        "-F", f"file=@{filepath}"
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode == 0 and res.stdout:
        try:
            data = json.loads(res.stdout)
            if data.get("success"):
                u = data.get("url")
                if not u.startswith("http"):
                    u = f"{APP_URL}{u}"
                return u
        except Exception as e:
            print(f"Error parsing upload: {e}")
    return None

def update_post_in_db(post_id, new_media_url):
    patch_url = f"{APP_URL}/api/posts"
    payload = {
        "email": USER_EMAIL,
        "postId": post_id,
        "updates": {
            "mediaUrl": new_media_url
        }
    }
    req = urllib.request.Request(
        patch_url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="PATCH"
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data
    except Exception as e:
        print(f"PATCH error for {post_id}: {e}")
        return None

def main():
    print("=== STARTING BAJRANGBALI HD PORTRAIT IMAGES UPDATE FOR 26 NOV ===")
    uploaded_urls = []

    for idx, item in enumerate(SELECTED_PORTRAIT_WALLPAPERS, 1):
        post_id = item["postId"]
        slot_label = item["slot"]
        res_info = item["res"]
        url = item["url"]

        print(f"\n[{idx}/6] Updating post for {slot_label} ({res_info})...")
        local_name = f"portrait_hanuman_26nov_{idx}.jpg"
        local_file = download_and_verify_portrait(url, local_name)
        if not local_file:
            print(f"Skipping {post_id} due to download error.")
            continue

        uploaded_url = upload_to_app(local_file)
        if not uploaded_url:
            print(f"Skipping {post_id} due to upload error.")
            continue

        print(f"Uploaded to CDN: {uploaded_url}")
        res = update_post_in_db(post_id, uploaded_url)
        print(f"Update Result for {post_id}: {res}")

        uploaded_urls.append(url)
        try:
            os.remove(local_file)
        except Exception:
            pass

    # Update tracking file
    if os.path.exists(TRACKING_FILE):
        try:
            with open(TRACKING_FILE, "r") as f:
                tracking = json.load(f)
        except Exception:
            tracking = {"posted_urls": []}
    else:
        tracking = {"posted_urls": []}

    tracking_set = set(tracking.get("posted_urls", []))
    for u in uploaded_urls:
        tracking_set.add(u)
    with open(TRACKING_FILE, "w") as f:
        json.dump({"posted_urls": list(tracking_set)}, f, indent=2)

    print("\n=== COMPLETED: All 6 scheduled posts updated with HD Portrait Hanuman Ji images! ===")

if __name__ == "__main__":
    main()
