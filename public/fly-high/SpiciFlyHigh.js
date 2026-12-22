import {intent,converse} from './core.mjs';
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
  const stopScreen = screenPreview(get('#screen'),get('canvas'),report);
  let paused = false, muted = true, lastEscape = -Infinity, request, recognition;
  let historyTurns = [];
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
    get('#mute').disabled = !synth;
    get('#pause').textContent = paused ? 'Resume' : 'Pause';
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
    request?.abort();
    request = null;
    synth?.cancel();
    stopMic();
    get('.highlight')?.classList.remove('highlight');
    report('');
  }
  function clear() {
    interrupt();
    historyTurns = [];
    input.value = '';
    log.replaceChildren();
  }
  function stop() {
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
    if (document.hidden) { interrupt(); stopScreen(); }
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.repeat || get('#preview').hidden) return;
    if (event.timeStamp - lastEscape < 600) stop();
    else lastEscape = event.timeStamp;
  });
  online.onchange = () => { interrupt(); historyTurns = []; };
  mode.onchange = lang.onchange = interrupt;
  get('#clear').onclick = clear;
  get('#mute').onclick = () => {
    muted = !muted;
    if (muted) synth?.cancel();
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
    if (['dry','guide','drive'].includes(action)) { mode.value = action; return; }
    if (targets.has(action)) {
      const target = get(targets.get(action));
      if (target.disabled) return report('Unavailable in this browser.');
      const label = target.textContent;
      if (mode.value === 'dry') return append('Preview · '+label);
      if (mode.value === 'guide') {
        target.classList.add('highlight');
        target.focus();
        return append('Select the highlighted control · '+label);
      }
      if (!confirm(label+'?')) return report('Cancelled');
      target.click();
      return append('Requested · '+label);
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
      if (!muted && synth) {
        const utterance = new SpeechSynthesisUtterance(reply);
        utterance.lang = locale();
        synth.speak(utterance);
      }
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
