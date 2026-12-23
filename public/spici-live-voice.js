(function () {
  const DEFAULT_SILENCE_MS = 900;
  const DEFAULT_RMS_THRESHOLD = 0.008;
  const MAX_RECORDING_MS = 45000;

  let active = false;
  let sessionGen = 0;
  let sharedAudioCtx = null;
  let callbacks = {};
  let voiceSessionId = '';
  let conversationHistory = [];
  let currentRecorderHandle = null;
  let currentSpeechResolve = null;
  let currentSpeechTimer = null;
  let currentTtsAudio = null;
  let liveWs = null;
  let liveMicStream = null;
  let liveMicSource = null;
  let liveMicProcessor = null;
  let liveActiveSources = [];
  let liveNextPlayTime = 0;
  let livePlaybackCooldownUntil = 0;
  let liveUserTranscript = '';
  let liveAssistantTranscript = '';
  let liveTurnLanguage = 'auto';
  let liveReconnectAttempts = 0;
  let microAckTimer = null;
  let microAckNodes = [];

  function cancelMicroAckPulse() {
    if (microAckTimer) {
      clearTimeout(microAckTimer);
      microAckTimer = null;
    }
    if (microAckNodes.length && sharedAudioCtx) {
      const now = sharedAudioCtx.currentTime;
      for (const { osc, gain } of microAckNodes) {
        try {
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
          osc.stop(now + 0.03);
        } catch {}
      }
    }
    microAckNodes = [];
  }

  function scheduleMicroAckPulse(delayMs = 370) {
    cancelMicroAckPulse();
    microAckTimer = setTimeout(() => {
      microAckTimer = null;
      if (!active || !sharedAudioCtx) return;
      try {
        if (sharedAudioCtx.state === 'suspended') sharedAudioCtx.resume().catch(() => {});
        const now = sharedAudioCtx.currentTime;
        const notes = [
          { freq: 523.25, offset: 0, dur: 0.09 },
          { freq: 659.25, offset: 0.08, dur: 0.12 }
        ];
        for (const n of notes) {
          const osc = sharedAudioCtx.createOscillator();
          const gain = sharedAudioCtx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(n.freq, now + n.offset);
          gain.gain.setValueAtTime(0.0001, now + n.offset);
          gain.gain.exponentialRampToValueAtTime(0.022, now + n.offset + 0.018);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + n.offset + n.dur);
          osc.connect(gain);
          gain.connect(sharedAudioCtx.destination);
          osc.start(now + n.offset);
          osc.stop(now + n.offset + n.dur + 0.01);
          microAckNodes.push({ osc, gain });
        }
      } catch {}
    }, delayMs);
  }

  function setStatus(status) {
    if (typeof callbacks.onStatus === 'function') callbacks.onStatus(status);
  }

  function pickAudioMimeType() {
    if (typeof MediaRecorder === 'undefined') return '';
    if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
      return 'audio/webm;codecs=opus';
    }
    if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('audio/mp4')) {
      return 'audio/mp4';
    }
    return '';
  }

  function recordOnce(opts = {}) {
    const silenceMs = typeof opts.silenceMs === 'number' ? opts.silenceMs : DEFAULT_SILENCE_MS;
    const rmsThreshold = typeof opts.rmsThreshold === 'number' ? opts.rmsThreshold : DEFAULT_RMS_THRESHOLD;
    let stopped = false;
    let rec = null;
    let stream = null;
    let sourceNode = null;
    let vadTimer = null;
    let maxCapTimer = null;

    const cleanup = () => {
      if (vadTimer) {
        clearInterval(vadTimer);
        vadTimer = null;
      }
      if (maxCapTimer) {
        clearTimeout(maxCapTimer);
        maxCapTimer = null;
      }
      if (sourceNode) {
        try { sourceNode.disconnect(); } catch {}
        sourceNode = null;
      }
      if (stream) {
        try { stream.getTracks().forEach((tr) => tr.stop()); } catch {}
        stream = null;
      }
    };

    const stopRecording = () => {
      if (stopped) return;
      stopped = true;
      if (rec && rec.state !== 'inactive') {
        try { rec.stop(); } catch { cleanup(); }
      } else {
        cleanup();
      }
    };

    const promise = (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Microphone recording is not supported in this browser.');
      }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      if (stopped) {
        cleanup();
        return null;
      }

      const mimeType = pickAudioMimeType();
      rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const chunks = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise((resolve) => {
        rec.onstop = () => {
          cleanup();
          const actualMime = rec.mimeType || mimeType || 'audio/webm';
          const blob = chunks.length ? new Blob(chunks, { type: actualMime }) : new Blob([], { type: actualMime });
          resolve({ blob, mimeType: actualMime });
        };
        rec.onerror = () => {
          cleanup();
          resolve(null);
        };
      });

      // Set up Web Audio AnalyserNode silence detector (VAD) reusing sharedAudioCtx
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!sharedAudioCtx && AC) {
          sharedAudioCtx = new AC();
        }
        if (sharedAudioCtx) {
          if (sharedAudioCtx.state === 'suspended') {
            sharedAudioCtx.resume().catch(() => {});
          }
          sourceNode = sharedAudioCtx.createMediaStreamSource(stream);
          const analyser = sharedAudioCtx.createAnalyser();
          analyser.fftSize = 1024;
          sourceNode.connect(analyser);

          const useFloat = typeof analyser.getFloatTimeDomainData === 'function';
          const floatBuf = useFloat ? new Float32Array(analyser.fftSize) : null;
          const byteBuf = !useFloat ? new Uint8Array(analyser.fftSize) : null;

          let speechStarted = false;
          let silenceSince = 0;

          vadTimer = setInterval(() => {
            if (stopped || !rec || rec.state === 'inactive') return;
            let sumSq = 0;
            if (useFloat) {
              analyser.getFloatTimeDomainData(floatBuf);
              for (let i = 0; i < floatBuf.length; i++) {
                sumSq += floatBuf[i] * floatBuf[i];
              }
            } else {
              analyser.getByteTimeDomainData(byteBuf);
              for (let i = 0; i < byteBuf.length; i++) {
                const v = (byteBuf[i] - 128) / 128;
                sumSq += v * v;
              }
            }
            const rms = Math.sqrt(sumSq / analyser.fftSize);
            if (rms > rmsThreshold) {
              if (!speechStarted) {
                speechStarted = true;
                if (typeof opts.onSpeechStart === 'function') opts.onSpeechStart();
              }
              silenceSince = 0;
            } else if (speechStarted) {
              if (!silenceSince) {
                silenceSince = Date.now();
              } else if (Date.now() - silenceSince >= silenceMs) {
                stopRecording();
              }
            }
          }, 80);
        }
      } catch {}

      maxCapTimer = setTimeout(() => {
        stopRecording();
      }, MAX_RECORDING_MS);

      if (mimeType && mimeType.includes('mp4')) {
        rec.start();
      } else {
        rec.start(250);
      }
      if (typeof opts.onReady === 'function') opts.onReady();
      return await donePromise;
    })();

    return { stop: stopRecording, promise };
  }

  let cancelLocal;
  function cancelSpeech() {
    cancelLocal?.();
    cancelLocal = null;
    if (currentSpeechTimer) {
      clearTimeout(currentSpeechTimer);
      currentSpeechTimer = null;
    }
    if (currentTtsAudio) {
      try {
        currentTtsAudio.onended = null;
        currentTtsAudio.onerror = null;
        currentTtsAudio.pause();
        currentTtsAudio.src = '';
      } catch {}
      currentTtsAudio = null;
    }
    for (let i = 0; i < liveActiveSources.length; i++) {
      try {
        liveActiveSources[i].onended = null;
        liveActiveSources[i].stop();
      } catch {}
    }
    liveActiveSources = [];
    liveNextPlayTime = 0;
    livePlaybackCooldownUntil = 0;
    if (typeof currentSpeechResolve === 'function') {
      const resolve = currentSpeechResolve;
      currentSpeechResolve = null;
      resolve();
    }
  }

  function speakReply(text, lang) {
    const cleanText = String(text || '')
      .replace(/\[\[\s*EVIDENCE\s*:[^\]]*\]\]\s*/gi, '')
      .replace(/\[\[\s*FOLLOWUPS\s*:[\s\S]*?\]\]\s*/gi, '')
      .replace(/\[(?:source|cite|ref|reference|link|\d+)\]\([^)]+\)/gi, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/[*_`~#>|]+/g, '')
      .replace(/\p{Extended_Pictographic}/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanText) return Promise.resolve();
    cancelSpeech();

    const chunks = SpiciLocales.chunks(cleanText);
    const baseLang = SpiciLocales.normalize(lang) === 'auto' ? navigator.language : lang;
    const resolvedLang = SpiciLocales.detect(cleanText, baseLang) || baseLang;
    let idx = 0;

    return new Promise((resolve) => {
      currentSpeechResolve = resolve;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        cancelSpeech();
        resolve();
      };

      const stopChunkAudio = () => {
        if (currentSpeechTimer) {
          clearTimeout(currentSpeechTimer);
          currentSpeechTimer = null;
        }
        cancelLocal?.();
        cancelLocal = null;
        if (currentTtsAudio) {
          try {
            currentTtsAudio.onended = null;
            currentTtsAudio.onerror = null;
            currentTtsAudio.onplaying = null;
            currentTtsAudio.pause();
            currentTtsAudio.src = '';
          } catch {}
          currentTtsAudio = null;
        }
      };

      const playNextChunk = () => {
        stopChunkAudio();
        if (finished || !active || idx >= chunks.length) {
          done();
          return;
        }
        const chunk = String(chunks[idx++] || '').trim();
        if (!chunk) {
          playNextChunk();
          return;
        }
        const audio = new Audio(`/api/agent/tts?text=${encodeURIComponent(chunk)}&lang=${encodeURIComponent(resolvedLang)}`);
        currentTtsAudio = audio;
        const estMs = Math.max(12000, chunk.length * 240);
        currentSpeechTimer = setTimeout(() => {
          currentSpeechTimer = null;
          if (!finished && currentTtsAudio === audio) playNextChunk();
        }, estMs);
        audio.onplaying = () => {
          cancelMicroAckPulse();
        };
        const advanceChunk = () => {
          if (finished || currentTtsAudio !== audio) return;
          playNextChunk();
        };
        audio.onended = advanceChunk;
        let failed = false;
        const fallback = () => {
          if (failed || finished || currentTtsAudio !== audio) return;
          failed = true;
          audio.onended = audio.onerror = audio.onplaying = null;
          try { audio.pause(); } catch {}
          if (currentSpeechTimer) {
            clearTimeout(currentSpeechTimer);
            currentSpeechTimer = null;
          }
          cancelLocal = SpiciLocales.speakLocal(chunk, resolvedLang, advanceChunk, done);
        };
        audio.onerror = fallback;
        audio.play().catch(fallback);
      };

      playNextChunk();
    });
  }

  function downsampleToInt16(float32, inputRate, outputRate) {
    if (inputRate === outputRate) {
      const out = new Int16Array(float32.length);
      for (let i = 0; i < float32.length; i++) {
        const s = Math.max(-1, Math.min(1, float32[i]));
        out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      return out;
    }
    const ratio = inputRate / outputRate;
    const len = Math.floor(float32.length / ratio);
    const out = new Int16Array(len);
    for (let i = 0; i < len; i++) {
      const idx = Math.floor(i * ratio);
      const s = Math.max(-1, Math.min(1, float32[idx]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  function int16ToBase64(int16) {
    const bytes = new Uint8Array(int16.buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToPcmFloat32(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    const view = new DataView(bytes.buffer);
    const count = Math.floor(len / 2);
    const f32 = new Float32Array(count);
    for (let i = 0; i < count; i++) f32[i] = view.getInt16(i * 2, true) / 32768;
    return f32;
  }

  function queuePcm24k(b64) {
    if (!sharedAudioCtx || !active) return;
    cancelMicroAckPulse();
    const f32 = base64ToPcmFloat32(b64);
    if (!f32.length) return;
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    const buf = sharedAudioCtx.createBuffer(1, f32.length, 24000);
    buf.getChannelData(0).set(f32);
    const src = sharedAudioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(sharedAudioCtx.destination);
    const now = sharedAudioCtx.currentTime;
    const startAt = Math.max(now + 0.004, liveNextPlayTime);
    liveNextPlayTime = startAt + buf.duration;
    livePlaybackCooldownUntil = Date.now() + Math.ceil((liveNextPlayTime - now) * 1000) + 300;
    liveActiveSources.push(src);
    setStatus('speaking');
    src.onended = () => {
      liveActiveSources = liveActiveSources.filter((s) => s !== src);
      if (liveActiveSources.length === 0 && active) {
        livePlaybackCooldownUntil = Date.now() + 250;
        setStatus('listening');
      }
    };
    src.start(startAt);
  }

  function teardownGeminiLive() {
    if (liveMicProcessor) {
      try { liveMicProcessor.disconnect(); } catch {}
      liveMicProcessor.onaudioprocess = null;
      liveMicProcessor = null;
    }
    if (liveMicSource) {
      try { liveMicSource.disconnect(); } catch {}
      liveMicSource = null;
    }
    if (liveMicStream) {
      try { liveMicStream.getTracks().forEach((t) => t.stop()); } catch {}
      liveMicStream = null;
    }
    if (liveWs) {
      try {
        liveWs.onopen = null;
        liveWs.onmessage = null;
        liveWs.onerror = null;
        liveWs.onclose = null;
        if (liveWs.readyState === WebSocket.OPEN || liveWs.readyState === WebSocket.CONNECTING) liveWs.close();
      } catch {}
      liveWs = null;
    }
  }

  async function startGeminiLiveSession(gen) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!sharedAudioCtx && AC) sharedAudioCtx = new AC();
    const tokenCtrl = new AbortController();
    const tokenTid = setTimeout(() => tokenCtrl.abort(), 3200);
    const [tokenData, micStream] = await Promise.all([
      fetch('/api/ai/live-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: 'auto' }),
        signal: tokenCtrl.signal
      }).then(async (r) => (r.ok ? r.json().catch(() => null) : null)).catch(() => null).finally(() => clearTimeout(tokenTid)),
      navigator.mediaDevices && navigator.mediaDevices.getUserMedia
        ? navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).catch(() => null)
        : Promise.resolve(null),
      sharedAudioCtx && sharedAudioCtx.state === 'suspended' ? sharedAudioCtx.resume().catch(() => {}) : Promise.resolve()
    ]);

    if (!tokenData || !tokenData.token) {
      if (micStream) { try { micStream.getTracks().forEach((t) => t.stop()); } catch {} }
      return false;
    }
    if (!active || gen !== sessionGen) {
      if (micStream) { try { micStream.getTracks().forEach((t) => t.stop()); } catch {} }
      return true;
    }
    if (!micStream) {
      return false;
    }
    liveMicStream = micStream;

    const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(tokenData.token)}`;
    const ws = new WebSocket(wsUrl);
    liveWs = ws;

    ws.onopen = () => {
      if (!active || gen !== sessionGen) return;
      liveReconnectAttempts = 0;
      setStatus('listening');
    };

    ws.onmessage = async (ev) => {
      if (ws !== liveWs || !active || gen !== sessionGen) return;
      let msg = null;
      try {
        const raw = ev.data instanceof Blob ? await ev.data.text() : ev.data;
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (!msg) return;

      // Handle LangGraph tool calls from Gemini Live
      if (msg.toolCall && Array.isArray(msg.toolCall.functionCalls)) {
        for (const fc of msg.toolCall.functionCalls) {
          if (fc.name === 'spici_langgraph_query') {
            const q = String(fc.args?.query || liveUserTranscript || '').trim();
            const qLang = SpiciLocales.resolveTurn(q, fc.args?.language, navigator.language);
            liveTurnLanguage = qLang;
            if (q && typeof callbacks.onTranscript === 'function') {
              callbacks.onTranscript(q, qLang);
            }
            let spoken = '';
            try {
              const r = await fetch('/api/voice/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: q, language: qLang, preferredLanguage: 'auto' })
              });
              const d = await r.json().catch(() => ({}));
              spoken = String(d?.spokenSummary || d?.reply || '').trim();
              if (d?.detectedLang && d.detectedLang !== 'auto') liveTurnLanguage = d.detectedLang;
              if (spoken && typeof callbacks.onReply === 'function') {
                callbacks.onReply({ transcript: q, reply: spoken, language: d?.detectedLang || qLang, sources: d?.sources || [] });
              }
            } catch {}
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({
                toolResponse: {
                  functionResponses: [{
                    id: fc.id,
                    name: fc.name,
                    response: { reply: spoken || 'Could not process right now.' }
                  }]
                }
              }));
            }
          }
        }
      }

      const sc = msg.serverContent;
      if (sc) {
        if (sc.interrupted) {
          liveTurnLanguage = 'auto';
          cancelSpeech();
          setStatus('listening');
        }
        if (sc.inputTranscription && typeof sc.inputTranscription.text === 'string') {
          liveUserTranscript += sc.inputTranscription.text;
        }
        if (sc.outputTranscription && typeof sc.outputTranscription.text === 'string') {
          liveAssistantTranscript += sc.outputTranscription.text;
        }
        const parts = sc.modelTurn?.parts;
        if (Array.isArray(parts)) {
          for (const p of parts) {
            if (p?.inlineData?.data && String(p.inlineData.mimeType || '').startsWith('audio/pcm')) {
              queuePcm24k(p.inlineData.data);
            }
          }
        }
        if (sc.turnComplete && (liveAssistantTranscript.trim() || liveUserTranscript.trim())) {
          const uTxt = liveUserTranscript.trim();
          const aTxt = liveAssistantTranscript.trim();
          liveAssistantTranscript = '';
          liveUserTranscript = '';
          if (uTxt) conversationHistory.push({ role: 'user', text: uTxt });
          if (aTxt) conversationHistory.push({ role: 'bot', text: aTxt });
          if (conversationHistory.length > 32) conversationHistory = conversationHistory.slice(-32);
          if (typeof callbacks.onTurnResult === 'function' && aTxt) {
            callbacks.onTurnResult({ language: SpiciLocales.resolveTurn(uTxt || aTxt, liveTurnLanguage, navigator.language), transcript: uTxt, reply: aTxt, sessionId: voiceSessionId });
          }
          liveTurnLanguage = 'auto';
        }
      }
    };

    ws.onclose = () => {
      if (ws !== liveWs || !active || gen !== sessionGen) return;
      teardownGeminiLive();
      if (liveReconnectAttempts < 2) {
        liveReconnectAttempts += 1;
        setTimeout(() => {
          if (active && gen === sessionGen) {
            startGeminiLiveSession(gen).catch(() => runVoiceLoop(gen));
          }
        }, 600);
      } else {
        runVoiceLoop(gen);
      }
    };

    liveMicSource = sharedAudioCtx.createMediaStreamSource(liveMicStream);
    liveMicProcessor = sharedAudioCtx.createScriptProcessor(4096, 1, 1);
    let pcmQ = [];
    let pcmLen = 0;
    liveMicProcessor.onaudioprocess = (e) => {
      if (!active || gen !== sessionGen || !liveWs || liveWs.readyState !== WebSocket.OPEN) return;
      if (liveActiveSources.length > 0 || Date.now() < livePlaybackCooldownUntil) {
        pcmQ = [];
        pcmLen = 0;
        return;
      }
      const ch = e.inputBuffer.getChannelData(0);
      const i16 = downsampleToInt16(ch, sharedAudioCtx.sampleRate, 16000);
      pcmQ.push(i16);
      pcmLen += i16.length;
      if (pcmLen >= 1600) {
        const merged = new Int16Array(pcmLen);
        let off = 0;
        for (let i = 0; i < pcmQ.length; i++) {
          merged.set(pcmQ[i], off);
          off += pcmQ[i].length;
        }
        pcmQ = [];
        pcmLen = 0;
        try {
          liveWs.send(JSON.stringify({
            realtimeInput: {
              mediaChunks: [{ mimeType: 'audio/pcm;rate=16000', data: int16ToBase64(merged) }]
            }
          }));
        } catch {}
      }
    };
    liveMicSource.connect(liveMicProcessor);
    liveMicProcessor.connect(sharedAudioCtx.destination);
    return true;
  }

  async function runVoiceLoop(gen) {
    let consecutiveErrors = 0;
    while (active && gen === sessionGen) {
      setStatus('listening');
      let recorded = null;
      try {
        currentRecorderHandle = recordOnce({
          silenceMs: DEFAULT_SILENCE_MS,
          rmsThreshold: DEFAULT_RMS_THRESHOLD
        });
        recorded = await currentRecorderHandle.promise;
      } catch (err) {
        currentRecorderHandle = null;
        if (!active || gen !== sessionGen) return;
        if (typeof callbacks.onError === 'function') {
          callbacks.onError((err && err.message) || 'Could not capture voice — check microphone permission.');
        }
        stop();
        return;
      }
      currentRecorderHandle = null;
      if (!active || gen !== sessionGen) return;
      if (!recorded || !recorded.blob || recorded.blob.size < 400) {
        consecutiveErrors += 1;
        if (consecutiveErrors >= 3) {
          if (typeof callbacks.onError === 'function') {
            callbacks.onError('Voice mode paused — no audio captured.');
          }
          stop();
          return;
        }
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }

      setStatus('thinking');
      scheduleMicroAckPulse(370);
      try {
        const fd = new FormData();
        const ext = recorded.mimeType.includes('mp4') ? 'm4a' : recorded.mimeType.includes('aac') ? 'aac' : 'webm';
        fd.append('audio', recorded.blob, `voice.${ext}`);
        fd.append('language', 'auto');
        fd.append('languageHint', navigator.language);
        if (voiceSessionId) fd.append('sessionId', voiceSessionId);
        if (conversationHistory.length > 0) {
          fd.append('history', JSON.stringify(conversationHistory.slice(-16)));
        }
        const resp = await fetch('/api/ai/voice', {
          method: 'POST',
          credentials: 'same-origin',
          body: fd
        });
        const data = await resp.json().catch(() => ({}));
        if (!active || gen !== sessionGen) return;

        if (resp.ok && data && data.empty) {
          consecutiveErrors = 0;
          continue;
        }

        if (!resp.ok || !data || !data.reply) {
          if (typeof callbacks.onError === 'function') {
            callbacks.onError((data && data.error) || 'Could not process voice right now.');
          }
          if (resp.status === 429) {
            stop();
            return;
          }
          consecutiveErrors += 1;
          if (consecutiveErrors >= 3) {
            if (typeof callbacks.onError === 'function') {
              callbacks.onError('Voice mode paused after repeated errors.');
            }
            stop();
            return;
          }
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }

        consecutiveErrors = 0;
        if (data.sessionId) voiceSessionId = String(data.sessionId);
        const transcript = String(data.transcript || '').trim();
        const language = SpiciLocales.resolveTurn(transcript, data.language || data.lang, navigator.language);
        const reply = String(data.reply || '').trim();
        if (transcript) conversationHistory.push({ role: 'user', text: transcript });
        if (reply) conversationHistory.push({ role: 'bot', text: reply });
        if (conversationHistory.length > 32) conversationHistory = conversationHistory.slice(-32);

        if (typeof callbacks.onTurnResult === 'function') {
          callbacks.onTurnResult({ language, transcript, reply, sessionId: voiceSessionId });
        }

        if (!active || gen !== sessionGen) return;
        setStatus('speaking');
        await speakReply(reply, language);
      } catch {
        if (!active || gen !== sessionGen) return;
        consecutiveErrors += 1;
        if (consecutiveErrors >= 3) {
          if (typeof callbacks.onError === 'function') {
            callbacks.onError('Voice mode paused — check your connection.');
          }
          stop();
          return;
        }
        if (typeof callbacks.onError === 'function') {
          callbacks.onError('Could not reach Spici AI voice service.');
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }

  function start(opts) {
    try { if (window.SpiciVoiceModal?.isOpen?.()) window.SpiciVoiceModal.close(); } catch {}
    try { if (window.spiciFlyHighOverlay?.isOpen?.()) window.spiciFlyHighOverlay.close(); } catch {}
    try { window.speechSynthesis?.cancel(); } catch {}
    stop();
    sessionGen += 1;
    const gen = sessionGen;
    callbacks = opts || {};
    voiceSessionId = String(callbacks.sessionId || '').trim() || `vs-${Date.now()}`;
    conversationHistory = Array.isArray(callbacks.history) ? callbacks.history.slice(-16) : [];
    active = true;

    // Synchronously unlock Web Audio on user gesture (before any await)
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        if (!sharedAudioCtx) sharedAudioCtx = new AC();
        if (sharedAudioCtx.state === 'suspended') {
          sharedAudioCtx.resume().catch(() => {});
        }
      }
    } catch {}

    setStatus('listening');
    startGeminiLiveSession(gen)
      .then((startedLive) => {
        if (!startedLive && active && gen === sessionGen) {
          runVoiceLoop(gen);
        }
      })
      .catch(() => {
        if (active && gen === sessionGen) {
          runVoiceLoop(gen);
        }
      });
  }

  function finishTurn() {
    if (currentRecorderHandle) {
      currentRecorderHandle.stop();
    }
  }

  function interrupt() {
    cancelMicroAckPulse();
    cancelSpeech();
    if (liveWs && liveWs.readyState === WebSocket.OPEN) {
      try {
        liveWs.send(JSON.stringify({ clientContent: { turnComplete: false } }));
      } catch {}
    }
    if (active) setStatus('listening');
  }

  function stop() {
    sessionGen += 1;
    const wasActive = active;
    active = false;
    cancelMicroAckPulse();
    teardownGeminiLive();
    if (currentRecorderHandle) {
      currentRecorderHandle.stop();
      currentRecorderHandle = null;
    }
    cancelSpeech();
    if (wasActive && typeof callbacks.onClose === 'function') {
      callbacks.onClose();
    }
  }

  window.SpiciLiveVoice = {
    start,
    stop,
    interrupt,
    finishTurn,
    recordOnce,
    isActive: () => active
  };
})();
