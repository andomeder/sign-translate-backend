import os
from flask import Flask, jsonify
from flask_cors import CORS
import google.generativeai as genai
import json
import pickle
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor, as_completed
import subprocess

try:
    genai.configure(api_key=os.environ["GEMINI_API_KEY"])
    # model = genai.GenerativeModel('gemini-2.0-flash-exp')
    model = None
except KeyError:
    print("⚠️  WARNING: GEMINI_API_KEY not set. Summaries will be disabled.")
    model = None

app = Flask(__name__)
CORS(app)

# CACHING SETUP
CACHE_DIR = Path("transcript_cache")
CACHE_DIR.mkdir(exist_ok=True)

def get_cached_transcript(video_id):
    cache_file = CACHE_DIR / f"{video_id}.pkl"
    if cache_file.exists():
        print(f"✓✓✓ CACHE HIT for {video_id} ✓✓✓")
        with open(cache_file, 'rb') as f:
            return pickle.load(f)
    return None

def cache_transcript(video_id, processed_data):
    cache_file = CACHE_DIR / f"{video_id}.pkl"
    with open(cache_file, 'wb') as f:
        pickle.dump(processed_data, f)
    print(f"💾 Cached {len(processed_data)} chunks for {video_id}")

# PROVIDER 1: youtube-transcript-api
def fetch_with_youtube_transcript_api(video_id):
    """Fast and actually working"""
    print(f"  [Provider 1] youtube-transcript-api starting...")
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
        api = YouTubeTranscriptApi()
        transcript = api.fetch(video_id)
        result = [{"start": item.start, "text": item.text} for item in transcript]
        print(f"  [Provider 1] ✅ SUCCESS - Got {len(result)} segments")
        return result
    except Exception as e:
        print(f"  [Provider 1] ❌ Failed: {e}")
        return None

# PROVIDER 2: yt-dlp (backup)
def fetch_with_ytdlp(video_id):
    """Slower but reliable backup"""
    print(f"  [Provider 2] yt-dlp starting...")
    try:
        result = subprocess.run([
            'yt-dlp',
            '--skip-download',
            '--write-auto-sub',
            '--sub-lang', 'en',
            '--sub-format', 'json3',
            '--output', f'temp_{video_id}',
            f'https://www.youtube.com/watch?v={video_id}'
        ], capture_output=True, text=True, timeout=30)
        
        json_file = None
        for f in Path('.').glob(f'temp_{video_id}*.json3'):
            json_file = f
            break
        
        if not json_file or not json_file.exists():
            print(f"  [Provider 2] ❌ No subtitle file found")
            return None
        
        with open(json_file, 'r') as f:
            data = json.load(f)
        
        transcript = []
        for event in data.get('events', []):
            if 'segs' in event:
                text = ''.join(seg.get('utf8', '') for seg in event['segs'])
                if text.strip():
                    transcript.append({
                        "start": event.get('tStartMs', 0) / 1000,
                        "text": text.strip()
                    })
        
        json_file.unlink()
        print(f"  [Provider 2] ✅ SUCCESS - Got {len(transcript)} segments")
        return transcript
        
    except Exception as e:
        print(f"  [Provider 2] ❌ Failed: {e}")
        return None

# Simple Chunking (No AI)
def simple_chunk_transcript(transcript_data):
    """Fast, reliable chunking"""
    print(f"  [Chunking] Creating {len(transcript_data)} segments into chunks...")
    chunks = []
    current_chunk = []
    current_start = transcript_data[0]["start"]
    
    for item in transcript_data:
        current_chunk.append(item["text"])
        
        # Chunk every 3 sentences or 8 seconds
        if len(current_chunk) >= 3 or (item["start"] - current_start) > 8:
            chunks.append({
                "timestamp": int(current_start),
                "text": " ".join(current_chunk)
            })
            current_chunk = []
            if item != transcript_data[-1]:  # Don't update if last item
                current_start = item["start"]
    
    if current_chunk:
        chunks.append({
            "timestamp": int(current_start),
            "text": " ".join(current_chunk)
        })
    
    print(f"  [Chunking] ✅ Created {len(chunks)} chunks")
    return chunks

# Gemini Processing(optional)
def process_with_gemini(transcript_data):
    """Try Gemini, fallback to simple if it fails"""
    if not model:
        print("  [Gemini] Skipped (no API key)")
        return simple_chunk_transcript(transcript_data)
    
    print(f"  [Gemini] Sending {len(transcript_data)} segments to AI...")
    try:
        # Limit to first 150 segments to avoid timeouts
        limited = transcript_data[:150]
        full_text = "\n".join([f"({int(item['start'])}s) {item['text']}" for item in limited])
        
        prompt = f"""Convert to sign-language chunks:
- Combine 2-4 sentences
- Under 20 words each
- Simple language
- Output ONLY JSON: [{{"timestamp": 0, "text": "..."}}, ...]

Transcript:
{full_text}"""
        
        response = model.generate_content(prompt)
        response_text = response.text.strip()
        
        # Clean markdown
        if '```' in response_text:
            parts = response_text.split('```')
            for part in parts:
                if part.strip().startswith('json') or part.strip().startswith('['):
                    response_text = part.replace('json', '').strip()
                    break
        
        parsed = json.loads(response_text)
        print(f"  [Gemini] ✅ Generated {len(parsed)} chunks")
        return parsed
        
    except Exception as e:
        print(f"  [Gemini] ❌ Failed: {e}")
        print(f"  [Gemini] Falling back to simple chunking")
        return simple_chunk_transcript(transcript_data)

# Main Orcheestration
def fetch_transcript_with_fallbacks(video_id):
    """Try providers sequentially (faster than parallel for this case)"""
    print(f"\n🔄 Fetching transcript...")
    
    # Try Provider 1 first
    transcript_data = fetch_with_youtube_transcript_api(video_id)
    
    # Try yt-dlp if failed
    if not transcript_data:
        print("  Trying backup provider...")
        transcript_data = fetch_with_ytdlp(video_id)
    
    if not transcript_data:
        raise Exception("All transcript providers failed")
    
    print(f"\n✅ Got transcript with {len(transcript_data)} segments")
    
    # Process
    chunks = process_with_gemini(transcript_data)
    
    return chunks

# MAIN ROUTE
@app.route('/get_transcript/<video_id>')
def get_transcript_route(video_id):
    print(f"\n{'='*60}")
    print(f"📥 REQUEST: {video_id}")
    print(f"{'='*60}")
    
    # Check Cache First
    cached = get_cached_transcript(video_id)
    if cached:
        print(f"{'='*60}\n")
        return jsonify(cached)
    
    try:
        chunks = fetch_transcript_with_fallbacks(video_id)
        
        # CACHE IT
        cache_transcript(video_id, chunks)
        
        print(f"✅ SUCCESS - Returning {len(chunks)} chunks")
        print(f"{'='*60}\n")
        return jsonify(chunks)
        
    except Exception as e:
        print(f"❌ FATAL ERROR: {e}")
        print(f"{'='*60}\n")
        return jsonify({"error": str(e)}), 500

if __name__ == '__main__':
    print("\n" + "="*60)
    print("🚀 HCI Accessibility Backend v2")
    print("="*60)
    print("Ready to cache transcripts!")
    print("="*60 + "\n")
    app.run(host='127.0.0.1', port=5000, debug=False)
