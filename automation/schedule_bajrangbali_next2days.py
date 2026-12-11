import os
import sys
import re
import json
import random
import subprocess
import urllib.request
from datetime import datetime, timedelta, timezone
import zoneinfo

WORKSPACE_DIR = "/Users/suzaldhiman/Desktop/own work"
TMP_DIR = os.path.join(WORKSPACE_DIR, "downloads", "bajrangbali_temp")
TRACKING_FILE = os.path.join(WORKSPACE_DIR, "social-auto-poster-app", "automation", "posted_bajrangbali_images.json")

APP_URL = "https://game.khabarmonkey.com"
MCP_SECRET = "sap_mcp_live_secret_99x8a7b6c5d4e3"
USER_EMAIL = "suzaldhiman@gmail.com"
TARGET_PAGE_ID = "pg_fb_103740192363298_7" # Bajrang Bali Hanuman

os.makedirs(TMP_DIR, exist_ok=True)

CAPTIONS_MORNING = [
    {
        "title": "॥ ॐ श्री हनुमते नमः ॥ पावन प्रभात दर्शन",
        "message": "॥ ॐ श्री हनुमते नमः ॥ 🙏🚩\n\nपवनपुत्र श्री हनुमान जी महाराज के पावन प्रभात दर्शन!\nहे संकटमोचन, सभी भक्तों के कष्टों को दूर करें और सभी के जीवन में सुख, शांति एवं आरोग्यता प्रदान करें।\n\nकमेंट में 'जय श्री राम' और 'जय बजरंग बली' ज़रूर लिखें। 🌸🙏\n\n#JaiShreeRam #HanumanJi #BajrangBali #SankatMochan #PrabhatDarshan #HanumanChalisa #Bhakti"
    },
    {
        "title": "॥ अतुलितबलधामं हेमशैलाभदेहं ॥ प्रातः कालीन दर्शन",
        "message": "॥ अतुलितबलधामं हेमशैलाभदेहं दनुजवनकृशानुं ज्ञानिनामग्रगण्यम्।\nसकलगुणनिधानं वानराणामधीशं रघुपतिप्रियभक्तं वातजातं नमामि॥ 🙏🚩\n\nप्रभु श्री बजरंग बली जी के दिव्य अलौकिक दर्शन! आपका आज का दिन मंगलमय हो।\n\nकमेंट में 'जय बजरंग बली' लिखें। 🌸🚩\n\n#LordHanuman #BajrangBali #ShreeRam #MorningBhakti #SankatMochan #JaiShreeRam #DailyDarshan"
    },
    {
        "title": "॥ जय जय जय हनुमान गोसाईं, कृपा करहु गुरुदेव की नाईं ॥",
        "message": "॥ जय जय जय हनुमान गोसाईं, कृपा करहु गुरुदेव की नाईं ॥ 🙏🚩\n\nपवनसुत हनुमान जी आप सभी के समस्त विघ्न-बाधाओं का नाश करें और मनोकामनाएं पूर्ण करें।\n\nप्रेम से बोलो - 'सियावर रामचंद्र की जय, पवनसुत हनुमान की जय' 🌸🚩\n\n#BajrangBaliHanuman #JaiHanuman #JaiShreeRam #Pawanputra #BhaktiSadhana #HinduGods"
    },
    {
        "title": "॥ संकट ते हनुमान छुड़ावै, मन क्रम बचन ध्यान जो लावै ॥",
        "message": "॥ संकट ते हनुमान छुड़ावै, मन क्रम बचन ध्यान जो लावै ॥ 🚩🙏\n\nसंकटमोचन हनुमान जी महाराज की असीम कृपा आप और आपके पूरे परिवार पर सदैव बनी रहे। शुभ प्रभात वंदन!\n\nकमेंट बॉक्स में 'ॐ हनुमते नमः' अवश्य लिखें। 🌸🙏\n\n#HanumanJi #Bajrangbali #ShreeRamBhakti #Sankatmochan #SanatanDharma #GoodMorning"
    },
    {
        "title": "॥ राम दूत अतुलित बल धामा, अंजनि-पुत्र पवनसुत नामा ॥",
        "message": "॥ राम दूत अतुलित बल धामा, अंजनि-पुत्र पवनसुत नामा ॥ 🙏🚩\n\nपरम रामभक्त, महावीर बजरंग बली जी के पावन दर्शन। प्रभु आपके जीवन में सदैव साहस और सकारात्मक ऊर्जा भरें।\n\nजय श्री राम! जय वीर हनुमान! 🌸🚩\n\n#LordHanuman #BajrangBali #RamBhaktHanuman #SpiritualMorning #DailyBhakti"
    },
    {
        "title": "॥ सब सुख लहै तुम्हारी सरना, तुम रक्षक काहू को डरना ॥",
        "message": "॥ सब सुख लहै तुम्हारी सरना, तुम रक्षक काहू को डरना ॥ 🙏🚩\n\nमहाबली हनुमान जी की शरण में जो भी आता है, उसके सारे भय और क्लेश समाप्त हो जाते हैं।\n\nकमेंट में 'जय श्री राम' ज़रूर लिखें। 🌸🚩\n\n#JaiShreeRam #HanumanJi #BajrangBali #BhaktiVandana #Sanatan"
    },
    {
        "title": "॥ दुर्गम काज जगत के जेते, सुगम अनुग्रह तुम्हरे तेते ॥",
        "message": "॥ दुर्गम काज जगत के जेते, सुगम अनुग्रह तुम्हरे तेते ॥ 🙏🚩\n\nसंसार का कोई भी कार्य कठिन नहीं जब प्रभु श्री हनुमान जी की कृपा साथ हो। प्रभु आपके सभी कार्यों को सिद्ध करें।\n\nकमेंट में 'जय सियाराम' लिखें। 🌸🚩\n\n#LordHanuman #Bajrangbali #JaiShreeRam #MorningBhakti #HanumanJi"
    },
    {
        "title": "॥ प्रभु चरित्र सुनिबे को रसिया, राम लखन सीता मन बसिया ॥",
        "message": "॥ प्रभु चरित्र सुनिबे को रसिया, राम लखन सीता मन बसिया ॥ 🚩🙏\n\nप्रभु श्री राम के परम प्रिय भक्त संकटमोचन हनुमान जी के प्रातः दर्शन। आपका दिन मंगलमय हो!\n\nकमेंट में 'जय श्री राम' अवश्य लिखें। 🌸🙏\n\n#HanumanJi #BajrangBali #PrabhatDarshan #DailyBhakti #JaiShreeRam"
    }
]

CAPTIONS_EVENING = [
    {
        "title": "॥ संकट कटे मिटे सब पीरा, जो सुमिरै हनुमत बलबीरा ॥ संध्या आरती दर्शन",
        "message": "॥ संकट कटे मिटे सब पीरा, जो सुमिरै हनुमत बलबीरा ॥ 🚩🙏\n\nश्री हनुमान जी महाराज के पावन संध्या आरती दर्शन!\nप्रभु कृपा से आपकी शाम और आने वाली रात्रि मंगलमय व शांत रहे।\n\nकमेंट में 'जय बजरंग बली' लिखें और आरती का पुण्य लाभ प्राप्त करें। 🌸🪔\n\n#SandhyaAarti #HanumanJi #BajrangBali #EveningDarshan #JaiShreeRam #Aarti"
    },
    {
        "title": "॥ ॐ हं हनुमते रुद्रात्मकाय हुं फट् ॥ संध्याकालीन वंदन",
        "message": "॥ ॐ हं हनुमते रुद्रात्मकाय हुं फट् ॥ 🙏🚩\n\nमहावीर श्री बजरंग बली जी के पावन दर्शन! प्रभु आपकी हर प्रकार की नकारात्मकता से रक्षा करें।\n\nकमेंट में 'जय श्री राम' और 'ॐ नमः शिवाय' लिखें। 🌸🪔\n\n#BajrangBali #HanumanJi #EveningBhakti #DivineAura #JaiShreeRam #SankatMochan"
    },
    {
        "title": "॥ भूत पिशाच निकट नहिं आवै, महाबीर जब नाम सुनावै ॥ शुभ संध्या",
        "message": "॥ भूत पिशाच निकट नहिं आवै, महाबीर जब नाम सुनावै ॥ 🙏🚩\n\nप्रभु हनुमान जी के पावन संध्या दर्शन। जिनका रक्षक हनुमान, उनका काल भी कुछ नहीं बिगाड़ सकता।\n\nप्रेम से लिखिए - 'जय बजरंग बली!' 🌸🚩\n\n#Bajrangbali #HanumanJi #Bhakti #SandhyaVandana #JaiShreeRam"
    },
    {
        "title": "॥ नासै रोग हरै सब पीरा, जपत निरंतर हनुमत बीरा ॥ पावन दर्शन",
        "message": "॥ नासै रोग हरै सब पीरा, जपत निरंतर हनुमत बीरा ॥ 🙏🚩\n\nश्री संकटमोचन हनुमान जी महाराज की दिव्य संध्या कृपा। आपके जीवन में सुख-शांति व आरोग्य का वास हो।\n\nकमेंट में 'जय श्री राम' लिखें। 🌸🪔\n\n#HanumanJi #BajrangBali #AartiDarshan #SpiritualEvening #JaiShreeRam"
    }
]

def get_posted_urls():
    if os.path.exists(TRACKING_FILE):
        try:
            with open(TRACKING_FILE, "r") as f:
                data = json.load(f)
                return set(data.get("posted_urls", []))
        except Exception:
            return set()
    return set()

def save_posted_urls(urls):
    current = get_posted_urls()
    for u in urls:
        current.add(u)
    with open(TRACKING_FILE, "w") as f:
        json.dump({"posted_urls": list(current)}, f, indent=2)

def fetch_wallpaper_candidates():
    pages = [
        "https://wallpaperaccess.com/hanuman",
        "https://wallpaperaccess.com/lord-hanuman",
        "https://wallpaperaccess.com/bajrangbali",
        "https://wallpaperaccess.com/panchamukhi-hanuman",
        "https://wallpaperaccess.com/hanuman-ji"
    ]
    headers = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"}
    candidates = []
    seen = set()
    for p in pages:
        try:
            req = urllib.request.Request(p, headers=headers)
            with urllib.request.urlopen(req, timeout=10) as r:
                html = r.read().decode("utf-8")
                matches = re.findall(r"/full/(\d+\.(?:jpg|png|jpeg))", html)
                for m in matches:
                    u = f"https://wallpaperaccess.com/full/{m}"
                    if u not in seen:
                        seen.add(u)
                        candidates.append(u)
        except Exception as e:
            print(f"Error fetching page {p}: {e}")
    return candidates

def download_image(url, filename):
    filepath = os.path.join(TMP_DIR, filename)
    headers = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"}
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            data = r.read()
            with open(filepath, "wb") as f:
                f.write(data)
        if os.path.exists(filepath) and os.path.getsize(filepath) > 10000:
            return filepath
    except Exception as e:
        print(f"Failed to download {url}: {e}")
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
            print(f"Error parsing upload: {e}, stdout: {res.stdout}")
    return None

def schedule_single_post(title, caption, media_url, scheduled_at_iso):
    payload = {
        "action": "schedule",
        "publishNow": False,
        "email": USER_EMAIL,
        "targetMode": "social_only",
        "targetPageIds": [TARGET_PAGE_ID],
        "posts": [
            {
                "postType": "image",
                "title": title[:100],
                "message": caption,
                "mediaUrl": media_url,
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
        print(f"Failed scheduling MCP: {e}")
        return None

def main():
    tz = zoneinfo.ZoneInfo("Asia/Kolkata")
    now = datetime.now(tz)
    today = now.date()

    # Kal (28 Nov 2026): 6 images
    d1 = today + timedelta(days=1)
    kal_slots = [
        {"dt": datetime(d1.year, d1.month, d1.day, 6, 0, tzinfo=tz), "type": "morning"},
        {"dt": datetime(d1.year, d1.month, d1.day, 7, 15, tzinfo=tz), "type": "morning"},
        {"dt": datetime(d1.year, d1.month, d1.day, 8, 30, tzinfo=tz), "type": "morning"},
        {"dt": datetime(d1.year, d1.month, d1.day, 9, 30, tzinfo=tz), "type": "morning"},
        {"dt": datetime(d1.year, d1.month, d1.day, 18, 0, tzinfo=tz), "type": "evening"},
        {"dt": datetime(d1.year, d1.month, d1.day, 19, 30, tzinfo=tz), "type": "evening"}
    ]

    # Parsu (29 Nov 2026): 6 images
    d2 = today + timedelta(days=2)
    parsu_slots = [
        {"dt": datetime(d2.year, d2.month, d2.day, 6, 0, tzinfo=tz), "type": "morning"},
        {"dt": datetime(d2.year, d2.month, d2.day, 7, 15, tzinfo=tz), "type": "morning"},
        {"dt": datetime(d2.year, d2.month, d2.day, 8, 30, tzinfo=tz), "type": "morning"},
        {"dt": datetime(d2.year, d2.month, d2.day, 9, 30, tzinfo=tz), "type": "morning"},
        {"dt": datetime(d2.year, d2.month, d2.day, 18, 0, tzinfo=tz), "type": "evening"},
        {"dt": datetime(d2.year, d2.month, d2.day, 19, 30, tzinfo=tz), "type": "evening"}
    ]

    all_schedule = kal_slots + parsu_slots
    total_needed = len(all_schedule)
    print(f"Total posts to schedule: {total_needed} (6 kal 28 Nov, 6 parsu 29 Nov)")

    posted_urls = get_posted_urls()
    print(f"Already posted {len(posted_urls)} images previously.")

    candidates = fetch_wallpaper_candidates()
    unposted = [c for c in candidates if c not in posted_urls]
    print(f"Fetched {len(candidates)} total wallpapers, {len(unposted)} unposted available.")

    if len(unposted) < total_needed:
        print("Warning: Not enough unposted images, will reuse random past ones if needed.")
        unposted = candidates

    selected_imgs = unposted[:total_needed]

    morning_captions = list(CAPTIONS_MORNING)
    evening_captions = list(CAPTIONS_EVENING)
    random.shuffle(morning_captions)
    random.shuffle(evening_captions)
    m_idx = 0
    e_idx = 0

    success_count = 0
    newly_posted = []

    for idx, item in enumerate(all_schedule):
        slot_dt = item["dt"]
        slot_type = item["type"]
        slot_iso = slot_dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        img_url = selected_imgs[idx]

        if slot_type == "morning":
            cap_data = morning_captions[m_idx % len(morning_captions)]
            m_idx += 1
        else:
            cap_data = evening_captions[e_idx % len(evening_captions)]
            e_idx += 1

        print(f"\n[{idx+1}/{total_needed}] Scheduling for {slot_dt.strftime('%d %b %Y %I:%M %p IST')} (UTC: {slot_iso})...")
        ext = os.path.splitext(img_url.split("?")[0])[1] or ".jpg"
        local_name = f"hanuman_{slot_dt.strftime('%Y%m%d_%H%M%S')}_{idx}{ext}"
        
        local_path = download_image(img_url, local_name)
        if not local_path:
            print(f"Failed to download image {img_url}")
            continue

        uploaded_url = upload_to_app(local_path)
        if not uploaded_url:
            print(f"Failed to upload {local_name}")
            continue

        res = schedule_single_post(cap_data["title"], cap_data["message"], uploaded_url, slot_iso)
        print(f"Response: {res}")
        if res and res.get("success"):
            success_count += 1
            newly_posted.append(img_url)
            try:
                os.remove(local_path)
            except Exception:
                pass

    save_posted_urls(newly_posted)
    print(f"\n=== FINISHED: Successfully scheduled {success_count}/{total_needed} devotional posts! ===")

if __name__ == "__main__":
    main()
