/* ============================================================================
   VVTS TowerLineSim — VHF Audio Synthesizer & Web Speech PTT / Pilot Voices
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  let audioCtx = null;
  let muted = false;
  let voiceGender = 'male'; // 'male' (giọng nam cũ lúc đầu) | 'female'
  try {
    const saved = localStorage.getItem('vvts_voice_gender');
    if (saved === 'female' || saved === 'male') voiceGender = saved;
  } catch (_) {}
  let recognition = null;
  let isListening = false;
  let isStarting = false;
  let userStopped = false;
  let startTimer = null;
  let endTimer = null;
  let lastLiveText = '';
  let sessionAccumulated = '';
  let deliveredOnce = false;
  let micStream = null;
  let meterRaf = null;
  let analyser = null;
  let meterData = null;
  let meterSource = null;

  // Keep a single warm microphone stream for the session so PTT opens in ~30ms instead of 1-2s!
  function ensureWarmMic(onLevel) {
    if (!onLevel) return;
    if (micStream && analyser) {
      startMeterLoop(onLevel);
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    }).then((stream) => {
      micStream = stream;
      const ctx = ensureCtx();
      if (!ctx) return;
      meterSource = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      meterData = new Uint8Array(analyser.frequencyBinCount);
      meterSource.connect(analyser);
      if (isListening || isStarting) startMeterLoop(onLevel);
    }).catch(() => {});
  }

  function startMeterLoop(onLevel) {
    if (meterRaf) cancelAnimationFrame(meterRaf);
    const loop = () => {
      if (!analyser || !isListening) { if (onLevel) onLevel(0); return; }
      analyser.getByteTimeDomainData(meterData);
      let sum = 0;
      for (let i = 0; i < meterData.length; i++) {
        const v = (meterData[i] - 128) / 128;
        sum += v * v;
      }
      onLevel(Math.min(1, Math.sqrt(sum / meterData.length) * 4.5));
      meterRaf = requestAnimationFrame(loop);
    };
    meterRaf = requestAnimationFrame(loop);
  }

  function stopMicMeter(onLevel) {
    if (meterRaf) { cancelAnimationFrame(meterRaf); meterRaf = null; }
    if (onLevel) onLevel(0);
  }

  function ensureCtx() {
    if (muted) return null;
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) audioCtx = new AC();
      }
      if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function playTone(freq, dur, gainVal = 0.08, type = 'sine', startOffset = 0) {
    const ctx = ensureCtx();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      const t = ctx.currentTime + startOffset;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(gainVal, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch (_) {}
  }

  function playNoiseBurst(dur = 0.045, gainVal = 0.035) {
    const ctx = ensureCtx();
    if (!ctx) return;
    try {
      const bufSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1800;
      const gain = ctx.createGain();
      gain.gain.value = gainVal;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start();
    } catch (_) {}
  }

  function playPttClick(down) {
    if (down) {
      playNoiseBurst(0.035, 0.04);
      playTone(1320, 0.03, 0.05, 'triangle');
    } else {
      playTone(880, 0.035, 0.045, 'triangle');
      playNoiseBurst(0.05, 0.03);
    }
  }

  function playSquelch() {
    playNoiseBurst(0.06, 0.035);
    playTone(1600, 0.02, 0.02, 'sine', 0.01);
  }

  function playRimcasAlert() {
    playTone(880, 0.14, 0.12, 'square', 0);
    playTone(660, 0.16, 0.12, 'square', 0.17);
    playTone(880, 0.14, 0.12, 'square', 0.36);
  }

  function playStepComplete() {
    playTone(523.25, 0.12, 0.07, 'sine', 0);
    playTone(659.25, 0.12, 0.07, 'sine', 0.09);
    playTone(783.99, 0.22, 0.08, 'sine', 0.18);
  }

  const MALE_VOICE_RE = /\b(george|daniel|david|mark|ryan|guy|oliver|arthur|james|richard|liam|christopher|eric|andrew|brian|steffan|roger|alfie|elliot|thomas|alex|fred|male)\b/i;
  const FEMALE_VOICE_RE = /\b(libby|sonia|hazel|susan|zira|aria|jenny|samantha|victoria|karen|serena|martha|natasha|ava|emma|michelle|clara|maisie|kate|fiona|moira|tessa|female)\b/i;

  function pickVoice(voices, gender) {
    const enVoices = (voices || []).filter(v => v.lang && v.lang.toLowerCase().startsWith('en'));
    if (!enVoices.length) return null;
    const matchRe = gender === 'female' ? FEMALE_VOICE_RE : MALE_VOICE_RE;
    const order = ['en-gb', 'en-us', 'en'];
    for (const prefix of order) {
      const hit = enVoices.find(v => v.lang.toLowerCase().startsWith(prefix) && matchRe.test(v.name || ''));
      if (hit) return { voice: hit, matched: true };
    }
    // Fallback to original en-GB -> en-US -> en order (keeps exact classic male voice when present)
    const fallback = enVoices.find(v => v.lang.toLowerCase().startsWith('en-gb')) ||
                     enVoices.find(v => v.lang.toLowerCase().startsWith('en-us')) ||
                     enVoices[0];
    return { voice: fallback, matched: false };
  }

  function setVoiceGender(gender) {
    voiceGender = gender === 'female' ? 'female' : 'male';
    try { localStorage.setItem('vvts_voice_gender', voiceGender); } catch (_) {}
  }

  function getVoiceGender() { return voiceGender; }

  function speak(text, pitchOffset = 0, rateOffset = 0) {
    if (muted || !text) return;
    try {
      if (!('speechSynthesis' in window)) return;
      playSquelch();
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const picked = pickVoice(voices, voiceGender);
      if (picked && picked.voice) {
        utter.voice = picked.voice;
        utter.lang = picked.voice.lang || 'en-US';
      } else {
        utter.lang = 'en-US';
      }
      // Subtle pitch adjustment if browser lacks a dedicated voice for the chosen gender
      const basePitch = (picked && picked.matched)
        ? 1.0
        : (voiceGender === 'female' ? 1.14 : 0.96);
      utter.pitch = Math.max(0.68, Math.min(1.42, basePitch + pitchOffset));
      utter.rate = Math.max(0.85, Math.min(1.3, 1.06 + rateOffset));
      window.speechSynthesis.speak(utter);
    } catch (_) {}
  }

  function isSpeechSupported() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  function isSecureForMic() {
    return window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  }

  // Build optional aviation grammar hints for Web Speech API (Chrome/Edge)
  function buildAviationGrammar() {
    const SGL = window.SpeechGrammarList || window.webkitSpeechGrammarList;
    if (!SGL) return null;
    try {
      const words = [
        'Vietnam', 'Vietjet', 'Bamboo', 'Vietravel', 'Pacific', 'Vasco',
        'Singapore', 'Korean Air', 'Asiana', 'Eva', 'Dynasty', 'Cathay',
        'All Nippon', 'Japan Air', 'Emirates', 'Qatari', 'Thai', 'AirAsia',
        'Malaysian', 'Qantas', 'FedEx', 'UPS', 'Cargolux',
        'cleared', 'takeoff', 'cleared for takeoff', 'cleared to land',
        'line up and wait', 'pushback', 'start-up approved', 'taxi',
        'holding point', 'hold position', 'continue taxi', 'cross runway',
        'go around', 'squawk', 'climb', 'contact tower', 'contact ground',
        'approach', 'Sierra', 'Victor', 'Papa', 'Yankee', 'Runway',
        'two five left', 'two five right', 'zero seven left', 'zero seven right',
        'Hanoi', 'Da Nang', 'Phu Quoc', 'TANSON1A', 'ANLOC1B', 'PHAN1C'
      ];
      const grammar = `#JSGF V1.0; grammar atc; public <atc> = ${words.join(' | ')} ;`;
      const list = new SGL();
      list.addFromString(grammar, 1);
      return list;
    } catch (_) {
      return null;
    }
  }

  function startListening(onInterim, onFinal, onError, onLevel) {
    // Clear any pilot TTS immediately so it doesn't interfere with mic capture
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }

    if (location.protocol === 'file:' || !isSecureForMic()) {
      const msg = 'Đang mở trực tiếp file:// nên trình duyệt CHẶN Micro! Hãy chạy file start.bat để mở tại http://127.0.0.1:8765.';
      if (onError) onError(msg);
      return false;
    }

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      if (onError) onError('Trình duyệt này không hỗ trợ Web Speech STT. Vui lòng dùng Chrome hoặc Edge.');
      return false;
    }
    if (isListening || isStarting) return true;

    userStopped = false;
    isStarting = true;
    deliveredOnce = false;
    lastLiveText = '';
    sessionAccumulated = '';
    if (startTimer) { clearTimeout(startTimer); startTimer = null; }
    if (endTimer) { clearTimeout(endTimer); endTimer = null; }

    const activeOnInterim = onInterim;
    const activeOnFinal = onFinal;
    const activeOnError = onError;
    const activeOnLevel = onLevel;

    let lastAlternatives = [];

    function finalizeNow(text, hadErr = false) {
      if (deliveredOnce) return;
      deliveredOnce = true;
      userStopped = true;
      if (startTimer) { clearTimeout(startTimer); startTimer = null; }
      if (endTimer) { clearTimeout(endTimer); endTimer = null; }
      isStarting = false;
      isListening = false;
      stopMicMeter(activeOnLevel);
      playPttClick(false);
      const out = (text || lastLiveText || sessionAccumulated || '').replace(/\s+/g, ' ').trim();
      if (out && activeOnFinal) {
        const allAlts = [out, ...lastAlternatives.filter(a => a && a !== out)];
        activeOnFinal(out, allAlts);
      } else if (!hadErr && activeOnError) {
        activeOnError('Chưa nghe rõ lời nói. Hãy thử lại gần Micro hơn.');
      }
    }

    startListening._finalize = (err = false) => finalizeNow(lastLiveText, err);

    const atcGrammar = buildAviationGrammar();

    function spawnRecognizer() {
      if (userStopped || deliveredOnce) return;
      let segmentFinal = '';
      let fatalError = false;

      recognition = new SR();
      recognition.lang = 'en-US';
      recognition.interimResults = true;
      recognition.continuous = true; // NEVER cut off mid-sentence while user pauses to breathe!
      recognition.maxAlternatives = 5; // Pull top 5 hypotheses for far better accent tolerance!
      if (atcGrammar) {
        try { recognition.grammars = atcGrammar; } catch (_) {}
      }

      recognition.onstart = () => {
        if (startTimer) { clearTimeout(startTimer); startTimer = null; }
        isStarting = false;
        isListening = true;
        if (!sessionAccumulated && !lastLiveText) playPttClick(true);
        ensureWarmMic(activeOnLevel);
        if (userStopped) {
          stopListening();
        }
      };

      recognition.onresult = (event) => {
        let interim = '';
        const altSet = new Set();
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          if (res.isFinal) {
            segmentFinal += ' ' + res[0].transcript;
            for (let k = 0; k < res.length; k++) {
              const cand = (sessionAccumulated + ' ' + res[k].transcript).replace(/\s+/g, ' ').trim();
              if (cand) altSet.add(cand);
            }
          } else {
            interim += ' ' + res[0].transcript;
            for (let k = 1; k < res.length; k++) {
              const cand = (sessionAccumulated + ' ' + segmentFinal + ' ' + res[k].transcript).replace(/\s+/g, ' ').trim();
              if (cand) altSet.add(cand);
            }
          }
        }
        if (altSet.size) lastAlternatives = Array.from(altSet).slice(0, 6);
        lastLiveText = (sessionAccumulated + ' ' + segmentFinal + ' ' + interim).replace(/\s+/g, ' ').trim();
        if (activeOnInterim && lastLiveText) activeOnInterim(lastLiveText);
      };

      recognition.onerror = (event) => {
        // Ignore harmless 'no-speech' while user is still holding/keeping mic open!
        if (event.error === 'no-speech' && !userStopped) {
          return;
        }
        if (event.error === 'aborted' && !userStopped) {
          return;
        }
        if (deliveredOnce) return;
        fatalError = true;
        const errMap = {
          'not-allowed': 'Bị chặn quyền Micro! Bấm biểu tượng ổ khóa cạnh thanh địa chỉ → Cho phép Microphone.',
          'service-not-allowed': 'Dịch vụ nhận diện giọng nói bị chặn. Hãy dùng Chrome/Edge và bật Internet.',
          'audio-capture': 'Không tìm thấy Micro! Kiểm tra Windows Sound Settings.',
          'network': 'Lỗi mạng khi gọi Speech API (cần Internet).'
        };
        const msg = errMap[event.error] || `Lỗi nhận diện giọng nói: ${event.error}`;
        if (event.error === 'aborted' && lastLiveText) {
          finalizeNow(lastLiveText, false);
          return;
        }
        if (activeOnError) activeOnError(msg);
        finalizeNow('', true);
      };

      recognition.onend = () => {
        if (segmentFinal.trim()) {
          sessionAccumulated = (sessionAccumulated + ' ' + segmentFinal).replace(/\s+/g, ' ').trim();
        }
        // If user has NOT stopped yet and no fatal error occurred -> auto-restart seamlessly!
        if (!userStopped && !fatalError && !deliveredOnce) {
          try {
            spawnRecognizer();
            return;
          } catch (_) {}
        }
        finalizeNow(lastLiveText || sessionAccumulated, fatalError);
      };

      recognition.start();
    }

    try {
      // Hard watchdog only for initial mic handshake (never interrupts active speaking!)
      startTimer = setTimeout(() => {
        if (isStarting && !isListening && !deliveredOnce && !userStopped) {
          try { if (recognition) recognition.abort(); } catch (_) {}
          if (activeOnError) {
            activeOnError('Trình duyệt không phản hồi Micro (Speech API). Hãy thử Chrome/Edge và bấm Cho phép Micro!');
          }
          finalizeNow('', true);
        }
      }, 3000);

      spawnRecognizer();
      return true;
    } catch (err) {
      finalizeNow('', true);
      if (activeOnError) activeOnError('Không thể kích hoạt Micro: ' + (err.message || err));
      return false;
    }
  }

  function stopListening() {
    userStopped = true;
    if (isStarting && !isListening) {
      if (!endTimer) {
        endTimer = setTimeout(() => {
          try { if (recognition) recognition.abort(); } catch (_) {}
          if (startListening._finalize) startListening._finalize(false);
        }, 250);
      }
      return;
    }
    if (recognition && isListening) {
      const waitMs = lastLiveText ? 180 : 320;
      try { recognition.stop(); } catch (_) {}
      if (!endTimer) {
        endTimer = setTimeout(() => {
          try { if (recognition) recognition.abort(); } catch (_) {}
          if (startListening._finalize) startListening._finalize(false);
        }, waitMs);
      }
    } else if (startListening._finalize) {
      startListening._finalize(false);
    }
  }

  function getLastAudioUrl() { return null; }

  function getListeningState() {
    return isListening || isStarting;
  }

  function setMuted(val) {
    muted = !!val;
    if (muted && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
  }

  function isMuted() { return muted; }

  window.VVTS.AUDIO = {
    playPttClick,
    playSquelch,
    playRimcasAlert,
    playStepComplete,
    speak,
    isSpeechSupported,
    isSecureForMic,
    startListening,
    stopListening,
    getListeningState,
    getLastAudioUrl,
    setMuted,
    isMuted,
    setVoiceGender,
    getVoiceGender
  };
})();
