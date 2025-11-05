import requests
import time

DEMO_VIDEOS = [
    'qFMX-L7kVvk',
    'gDR6V5OdnYg',
    '9yanqmc01ck',
    '826O9YGrGCg',
    'dQw4w9WgXcQ',
    'LnnMh2YRJ70',
    '-PQ7G7l4KAk',
    'v0afQ6w3Bjw',
    'iZlDse1-czI',
    'azD69QdEW7E',
]

print("🔥 PRE-CACHING DEMO VIDEOS 🔥\n")

for i, video_id in enumerate(DEMO_VIDEOS, 1):
    print(f"[{i}/{len(DEMO_VIDEOS)}] Processing {video_id}...")
    print("⏳ May take up to 2 minutes (trying multiple providers)...\n")
    
    try:
        response = requests.get(
            f'http://127.0.0.1:5000/get_transcript/{video_id}',
            timeout=180  # 3 minute timeout per video
        )
        
        if response.status_code == 200:
            data = response.json()
            print(f"✅ SUCCESS! Cached {len(data)} chunks")
        else:
            print(f"❌ FAILED: {response.text}")
    
    except requests.exceptions.Timeout:
        print(f"❌ TIMEOUT after 3 minutes")
    except Exception as e:
        print(f"❌ ERROR: {e}")
    
    print("-" * 60 + "\n")
    time.sleep(3)

print("🎉 DONE!")
