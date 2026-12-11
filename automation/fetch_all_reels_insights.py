import urllib.request
import urllib.parse
import json
import datetime

USER_EMAIL = 'suzaldhiman@gmail.com'
SYNC_URL = f'https://game.khabarmonkey.com/api/user/sync?email={USER_EMAIL}'

TARGET_PAGES = [
    {
        'id': 'pg_fb_101491389354381_9',
        'fb_id': '101491389354381',
        'name': 'Cricket Hunt',
        'yt_source': '@abcricinfo_fanpage / @Crickettrendingnews-9'
    },
    {
        'id': 'pg_fb_107100835368102_1',
        'fb_id': '107100835368102',
        'name': 'Super Cricket',
        'yt_source': '@souravcricketshorts-h7y'
    },
    {
        'id': 'pg_fb_104702002258629_2',
        'fb_id': '104702002258629',
        'name': 'Cricket Masti',
        'yt_source': '@stumpsidetalks72'
    },
    {
        'id': 'pg_fb_1325764087287748_0',
        'fb_id': '1325764087287748',
        'name': 'Daily तंत्र मंत्र',
        'yt_source': '@Podtak30'
    },
    {
        'id': 'pg_fb_103691892593593_8',
        'fb_id': '103691892593593',
        'name': 'Dharam Sathi',
        'yt_source': '@Podtak30'
    },
    {
        'id': 'pg_fb_107592008998341_5',
        'fb_id': '107592008998341',
        'name': 'स्वास्थ्य Life',
        'yt_source': '@globallifesaniya'
    }
]

def fetch_json(url):
    req = urllib.request.Request(url)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        err = e.read().decode('utf-8')
        try:
            return {'error': json.loads(err)}
        except:
            return {'error': err}
    except Exception as e:
        return {'error': str(e)}

def format_ist(utc_str):
    if not utc_str:
        return 'N/A'
    try:
        # e.g. 2026-11-25T11:00:42+0000 or 2026-11-25T11:00:42Z
        cleaned = utc_str.replace('+0000', 'Z')
        if cleaned.endswith('Z'):
            dt = datetime.datetime.fromisoformat(cleaned[:-1] + '+00:00')
        else:
            dt = datetime.datetime.fromisoformat(cleaned)
        # convert to IST (+5:30)
        ist = dt.astimezone(datetime.timezone(datetime.timedelta(hours=5, minutes=30)))
        return ist.strftime('%d %b %Y, %I:%M %p IST')
    except:
        return utc_str

def main():
    print("1. Fetching user and page access tokens...")
    sync_data = fetch_json(SYNC_URL).get('data', {})
    pages_list = sync_data.get('pages', [])
    token_map = {}
    for p in pages_list:
        token_map[p['id']] = p.get('accessToken')
        if p.get('pageId'):
            token_map[p['pageId']] = p.get('accessToken')

    db_posts = sync_data.get('posts', [])
    # Map external video IDs to our DB post info if available
    db_video_map = {}
    for p in db_posts:
        for r in (p.get('results') or []):
            ext_id = r.get('externalPostId')
            if ext_id and not ext_id.startswith('retry_'):
                db_video_map[str(ext_id)] = {
                    'post_id': p.get('id'),
                    'title': p.get('title'),
                    'scheduledAt': p.get('scheduledAt'),
                    'publishedAt': r.get('timestamp') or p.get('publishedAt')
                }

    all_results = []

    print("\n2. Querying Meta Graph API for each page's published videos/reels...")
    for pg in TARGET_PAGES:
        pid = pg['id']
        fb_id = pg['fb_id']
        token = token_map.get(pid) or token_map.get(fb_id)
        if not token:
            print(f"No access token found for {pg['name']}")
            continue

        # Get published videos for this page
        v_url = f"https://graph.facebook.com/v19.0/{fb_id}/videos?fields=id,title,description,created_time,views,likes.summary(true),comments.summary(true)&limit=15&access_token={urllib.parse.quote(token)}"
        v_res = fetch_json(v_url)
        videos_data = v_res.get('data', []) if not 'error' in v_res else []

        page_result = {
            'page_name': pg['name'],
            'page_fb_id': fb_id,
            'yt_source': pg['yt_source'],
            'videos': []
        }

        for v in videos_data:
            vid = str(v.get('id'))
            title = v.get('title') or ''
            desc = v.get('description') or ''
            headline = title or (desc.split('\n')[0] if desc else 'Untitled Reel')
            
            created_utc = v.get('created_time')
            created_ist = format_ist(created_utc)
            base_views = v.get('views', 0)
            likes = v.get('likes', {}).get('summary', {}).get('total_count', 0)
            comments = v.get('comments', {}).get('summary', {}).get('total_count', 0)

            # Fetch insights for this specific video
            ins_url = f"https://graph.facebook.com/v19.0/{vid}/video_insights?access_token={urllib.parse.quote(token)}"
            ins_res = fetch_json(ins_url)
            
            plays = base_views
            replays = 0
            watch_time_sec = 0
            avg_watch_time_sec = 0

            if 'data' in ins_res:
                for metric in ins_res['data']:
                    mname = metric.get('name')
                    val = metric.get('values', [{}])[0].get('value', 0)
                    if mname in ('blue_reels_play_count', 'fb_reels_total_plays') and val > plays:
                        plays = val
                    elif mname == 'fb_reels_replay_count':
                        replays = val
                    elif mname == 'post_video_view_time':
                        watch_time_sec = round(val / 1000, 1)
                    elif mname == 'post_video_avg_time_watched':
                        avg_watch_time_sec = round(val / 1000, 1)

            db_info = db_video_map.get(vid, {})

            page_result['videos'].append({
                'video_id': vid,
                'headline': headline,
                'created_ist': created_ist,
                'views': plays,
                'replays': replays,
                'likes': likes,
                'comments': comments,
                'avg_watch_time_sec': avg_watch_time_sec,
                'watch_time_sec': watch_time_sec,
                'link': f"https://www.facebook.com/reel/{vid}",
                'from_db_title': db_info.get('title')
            })

        all_results.append(page_result)

    with open('/Users/suzaldhiman/Desktop/own work/social-auto-poster-app/automation/all_reels_insights.json', 'w') as f:
        json.dump(all_results, f, indent=2, ensure_ascii=False)

    print("\n=== SUMMARY OF FETCHED REELS INSIGHTS ===")
    for pr in all_results:
        print(f"\n==========================================")
        print(f"📊 PAGE: {pr['page_name']} ({pr['yt_source']})")
        print(f"==========================================")
        if not pr['videos']:
            print("No published reels found on this page yet.")
        for idx, v in enumerate(pr['videos'], 1):
            print(f"[{idx}] {v['headline'][:55]}")
            print(f"    📅 Posted: {v['created_ist']}")
            print(f"    👀 Plays / Views: {v['views']} (Replays: {v['replays']})")
            print(f"    ❤️ Likes: {v['likes']} | 💬 Comments: {v['comments']}")
            print(f"    ⏱️ Avg Watch: {v['avg_watch_time_sec']}s | Total Watch: {v['watch_time_sec']}s")
            print(f"    🔗 {v['link']}")

if __name__ == '__main__':
    main()
