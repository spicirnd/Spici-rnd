import {intent,converse,plan} from './core.mjs';
import {screenPreview} from './screen.mjs';
(() => {
  const get = selector => document.querySelector(selector);
  const orb = get('.orb');
  for (const height of [6,14,25,17,36,48,28,39,20,26,12,6]) {
    const bar = document.createElement('i');
    bar.style.height = height + '%';
    bar.style.animationDelay = -height / 20 + 's';
    orb.append(bar);
  }
  function theme(light) {
    document.documentElement.classList.toggle('light', light);
    get('#theme').textContent = light ? 'Dark theme' : 'Light theme';
  }
  theme(matchMedia('(prefers-color-scheme: light)').matches);
  get('#theme').onclick = () => theme(!document.documentElement.classList.contains('light'));
  get('#back').onclick = event => {
    if (document.referrer && new URL(document.referrer).origin === location.origin && history.length > 1) {
      event.preventDefault();
      history.back();
    }
  };


  const input = get('#command'), log = get('#log'), lang = get('#lang'), mode = get('#mode');
  const mic = get('#mic'), online = get('#online'), synth = window.speechSynthesis;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const report = text => { get('[role=status]').textContent = text; };
  const prefKey = 'fly-high.ui.v1';
  get('#forget').onclick = () => {
    try { localStorage.removeItem(prefKey); report('Saved preferences removed.'); }
    catch { report('Storage unavailable.'); }
  };
  get('#remember').onclick = () => {
    try {
      localStorage.setItem(prefKey,JSON.stringify({lang:lang.value,light:document.documentElement.classList.contains('light'),expires:Date.now()+604800000}));
      report('Theme and language saved for seven days.');
    } catch { report('Storage unavailable.'); }
  };
  try {
    const saved = JSON.parse(localStorage.getItem(prefKey));
    if (saved && saved.expires > Date.now() && ['en','hi','te'].includes(saved.lang)) {
      lang.value = saved.lang;
      theme(saved.light === true);
    } else if (saved) localStorage.removeItem(prefKey);
  } catch { /* Storage is optional. */ }
  const stopScreen = screenPreview(get('#screen'),get('canvas'),report);
  let paused = false, muted = true, lastEscape = -Infinity, request, recognition;
  let historyTurns = [];
  let closeLive, liveState = '', checkLive;
  const live = get('#live');
  function endLive() {
    closeLive?.();
    closeLive = null;
    liveState = '';
    render();
  }
  live.onclick = async () => {
    if (closeLive) return endLive();
    if (!online.checked || paused || get('#live-panel').hidden || document.hidden) return;
    interrupt();
    const pending = new AbortController();
    closeLive = () => pending.abort();
    liveState = 'Connecting';
    render();
    const ended = () => {
      endLive();
      report('Live voice unavailable. Use text or dictation.');
    };
    try {
      const {startLive} = await import('./live.mjs');
      if (pending.signal.aborted) return;
      muted = false;
      closeLive = startLive({
        language:lang.value,hasHistory:!!historyTurns.length,ended,
        status:state=>{ liveState = state; render(); },
        command:text=>{
          const action = intent(text);
          if (!['stop','pause','mute'].includes(action)) return false;
          run(text);
          return true;
        },
        answer:async (text,signal)=>{
          const reply = await converse(text,historyTurns,lang.value,signal,()=>{});
          if (signal.aborted) return;
          append(text);
          append(reply);
          historyTurns = [...historyTurns,{role:'user',text},{role:'assistant',text:reply}].slice(-8);
          return reply;
        }
      });
      render();
    } catch { ended(); }
  };
  let speech;
  function silence() {
    speech = null;
    synth?.cancel();
    render();
  }
  function speak(text) {
    if (!synth || muted || paused) return;
    const current = speech = new SpeechSynthesisUtterance(text);
    current.lang = locale();
    current.onend = current.onerror = event => {
      if (speech !== current) return;
      speech = null;
      render();
      report(event.type === 'error' ? 'Playback unavailable.' : 'Playback finished.');
    };
    synth.speak(current);
    render();
  }
  get('#read').onclick = () => {
    const last = historyTurns.at(-1);
    if (mode.value !== 'background' || paused || !synth || !last) return report('Resume and get an online reply first. Playback requires browser speech support.');
    interrupt();
    muted = false;
    speak(last.text);
  };
  const bubble = get('#bubble'), dock = get('#dock');
  let drag, moved = false;
  bubble.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    moved = false;
    const rect = dock.getBoundingClientRect();
    drag = {x:event.clientX,y:event.clientY,right:innerWidth-rect.right,bottom:innerHeight-rect.bottom};
    bubble.setPointerCapture(event.pointerId);
  };
  bubble.onpointermove = event => {
    if (!drag || !event.isPrimary) return;
    const dx = drag.x-event.clientX, dy = drag.y-event.clientY;
    if (!moved && Math.hypot(dx,dy)<6) return;
    moved = true;
    dock.style.right = Math.max(8,Math.min(innerWidth-dock.offsetWidth-8,drag.right+dx))+'px';
    dock.style.bottom = Math.max(8,Math.min(innerHeight-dock.offsetHeight-8,drag.bottom+dy))+'px';
    get('#quick').hidden = true;
    bubble.setAttribute('aria-expanded','false');
  };
  bubble.onlostpointercapture = () => { drag = null; };
  window.addEventListener('resize',()=>{ dock.style.right = dock.style.bottom = ''; });
  bubble.onclick = event => {
    if (moved && event.detail) return;
    dock.style.right = dock.style.bottom = '';
    const panel = get('#quick');
    panel.hidden = !panel.hidden;
    get('#bubble').setAttribute('aria-expanded',String(!panel.hidden));
  };
  get('#sound').onclick = () => get('#mute').click();
  get('#hold').onclick = () => get('#pause').click();
  get('#open').onclick = () => { get('#bubble').click(); input.focus(); };
  let queue = [];
  const next = get('#next');
  const issue = get('#issue'), sendIssue = get('#send-issue'), result = get('#issue-result');
  let feedback;
  sendIssue.onclick = async () => {
    const message = issue.value.trim();
    if (message.length < 3) { result.textContent = 'Enter at least three characters.'; return; }
    if (feedback || !confirm('Send this report to Spici?\n\n'+message)) return;
    const current = feedback = new AbortController();
    sendIssue.disabled = issue.disabled = true;
    result.textContent = 'Sending report…';
    try {
      const response = await fetch('/api/feedback',{
        method:'POST',headers:{'Content-Type':'application/json'},signal:current.signal,
        body:JSON.stringify({category:'Fly High AI safety',message})
      });
      if (!response.ok || (await response.json()).success !== true) throw Error();
      if (feedback !== current) return;
      issue.value = '';
      result.textContent = 'Report submitted.';
    } catch {
      if (feedback === current) result.textContent = 'Submission could not be confirmed.';
    } finally {
      if (feedback === current) {
        feedback = null;
        sendIssue.disabled = issue.disabled = false;
      }
    }
  };
  const locale = () => lang.value+'-IN';
  function append(text) {
    const row = document.createElement('div');
    row.textContent = text;
    log.append(row);
    if (log.childElementCount > 32) log.firstElementChild.remove();
    log.scrollTop = log.scrollHeight;
    return row;
  }
  function render() {
    orb.classList.toggle('quiet', paused);
    get('#mute').textContent = muted ? 'Unmute' : 'Mute';
    get('#mute').disabled = !synth && !closeLive;
    get('#pause').textContent = paused ? 'Resume' : 'Pause';
    get('#sound').textContent = get('#mute').textContent;
    get('#hold').textContent = get('#pause').textContent;
    live.textContent = closeLive ? liveState+' · End live voice' : 'Start live voice';
    live.disabled = paused;
    live.setAttribute('aria-pressed',String(!!closeLive));
    get('#activity').textContent = liveState || (paused ? 'Paused' : recognition ? 'Listening' : speech ? 'Speaking' : 'Ready');
    get('#bubble').classList.toggle('active',!!(recognition || speech || closeLive));
    get('#reading').hidden = mode.value !== 'background';
    mic.disabled = !Recognition || paused;
    mic.textContent = recognition ? 'Stop listening' : 'Dictate';
    mic.setAttribute('aria-pressed',String(!!recognition));
    get('#screen').disabled = paused || !navigator.mediaDevices?.getDisplayMedia;
  }
  function stopMic() {
    const active = recognition;
    recognition = null;
    active?.abort();
    render();
  }
  function interrupt() {
    endLive();
    queue = [];
    next.hidden = true;
    request?.abort();
    request = null;
    silence();
    stopMic();
    get('.highlight')?.classList.remove('highlight');
    report('');
  }
  function clear() {
    interrupt();
    feedback?.abort();
    feedback = null;
    sendIssue.disabled = issue.disabled = false;
    issue.value = result.textContent = '';
    get('#safety').open = false;
    historyTurns = [];
    get('#phone').value = get('#draft').value = '';
    input.value = '';
    log.replaceChildren();
  }
  function stop() {
    checkLive?.abort();
    get('#live-panel').hidden = true;
    if (!get('#quick').hidden) get('#bubble').click();
    stopScreen();
    paused = online.checked = false;
    muted = true;
    mode.value = 'dry';
    lastEscape = -Infinity;
    clear();
    get('#preview').hidden = true;
    get('#welcome').hidden = false;
    get('#start').focus();
  }
  get('#start').onclick = () => {
    get('#welcome').hidden = true;
    get('#preview').hidden = false;
    render();
    input.focus({preventScroll:true});
  };
  get('#stop').onclick = stop;
  window.addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) {
      if (mode.value === 'background' && speech) stopMic();
      else interrupt();
      stopScreen();
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.repeat || get('#preview').hidden) return;
    if (event.timeStamp - lastEscape < 600) stop();
    else lastEscape = event.timeStamp;
  });
  online.onchange = async () => {
    interrupt();
    historyTurns = [];
    checkLive?.abort();
    get('#live-panel').hidden = true;
    if (!online.checked || location.protocol !== 'https:' || !window.AudioWorkletNode || !navigator.mediaDevices?.getUserMedia) return;
    const {signal} = checkLive = new AbortController();
    try {
      const res = await fetch('/api/fly-high/live-ready',{signal,cache:'no-store'});
      if (res.ok && (await res.json()).live === true && !signal.aborted) get('#live-panel').hidden = false;
    } catch { /* Text and dictation remain available. */ }
  };
  mode.onchange = lang.onchange = interrupt;
  get('#clear').onclick = clear;
  get('#mute').onclick = () => {
    if (closeLive) { muted = true; endLive(); return; }
    muted = !muted;
    if (muted) silence();
    render();
  };
  get('#pause').onclick = () => {
    paused = !paused;
    if (paused) { interrupt(); stopScreen(); }
    render();
    report(paused ? 'Paused. Active work cancelled.' : 'Ready');
  };
  mic.onclick = () => {
    if (recognition) return stopMic();
    interrupt();
    try {
      const rec = recognition = new Recognition();
      rec.lang = locale();
      rec.onresult = event => {
        if (rec !== recognition) return;
        const text = event.results[0][0].transcript.trim().slice(0,800);
        const action = intent(text);
        if (['stop','mute','pause','resume','language','mode','te','hi','en','guide','dry'].includes(action)) run(text);
        else { input.value = text; report('Review the transcript, then press Run.'); }
      };
      rec.onend = () => { if (rec === recognition) { recognition = null; render(); } };
      rec.onerror = () => { if (rec === recognition) report('Dictation unavailable. Try typing.'); };
      rec.start();
      render();
    } catch { recognition = null; render(); report('Dictation unavailable.'); }
  };
  const targets = new Map([['theme','#theme'],['screen','#screen'],['whatsapp','#whatsapp']]);
  get('#handoff').onclick = () => {
    const number = get('#phone').value.trim().replace(/^\+/,'');
    const message = get('#draft').value.trim();
    if (paused || mode.value !== 'drive') return report('Select Drive and resume to share a draft.');
    if (!/^[1-9]\d{6,14}$/.test(number) || !message) return report('Check the number and draft.');
    if (!confirm('Share this draft with WhatsApp for +' + number + '?\n\n' + message)) return;
    window.open('https://wa.me/'+number+'?text='+encodeURIComponent(message),'_blank','noopener,noreferrer');
  };
  next.onclick = () => {
    const target = get(targets.get(queue[0]));
    if (target.disabled || !confirm(target.textContent+'?')) {
      interrupt();
      return report('Plan cancelled');
    }
    queue.shift();
    next.hidden = !queue.length;
    if (queue.length) next.textContent = 'Next · '+get(targets.get(queue[0])).textContent;
    append('Requested · '+target.textContent);
    target.click();
  };
  async function run(text) {
    const action = intent(text);
    if (action === 'stop') return stop();
    if (action === 'clear') return clear();
    if (action === 'mute' || action === 'unmute') {
      if (muted !== (action === 'mute')) get('#mute').click();
      return;
    }
    if (action === 'pause' || action === 'resume') {
      if (paused !== (action === 'pause')) get('#pause').click();
      return;
    }
    if (paused) return report('Resume first.');
    interrupt();
    if (action === 'language' || action === 'mode') return (action === 'mode' ? mode : lang).focus();
    if (['en','te','hi'].includes(action)) { lang.value = action; return; }
    if (['dry','guide','drive','background'].includes(action)) { mode.value = action; render(); return; }
    const steps = plan(text);
    if (steps.length) {
      if (mode.value === 'background') return report('Background supports reading replies only.');
      const target = get(targets.get(steps[0]));
      if (target.disabled) return report('Unavailable in this browser.');
      const label = steps.map(step=>get(targets.get(step)).textContent).join(' → ');
      if (mode.value === 'dry') return append('Preview · '+label);
      if (mode.value === 'guide') {
        target.classList.add('highlight');
        target.focus();
        return append('Select the highlighted control · '+label);
      }
      queue = steps;
      return next.click();
    }
    if (!online.checked) return report('Unknown local command. Enable online chat to ask Spici AI.');
    const current = request = new AbortController();
    append(text);
    const row = append('…');
    report('Waiting for Spici AI…');
    try {
      const reply = await converse(text,historyTurns,lang.value,current.signal,count=>{
        if (request === current) row.textContent = 'Receiving reply… ' + count;
      });
      if (request !== current) return;
      row.textContent = reply;
      log.scrollTop = log.scrollHeight;
      historyTurns = [...historyTurns,{role:'user',text},{role:'assistant',text:reply}].slice(-8);
      report('Ready');
      if (mode.value !== 'background') speak(reply);
    } catch {
      if (request === current) { row.textContent = 'Chat unavailable.'; report('Try again or use local commands.'); }
    } finally {
      if (request === current) request = null;
      else if (row.isConnected) row.textContent = 'Cancelled';
    }
  }
  get('form').onsubmit = event => {
    event.preventDefault();
    const text = input.value.trim();
    input.value = '';
    if (text) run(text);
  };
})();
