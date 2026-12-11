(function () {
  const TARGET_INPUT_RATE = 16000;
  const OUTPUT_RATE = 24000;

  let ws = null;
  let active = false;
  let micStream = null;
  let captureCtx = null;
  let micSource = null;
  let workletNode = null;
  let scriptNode = null;
  let muteGain = null;
  let playbackCtx = null;
  let nextPlayTime = 0;
  let setupDone = false;
  let setupFallbackTimer = null;
  let silenceMonitorTimer = null;
  let sessionMaxTimer = null;
  let lastActivityAt = 0;
  const SILENCE_TIMEOUT_MS = 45000;
  const SESSION_MAX_MS = 180000;
  const activeSources = new Set();
  let callbacks = {};

  function setStatus(status) {
    if (typeof callbacks.onStatus === 'function') callbacks.onStatus(status);
  }

  function floatTo16BitPcm(float32) {
    const out = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  function downsampleBuffer(buffer, inputRate, outputRate) {
    if (inputRate === outputRate) return buffer;
    const ratio = inputRate / outputRate;
    const newLength = Math.max(1, Math.round(buffer.length / ratio));
    const result = new Float32Array(newLength);
    let offsetResult = 0;
    let offsetBuffer = 0;
    while (offsetResult < result.length) {
      const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
      let accum = 0;
      let count = 0;
      for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
        accum += buffer[i];
        count++;
      }
      result[offsetResult] = count > 0 ? accum / count : 0;
      offsetResult++;
      offsetBuffer = nextOffsetBuffer;
    }
    return result;
  }

  function int16ToBase64(int16) {
    const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function base64ToInt16(b64) {
    const binary = atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Int16Array(bytes.buffer);
  }

  function clearPlaybackQueue() {
    activeSources.forEach((src) => {
      try { src.stop(); } catch {}
      try { src.disconnect(); } catch {}
    });
    activeSources.clear();
    nextPlayTime = 0;
  }

  function enqueuePcm24k(base64Data) {
    if (!active || !base64Data) return;
    if (!playbackCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      playbackCtx = new AC({ sampleRate: OUTPUT_RATE });
    }
    if (playbackCtx.state === 'suspended') {
      playbackCtx.resume().catch(() => {});
    }
    const int16 = base64ToInt16(base64Data);
    if (!int16.length) return;
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }
    const buffer = playbackCtx.createBuffer(1, float32.length, OUTPUT_RATE);
    buffer.getChannelData(0).set(float32);

    const src = playbackCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(playbackCtx.destination);

    const now = playbackCtx.currentTime;
    const startAt = Math.max(now + 0.1, nextPlayTime);
    nextPlayTime = startAt + buffer.duration;

    activeSources.add(src);
    setStatus('speaking');
    src.onended = () => {
      activeSources.delete(src);
      if (active && activeSources.size === 0) {
        nextPlayTime = 0;
        setStatus('listening');
      }
    };
    src.start(startAt);
  }

  function sendPcmChunk(float32, inputRate) {
    if (!active || !ws || ws.readyState !== WebSocket.OPEN) return;
    let sumSq = 0;
    for (let i = 0; i < float32.length; i += 4) {
      sumSq += float32[i] * float32[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, Math.ceil(float32.length / 4)));
    if (rms > 0.015) lastActivityAt = Date.now();
    const downsampled = downsampleBuffer(float32, inputRate, TARGET_INPUT_RATE);
    const pcm16 = floatTo16BitPcm(downsampled);
    if (!pcm16.length) return;
    ws.send(JSON.stringify({
      realtimeInput: {
        audio: {
          mimeType: 'audio/pcm;rate=16000',
          data: int16ToBase64(pcm16)
        }
      }
    }));
  }

  async function startMicCapture() {
    if (!active || micStream) return;
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });
    if (!active) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
      return;
    }

    const AC = window.AudioContext || window.webkitAudioContext;
    captureCtx = new AC({ sampleRate: TARGET_INPUT_RATE });
    if (captureCtx.state === 'suspended') {
      await captureCtx.resume().catch(() => {});
    }
    micSource = captureCtx.createMediaStreamSource(micStream);
    muteGain = captureCtx.createGain();
    muteGain.gain.value = 0;

    const actualRate = captureCtx.sampleRate || TARGET_INPUT_RATE;
    const chunkSamples = Math.max(256, Math.round(actualRate * 0.04));

    if (captureCtx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      const workletCode = `
        class SpiciPcmProcessor extends AudioWorkletProcessor {
          constructor() {
            super();
            this._buf = [];
            this._target = ${chunkSamples};
          }
          process(inputs) {
            const input = inputs[0];
            if (input && input[0]) {
              const ch = input[0];
              for (let i = 0; i < ch.length; i++) this._buf.push(ch[i]);
              if (this._buf.length >= this._target) {
                const out = new Float32Array(this._buf);
                this._buf = [];
                this.port.postMessage(out, [out.buffer]);
              }
            }
            return true;
          }
        }
        registerProcessor('spici-pcm-processor', SpiciPcmProcessor);
      `;
      const blobUrl = URL.createObjectURL(new Blob([workletCode], { type: 'application/javascript' }));
      try {
        await captureCtx.audioWorklet.addModule(blobUrl);
        workletNode = new AudioWorkletNode(captureCtx, 'spici-pcm-processor');
        workletNode.port.onmessage = (e) => {
          if (e.data) sendPcmChunk(e.data, actualRate);
        };
        micSource.connect(workletNode);
        workletNode.connect(muteGain);
        muteGain.connect(captureCtx.destination);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    } else {
      scriptNode = captureCtx.createScriptProcessor(1024, 1, 1);
      let pending = [];
      scriptNode.onaudioprocess = (e) => {
        if (!active) return;
        const ch = e.inputBuffer.getChannelData(0);
        for (let i = 0; i < ch.length; i++) pending.push(ch[i]);
        if (pending.length >= chunkSamples) {
          const out = new Float32Array(pending);
          pending = [];
          sendPcmChunk(out, actualRate);
        }
      };
      micSource.connect(scriptNode);
      scriptNode.connect(muteGain);
      muteGain.connect(captureCtx.destination);
    }

    setStatus('listening');
  }

  function cleanupResources() {
    active = false;
    setupDone = false;
    if (setupFallbackTimer) {
      clearTimeout(setupFallbackTimer);
      setupFallbackTimer = null;
    }
    if (silenceMonitorTimer) {
      clearInterval(silenceMonitorTimer);
      silenceMonitorTimer = null;
    }
    if (sessionMaxTimer) {
      clearTimeout(sessionMaxTimer);
      sessionMaxTimer = null;
    }
    clearPlaybackQueue();
    if (workletNode) {
      try { workletNode.port.onmessage = null; workletNode.disconnect(); } catch {}
      workletNode = null;
    }
    if (scriptNode) {
      try { scriptNode.onaudioprocess = null; scriptNode.disconnect(); } catch {}
      scriptNode = null;
    }
    if (micSource) {
      try { micSource.disconnect(); } catch {}
      micSource = null;
    }
    if (muteGain) {
      try { muteGain.disconnect(); } catch {}
      muteGain = null;
    }
    if (micStream) {
      try { micStream.getTracks().forEach((t) => t.stop()); } catch {}
      micStream = null;
    }
    if (captureCtx) {
      try { captureCtx.close(); } catch {}
      captureCtx = null;
    }
    if (playbackCtx) {
      try { playbackCtx.close(); } catch {}
      playbackCtx = null;
    }
    if (ws) {
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      } catch {}
      ws = null;
    }
  }

  async function start(opts) {
    stop();
    callbacks = opts || {};
    active = true;
    lastActivityAt = Date.now();
    setStatus('connecting');

    sessionMaxTimer = setTimeout(() => {
      if (!active) return;
      if (typeof callbacks.onPause === 'function') {
        callbacks.onPause('Voice session paused to save energy — tap to resume');
      }
      stop();
    }, SESSION_MAX_MS);

    silenceMonitorTimer = setInterval(() => {
      if (!active) return;
      if (activeSources.size > 0) {
        lastActivityAt = Date.now();
        return;
      }
      if (Date.now() - lastActivityAt >= SILENCE_TIMEOUT_MS) {
        if (typeof callbacks.onPause === 'function') {
          callbacks.onPause('Voice session paused to save energy — tap to resume');
        }
        stop();
      }
    }, 5000);

    try {
      const resp = await fetch('/api/ai/live-token', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await resp.json().catch(() => ({}));
      if (!active) return;
      if (!resp.ok || !data || !data.token) {
        throw new Error(data.error || 'Spici AI is temporarily unavailable. Please try again later.');
      }

      const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(data.token)}`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (!active) return;
        try {
          ws.send(JSON.stringify({ setup: { model: data.model } }));
        } catch {}
        setupFallbackTimer = setTimeout(() => {
          if (active && !setupDone) {
            setupDone = true;
            startMicCapture().catch((err) => {
              if (typeof callbacks.onError === 'function') callbacks.onError(err.message || 'Microphone access failed.');
              stop();
            });
          }
        }, 350);
      };

      ws.onmessage = async (evt) => {
        if (!active) return;
        let msg = null;
        try {
          const raw = evt.data instanceof Blob ? await evt.data.text() : evt.data;
          msg = JSON.parse(raw);
        } catch {
          return;
        }
        if (!msg) return;

        if (msg.setupComplete && !setupDone) {
          setupDone = true;
          if (setupFallbackTimer) {
            clearTimeout(setupFallbackTimer);
            setupFallbackTimer = null;
          }
          startMicCapture().catch((err) => {
            if (typeof callbacks.onError === 'function') callbacks.onError(err.message || 'Microphone access failed.');
            stop();
          });
          return;
        }

        const sc = msg.serverContent;
        if (!sc) return;

        if (sc.interrupted) {
          clearPlaybackQueue();
          setStatus('listening');
        }

        if (sc.inputTranscription && sc.inputTranscription.text) {
          lastActivityAt = Date.now();
          if (typeof callbacks.onUserTranscript === 'function') {
            callbacks.onUserTranscript(sc.inputTranscription.text, Boolean(sc.turnComplete));
          }
        }

        if (sc.outputTranscription && sc.outputTranscription.text) {
          lastActivityAt = Date.now();
          if (typeof callbacks.onBotTranscript === 'function') {
            callbacks.onBotTranscript(sc.outputTranscription.text, Boolean(sc.turnComplete));
          }
        }

        if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
          lastActivityAt = Date.now();
          for (const part of sc.modelTurn.parts) {
            if (part && part.inlineData && part.inlineData.data) {
              enqueuePcm24k(part.inlineData.data);
            }
          }
        }

        if (sc.turnComplete && activeSources.size === 0) {
          setStatus('listening');
        }
      };

      ws.onerror = () => {
        if (!active) return;
        if (typeof callbacks.onError === 'function') {
          callbacks.onError('Live voice connection interrupted.');
        }
        stop();
      };

      ws.onclose = () => {
        const wasActive = active;
        cleanupResources();
        if (wasActive && typeof callbacks.onClose === 'function') {
          callbacks.onClose();
        }
      };
    } catch (err) {
      if (typeof callbacks.onError === 'function') {
        callbacks.onError((err && err.message) || 'Could not start live voice.');
      }
      stop();
    }
  }

  function interrupt() {
    clearPlaybackQueue();
    if (active) setStatus('listening');
  }

  function stop() {
    const wasActive = active;
    cleanupResources();
    if (wasActive && typeof callbacks.onClose === 'function') {
      callbacks.onClose();
    }
  }

  window.SpiciLiveVoice = {
    start,
    stop,
    interrupt,
    isActive: () => active
  };
})();
