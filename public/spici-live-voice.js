(function () {
  const DEFAULT_SILENCE_MS = 1800;
  const DEFAULT_RMS_THRESHOLD = 0.008;
  const MAX_RECORDING_MS = 45000;

  let active = false;
  let sessionGen = 0;
  let sharedAudioCtx = null;
  let callbacks = {};
  let currentRecorderHandle = null;
  let currentSpeechResolve = null;
  let currentSpeechTimer = null;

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

  function pickMatchingVoice(lang) {
    if (!window.speechSynthesis || typeof window.speechSynthesis.getVoices !== 'function') return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    const norm = String(lang || 'en-IN').toLowerCase();
    const base = norm.split('-')[0];
    return (
      voices.find((v) => String(v.lang || '').toLowerCase() === norm) ||
      voices.find((v) => String(v.lang || '').toLowerCase().startsWith(base + '-')) ||
      voices.find((v) => String(v.lang || '').toLowerCase() === base) ||
      null
    );
  }

  function cancelSpeech() {
    if (currentSpeechTimer) {
      clearTimeout(currentSpeechTimer);
      currentSpeechTimer = null;
    }
    try {
      if (window.speechSynthesis) window.speechSynthesis.cancel();
    } catch {}
    if (typeof currentSpeechResolve === 'function') {
      const resolve = currentSpeechResolve;
      currentSpeechResolve = null;
      resolve();
    }
  }

  function speakReply(text, lang) {
    const cleanText = String(text || '').replace(/[*#`_~>|]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleanText || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      return Promise.resolve();
    }
    cancelSpeech();
    return new Promise((resolve) => {
      currentSpeechResolve = resolve;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (currentSpeechTimer) {
          clearTimeout(currentSpeechTimer);
          currentSpeechTimer = null;
        }
        if (currentSpeechResolve === resolve) currentSpeechResolve = null;
        resolve();
      };
      try {
        const utter = new SpeechSynthesisUtterance(cleanText);
        const resolvedLang = String(lang || 'en-IN').trim() || 'en-IN';
        utter.lang = resolvedLang;
        const matched = pickMatchingVoice(resolvedLang);
        if (matched) utter.voice = matched;
        utter.rate = 1.0;
        utter.onend = done;
        utter.onerror = done;
        const estMs = Math.max(6000, cleanText.length * 140);
        currentSpeechTimer = setTimeout(done, estMs);
        setTimeout(() => {
          if (finished) return;
          try {
            if (window.speechSynthesis.paused) window.speechSynthesis.resume();
            window.speechSynthesis.speak(utter);
          } catch {
            done();
          }
        }, 60);
      } catch {
        done();
      }
    });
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
      try {
        const fd = new FormData();
        const ext = recorded.mimeType.includes('mp4') ? 'm4a' : recorded.mimeType.includes('aac') ? 'aac' : 'webm';
        fd.append('audio', recorded.blob, `voice.${ext}`);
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
        const language = String(data.language || data.lang || '').trim() || 'en-IN';
        const transcript = String(data.transcript || '').trim();
        const reply = String(data.reply || '').trim();

        if (typeof callbacks.onTurnResult === 'function') {
          callbacks.onTurnResult({ language, transcript, reply });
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
    stop();
    sessionGen += 1;
    const gen = sessionGen;
    callbacks = opts || {};
    active = true;

    // Synchronously unlock Web Audio & speechSynthesis on user gesture (before any await)
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        if (!sharedAudioCtx) sharedAudioCtx = new AC();
        if (sharedAudioCtx.state === 'suspended') {
          sharedAudioCtx.resume().catch(() => {});
        }
      }
    } catch {}
    try {
      if (window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined') {
        const unlockUtter = new SpeechSynthesisUtterance('');
        unlockUtter.volume = 0;
        window.speechSynthesis.speak(unlockUtter);
      }
    } catch {}

    setStatus('listening');
    runVoiceLoop(gen);
  }

  function finishTurn() {
    if (currentRecorderHandle) {
      currentRecorderHandle.stop();
    }
  }

  function interrupt() {
    cancelSpeech();
    if (active) setStatus('listening');
  }

  function stop() {
    sessionGen += 1;
    const wasActive = active;
    active = false;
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
