import urllib.request
import urllib.parse
import json
import sys

USER_EMAIL = 'suzaldhiman@gmail.com'
SYNC_URL = f'https://game.khabarmonkey.com/api/user/sync?email={USER_EMAIL}'

TARGET_PAGE_IDS = [
    'pg_fb_101491389354381_9',    # Cricket Hunt
    'pg_fb_107100835368102_1',    # Super Cricket
    'pg_fb_104702002258629_2',    # Cricket Masti
    'pg_fb_1325764087287748_0',   # Daily तंत्र मंत्र
    'pg_fb_103691892593593_8',    # Dharam Sathi
    'pg_fb_107592008998341_5',    # स्वास्थ्य Life
]

def get_user_data():
    req = urllib.request.Request(SYNC_URL)
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read().decode('utf-8'))['data']

def fetch_graph_object(obj_id, access_token, fields):
    url = f"https://graph.facebook.com/v19.0/{obj_id}?fields={urllib.parse.quote(fields)}&access_token={urllib.parse.quote(access_token)}"
    req = urllib.request.Request(url)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        err_msg = e.read().decode('utf-8')
        return {"error": err_msg, "code": e.code}
    except Exception as e:
        return {"error": str(e)}

def main():
    print("Fetching user data...")
    data = get_user_data()
    pages_map = {p['id']: p for p in data.get('pages', [])}
    posts = data.get('posts', [])

    print(f"Total posts: {len(posts)}")

    # Collect published video reels that targeted our pages
    reels_by_page = {pid: [] for pid in TARGET_PAGE_IDS}

    for p in posts:
        # Check if it was published
        results = p.get('results') or []
        for r in results:
            page_id = r.get('pageId')
            ext_id = r.get('externalPostId')
            if page_id in TARGET_PAGE_IDS and r.get('status') == 'success' and ext_id:
                # Check if it's a video reel (postType == 'video' or p has video/media)
                # or ext_id is a video ID (usually 15-16 digits without underscore, or has video in postType)
                reels_by_page[page_id].append({
                    'post_title': p.get('title') or p.get('message', '')[:60],
                    'published_at': r.get('timestamp') or p.get('publishedAt'),
                    'external_post_id': ext_id,
                    'post_url': r.get('postUrl') or f"https://facebook.com/{ext_id}",
                    'post_type': p.get('postType', 'unknown')
                })

    for pid in TARGET_PAGE_IDS:
        page_info = pages_map.get(pid, {})
        page_name = page_info.get('name', pid)
        token = page_info.get('accessToken', '')
        actual_page_fb_id = page_info.get('pageId', '')
        print(f"\n=======================================================")
        print(f"PAGE: {page_name} (ID: {actual_page_fb_id})")
        print(f"=======================================================")
        
        reels = reels_by_page[pid]
        print(f"Found {len(reels)} published reel/video items in DB records.")
        
        if not reels:
            # Let's also check Facebook Page's published videos directly from Graph API
            print("Querying recent published videos directly from Page feed on Facebook...")
            page_videos_res = fetch_graph_object(
                actual_page_fb_id, 
                token, 
                "videos{id,description,created_time,views,likes.summary(true),comments.summary(true),permalink_url}"
            )
            if "videos" in page_videos_res:
                v_list = page_videos_res["videos"].get("data", [])
                print(f"Found {len(v_list)} recent videos directly from Facebook Graph API:")
                for v in v_list[:10]:
                    print(f" - ID: {v.get('id')}")
                    print(f"   Title/Desc: {v.get('description', '')[:70]}")
                    print(f"   Created: {v.get('created_time')}")
                    print(f"   Views: {v.get('views', 'N/A')}")
                    print(f"   Likes: {v.get('likes', {}).get('summary', {}).get('total_count', 0)}")
                    print(f"   Comments: {v.get('comments', {}).get('summary', {}).get('total_count', 0)}")
                    print(f"   URL: https://facebook.com/{v.get('id')}")
            else:
                print("Could not fetch page videos directly:", page_videos_res)
            continue

        for r in reels:
            ext_id = r['external_post_id']
            # Fetch insights for this video or post
            # Graph API video fields: id,title,description,views,likes.summary(true),comments.summary(true)
            # Insights metric: post_video_views, post_impressions_unique
            video_data = fetch_graph_object(
                ext_id,
                token,
                "id,title,description,created_time,views,likes.summary(true),comments.summary(true),insights.metric(total_video_views,post_video_views,post_impressions_unique)"
            )
            
            # If error querying as video, try as standard post
            if "error" in video_data:
                video_data = fetch_graph_object(
                    ext_id,
                    token,
                    "id,message,created_time,shares,reactions.summary(true),comments.summary(true),insights.metric(post_impressions_unique,post_engaged_users)"
                )
            
            print(f"\n--- Video / Reel: {r['post_title'][:60]} ---")
            print(f"Post ID: {ext_id}")
            print(f"Published Time: {r['published_at']}")
            print(f"Link: {r['post_url']}")
            
            if "error" in video_data:
                print(f"Graph API Error: {video_data.get('error')}")
            else:
                views = video_data.get('views')
                likes = video_data.get('likes', {}).get('summary', {}).get('total_count')
                if likes is None:
                    likes = video_data.get('reactions', {}).get('summary', {}).get('total_count', 0)
                comments = video_data.get('comments', {}).get('summary', {}).get('total_count', 0)
                
                # Check insights metrics if any
                insights_views = None
                reach = None
                if 'insights' in video_data and 'data' in video_data['insights']:
                    for m in video_data['insights']['data']:
                        m_name = m.get('name')
                        m_val = m.get('values', [{}])[0].get('value', 0)
                        if m_name in ('total_video_views', 'post_video_views'):
                            insights_views = m_val
                        elif m_name in ('post_impressions_unique',):
                            reach = m_val
                
                final_views = views if views is not None else insights_views
                print(f"Views: {final_views if final_views is not None else '0 (or updating)'}")
                print(f"Reach / Unique Impressions: {reach if reach is not None else 'N/A'}")
                print(f"Likes / Reactions: {likes}")
                print(f"Comments: {comments}")

if __name__ == '__main__':
    main()
