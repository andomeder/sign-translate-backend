// ==UserScript==
// @name         Daystar HCI - YouTube Accessibility Hub (V3.3 - I'll die if there's any new versions before demo lol)
// @namespace    http://tampermonkey.net/
// @version      3.3
// @description  Live demo version with smart loading states
// @author       Group: OBINO WILLIAM, OMONDI EMMANUEL, MWASI HARRIS
// @match        https://www.youtube.com/watch*
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @run-at       document-idle
// ==/UserScript==

(function() {
    'use strict';

    const SIGN_MT_URL = 'http://localhost:4200/';
    const BACKEND_URL = 'http://127.0.0.1:5000/';

    console.log("🚀 HCI SCRIPT V3.3: Initializing...");

    let playbackQueue = [];
    let currentQueueIndex = 0;
    let signMtFrame;
    let ytPlayer;
    let processingStartTime;

    waitForElement('#movie_player', (player) => {
        ytPlayer = player;
        console.log("✓ Player found. Injecting UI.");
        injectUI();
        signMtFrame = document.getElementById('sign-mt-frame');

        const processButton = document.getElementById('hci-process-button');
        processButton.addEventListener('click', () => {
             processButton.innerText = '⏳ Processing...';
             processButton.disabled = true;
             processingStartTime = Date.now();
             preProcessAndSetupPlayback(3);
        });
    });

    function preProcessAndSetupPlayback(retriesLeft) {
        if (ytPlayer.getPlayerState() === 1) ytPlayer.pauseVideo();

        const videoId = new URLSearchParams(window.location.search).get('v');
        console.log(`📥 Requesting transcript for: ${videoId}`);

        updateSignMtFrame("🔄 Fetching transcript...\n\nThis may take 30-60 seconds for new videos.\n\nPre-cached videos load instantly!");

        GM_xmlhttpRequest({
            method: "GET",
            url: `${BACKEND_URL}get_transcript/${videoId}`,
            timeout: 120000, // 2 minute timeout
            onload: function(response) {
                const elapsed = ((Date.now() - processingStartTime) / 1000).toFixed(1);

                if (response.status === 200) {
                    try {
                        playbackQueue = JSON.parse(response.responseText);
                        if (!playbackQueue || playbackQueue.length === 0) {
                            throw new Error("Queue is empty.");
                        }

                        console.log(`✅ Loaded ${playbackQueue.length} chunks in ${elapsed}s`);
                        setupPlaybackMonitoring();

                    } catch (e) {
                        handleBackendError("❌ Could not parse response", e, response.responseText, retriesLeft);
                    }
                } else {
                    handleBackendError("❌ Backend error. Check Python console.", null, response.responseText, retriesLeft);
                }
            },
            onerror: (err) => {
                handleBackendError("❌ Connection failed!\n\nIs the Python backend running?", err, null, retriesLeft);
            },
            ontimeout: () => {
                 handleBackendError("⏱️ Request timed out.\n\nVideo may be too long.", null, null, retriesLeft);
            }
        });
    }

    function handleBackendError(message, error, responseText, retriesLeft) {
        console.error(`❌ ${message}`, error || responseText || '');

        if (retriesLeft > 0) {
            console.log(`🔄 Retrying... (${retriesLeft} attempts left)`);
            updateSignMtFrame(`${message}\n\n🔄 Retrying... (${retriesLeft} left)`);
            setTimeout(() => preProcessAndSetupPlayback(retriesLeft - 1), 2000);
        } else {
            updateSignMtFrame(message + "\n\n❌ All retries failed.\n\nClick 'Retry' to try again.");
            const processButton = document.getElementById('hci-process-button');
            processButton.innerText = '🔄 Retry';
            processButton.disabled = false;
        }
    }

    function setupPlaybackMonitoring() {
        ytPlayer.addEventListener('onStateChange', onPlayerStateChange);
        updateSignMtFrame("✅ Ready!\n\nPress ▶️ Play on the video to begin synchronized sign language translation.");

        const processButton = document.getElementById('hci-process-button');
        processButton.innerText = '✅ Ready';
        processButton.style.backgroundColor = '#0f9d58';

        // Auto-play if user wants
        setTimeout(() => {
            if (ytPlayer.getPlayerState() !== 1) {
                updateSignMtFrame("✅ Ready!\n\nPress ▶️ Play to start.\n\n(Waiting for you...)");
            }
        }, 2000);
    }

    function onPlayerStateChange(event) {
        if (event.data === 1) { // Playing
            updateSignMtFrame("🎬 Translation starting...");
            monitorPlayback();
        }
    }

    function monitorPlayback() {
        let isMonitoring = true;
        const checkTime = () => {
            if (!isMonitoring || ytPlayer.getPlayerState() !== 1) return;

            const currentTime = ytPlayer.getCurrentTime();

            if (currentQueueIndex < playbackQueue.length) {
                const nextChunk = playbackQueue[currentQueueIndex];
                if (currentTime >= nextChunk.timestamp) {
                    updateSignMtFrame(nextChunk.text);
                    currentQueueIndex++;
                }
            }

            requestAnimationFrame(checkTime);
        };
        requestAnimationFrame(checkTime);

        ytPlayer.addEventListener('onStateChange', (e) => {
            if (e.data !== 1) isMonitoring = false;
        });
    }

    function updateSignMtFrame(text) {
        if (signMtFrame && signMtFrame.contentWindow) {
            signMtFrame.contentWindow.postMessage({
                type: 'HCI_TRANSLATE',
                text: text
            }, SIGN_MT_URL);
        }
    }

    function injectUI() {
        if (document.getElementById('hci-hub-container')) return;

        const hubContainer = document.createElement('div');
        hubContainer.id = 'hci-hub-container';
        hubContainer.innerHTML = `
            <div id="hci-hub-header">
                <h4>♿ Accessibility Hub</h4>
                <div id="hci-hub-buttons">
                    <button id="hci-toggle-captions" title="Toggle YouTube's native captions">CC</button>
                    <button id="hci-process-button"🚀 Start Sign Translation</button>
                </div>
            </div>
            <iframe id="sign-mt-frame" src="${SIGN_MT_URL}?text=Click 'Start Sign Translation' to begin..."></iframe>`;

        document.body.appendChild(hubContainer);

        GM_addStyle(`
            #hci-hub-container {
                position: fixed; bottom: 20px; right: 20px;
                width: 420px; height: 480px;
                background-color: #fff;
                border: 2px solid #4285f4;
                border-radius: 12px;
                z-index: 9999;
                display: flex; flex-direction: column;
                box-shadow: 0 8px 24px rgba(0,0,0,0.3);
                font-family: 'Segoe UI', Arial, sans-serif;
            }
            #hci-hub-header {
                padding: 14px;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                border-bottom: 1px solid #ddd;
                display: flex; justify-content: space-between; align-items: center;
                border-top-left-radius: 10px; border-top-right-radius: 10px;
                cursor: move;
            }
            #hci-hub-header h4 {
                margin: 0; color: white;
                font-size: 16px; font-weight: 600;
                text-shadow: 0 1px 2px rgba(0,0,0,0.2);
            }
            #hci-hub-buttons button {
                margin-left: 8px; padding: 6px 12px;
                border: none; border-radius: 6px;
                background-color: rgba(255,255,255,0.2);
                color: white;
                cursor: pointer;
                font-weight: 500;
                transition: all 0.2s;
            }
            #hci-hub-buttons button:hover {
                background-color: rgba(255,255,255,0.3);
                transform: translateY(-1px);
            }
            #hci-hub-buttons button#hci-process-button {
                background-color: #4285f4;
                color: white;
            }
            #hci-hub-buttons button:disabled {
                background-color: #aaa;
                cursor: not-allowed;
                transform: none;
            }
            #sign-mt-frame {
                flex-grow: 1; border: none;
                border-bottom-left-radius: 10px;
                border-bottom-right-radius: 10px;
                background: white;
            }
        `);

        document.getElementById('hci-toggle-captions').addEventListener('click', () => {
            const ytCaptionsButton = document.querySelector('.ytp-subtitles-button');
            if (ytCaptionsButton) ytCaptionsButton.click();
        });

        dragElement(hubContainer);
    }

    function waitForElement(selector, callback) {
        const el = document.querySelector(selector);
        if (el) { callback(el); }
        else { setTimeout(() => waitForElement(selector, callback), 500); }
    }

    function dragElement(elmnt) {
        let p1=0,p2=0,p3=0,p4=0;
        const h = document.getElementById("hci-hub-header");
        if(h){h.onmousedown=dmd;}
        function dmd(e){
            e=e||window.event;e.preventDefault();
            p3=e.clientX;p4=e.clientY;
            document.onmouseup=ced;document.onmousemove=ed;
        }
        function ed(e){
            e=e||window.event;e.preventDefault();
            p1=p3-e.clientX;p2=p4-e.clientY;p3=e.clientX;p4=e.clientY;
            elmnt.style.top=(elmnt.offsetTop-p2)+"px";
            elmnt.style.left=(elmnt.offsetLeft-p1)+"px";
        }
        function ced(){
            document.onmouseup=null;document.onmousemove=null;
        }
    }

})();