import {intent,converse,plan,assist,internationalNumber,connectPlanner} from './core.mjs';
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
  const draftMic = get('#draft-mic'), draft = get('#draft'), phone = get('#phone');
  const contact = get('#contact'), numbers = get('#numbers'), composer = get('#composer');
  let selection = 0, dictatingDraft = false;
  contact.hidden = !(window.isSecureContext && window.top===window && navigator.contacts?.select);
  function resetNumbers() {
    selection++;
    numbers.replaceChildren();
    numbers.hidden = true;
  }
  function eraseDraft() {
    resetNumbers();
    phone.value = draft.value = '';
    get('#translated').textContent = '';
    get('#translation').hidden = true;
  }
  phone.oninput = resetNumbers;
  composer.ontoggle = () => {
    if (!composer.open) {
      resetNumbers();
      if (recognition && dictatingDraft) stopMic();
    }
  };
  numbers.onchange = () => {
    if (!numbers.value) return;
    phone.value = numbers.value;
    resetNumbers();
    phone.focus();
  };
  contact.onclick = async () => {
    if (paused || contact.hidden || !composer.open) return;
    interrupt();
    stopScreen();
    resetNumbers();
    phone.value = '';
    const ticket = selection;
    try {
      const picked = await navigator.contacts.select(['tel'],{multiple:false});
      if (ticket!==selection || paused || !composer.open) return;
      const options = picked.length===1 && Array.isArray(picked[0].tel) ?
        [...new Set(picked[0].tel.filter(n=>typeof n==='string' && n.trim().startsWith('+') && internationalNumber(n)))] : [];
      if (!options.length) return report('Enter a number with its country code.');
      numbers.add(new Option('Choose a number',''));
      for (const value of options) numbers.add(new Option(value,value));
      numbers.hidden = false;
      numbers.focus();
    } catch {
      if (ticket===selection) report('No contact chosen. Enter a number manually.');
    }
  };
  get('#erase-draft').onclick = () => { interrupt(); eraseDraft(); report('Draft cleared.'); };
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
  let mutedBeforeLive = false;
  let historyTurns = [];
  let closeLive, liveState = '', checkLive;
  const live = get('#live');
  const pageTitle = document.title;
  let backgroundTask;
  const notifyReady = get('#notify-ready');
  let notice, permissionRequest = 0;
  notifyReady.hidden = !window.isSecureContext || !window.Notification?.requestPermission;
  function dismissNotice() {
    notice?.close();
    notice = null;
  }
  function disableNotices() {
    permissionRequest++;
    dismissNotice();
    notifyReady.disabled = false;
    notifyReady.setAttribute('aria-pressed','false');
    notifyReady.textContent = 'Notify when a reply is ready';
  }
  notifyReady.onclick = async () => {
    if (notifyReady.getAttribute('aria-pressed')==='true') return disableNotices();
    const id = ++permissionRequest;
    notifyReady.disabled = true;
    try {
      const permission = await Notification.requestPermission();
      if (id!==permissionRequest) return;
      if (permission!=='granted') return report('Notifications off. Check the tab for progress.');
      notifyReady.setAttribute('aria-pressed','true');
      notifyReady.textContent = 'Turn off reply notifications';
    } catch {
      if (id===permissionRequest) report('Notifications unavailable. Check the tab for progress.');
    } finally {
      if (id===permissionRequest) notifyReady.disabled = false;
    }
  };
  function finishTask(controller, state) {
    if (backgroundTask !== controller) return;
    backgroundTask = null;
    get('#task').hidden = true;
    get('#task-state').textContent = '';
    document.title = document.hidden ? state+' · '+pageTitle : pageTitle;
    if (document.hidden && state==='Reply ready' && notifyReady.getAttribute('aria-pressed')==='true') {
      try {
        notice = new Notification('Spici Fly High',{body:'Your reply is ready.',silent:true});
        notice.onclick = ()=>{ window.focus(); dismissNotice(); };
      } catch {
        disableNotices();
        notifyReady.hidden = true;
      }
    }
    record('Background reply · '+state);
  }
  get('#cancel-task').onclick = () => {
    if (!backgroundTask) return;
    interrupt();
    report('Cancelled on this device.');
  };
  const caption = get('#caption');
  const pinLive = get('#pin-live');
  let floating, pinGeneration = 0;
  function panelVisible() {
    return floating && !floating.closed && floating.document.visibilityState==='visible';
  }
  function closePanel() {
    pinGeneration++;
    const previous = floating;
    floating = null;
    previous?.close();
  }
  pinLive.onclick = async () => {
    if (!closeLive || document.hidden || floating || !window.documentPictureInPicture) return;
    const ticket = ++pinGeneration;
    pinLive.disabled = true;
    try {
      const panel = await window.documentPictureInPicture.requestWindow({width:360,height:180});
      if (ticket!==pinGeneration || !closeLive) { panel.close(); return; }
      floating = panel;
      const doc = panel.document;
      doc.title = 'Spici Fly High';
      const style = doc.createElement('style');
      style.textContent = 'body{margin:12px;background:#101731;color:white;font:16px system-ui;text-align:center}output{display:block;margin:12px}button{font:inherit;border:0;border-radius:16px;padding:12px;margin:4px;background:#97f1ea;color:#071727}button:last-child{background:#ab193f;color:white}';
      doc.head.append(style);
      const state = doc.createElement('output');
      state.id = 'voice-status';
      doc.body.append(state);
      for (const id of ['mute','pause','stop']) {
        const control = doc.createElement('button');
        control.textContent = get('#'+id).textContent;
        control.onclick = ()=>{ if (floating===panel) get('#'+id).click(); };
        doc.body.append(control);
      }
      const revoke = ()=>{
        if (floating===panel) endLive();
      };
      panel.addEventListener('pagehide',revoke,{once:true});
      doc.addEventListener('visibilitychange',()=>{ if (doc.hidden) revoke(); });
      doc.addEventListener('keydown',escapeStop);
      if (!panelVisible()) revoke();
      else render();
    } catch {
      if (ticket===pinGeneration) {
        closePanel();
        report('Floating panel unavailable. Keep this tab visible.');
      }
    } finally { pinLive.disabled=false; }
  };
  function endLive() {
    closePanel();
    closeLive?.();
    closeLive = null;
    // Live voice unmutes for its replies only. Never clear a Mute or Stop made meanwhile.
    muted ||= mutedBeforeLive;
    mutedBeforeLive = false;
    liveState = '';
    caption.textContent = '';
    caption.hidden = true;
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
      mutedBeforeLive = muted;
      muted = false;
      closeLive = startLive({
        language:lang.value,hasHistory:!!historyTurns.length,ended,
        caption:text=>{
          caption.textContent = text;
          caption.hidden = !text;
        },
        status:state=>{ liveState = state; render(); },
        command:text=>{
          const action = intent(text);
          if (!['stop','pause','mute'].includes(action)) return false;
          run(text);
          return true;
        },
        answer:async (text,signal,detected)=>{
          const selected = get('#follow-language').checked ? detected : lang.value;
          const reply = await converse(text,historyTurns,selected,signal,()=>{});
          if (signal.aborted) return;
          append(text);
          append(reply);
          historyTurns = [...historyTurns,{role:'user',text},{role:'assistant',text:reply}].slice(-8);
          return reply;
        }
      });
      render();
    } catch { if (!pending.signal.aborted) ended(); }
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
  let proposed = [];
  let planner;
  const checkPlan=get('#check-plan');
  const still = get('#still'), review = get('#review');
  const cover = get('#cover'), grid = get('#cover-grid');
  function editingImage(editing) {
    grid.hidden = get('#cover-help').hidden = !editing;
    get('#locate').disabled = editing;
    cover.setAttribute('aria-expanded',String(editing));
    cover.textContent = editing ? 'Finish editing' : 'Cover private areas';
  }
  cover.onclick = ()=>editingImage(grid.hidden);
  for (let row=0;row<4;row++) for (let col=0;col<6;col++) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.setAttribute('aria-label','Cover row '+(row+1)+', column '+(col+1));
    tile.onclick = ()=>{
      if (review.hidden || grid.hidden || cover.hidden) return;
      const ctx = still.getContext('2d');
      const w = still.width/6, h = still.height/4;
      // Replace source pixels before JPEG encoding. Include a margin at tile edges.
      ctx.fillStyle = '#000';
      ctx.fillRect(Math.floor(col*w)-2,Math.floor(row*h)-2,Math.ceil(w)+5,Math.ceil(h)+5);
      tile.disabled = true;
    };
    grid.append(tile);
  }
  function resetAssistance() {
    proposed = [];
    still.width = still.height = 1;
    editingImage(false);
    cover.hidden = false;
    for (const tile of grid.children) tile.disabled = false;
    get('#question').textContent = get('#translated').textContent = '';
    review.hidden = get('#use-plan').hidden = get('#translation').hidden = true;
    get('#locate').hidden = false;
  }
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
  function record(label) {
    // Fixed operation labels only, never drafts, recipients or provider output.
    const actions = get('#actions');
    const item = document.createElement('li');
    item.textContent = new Date().toLocaleTimeString()+' · '+label;
    actions.prepend(item);
    if (actions.childElementCount>20) actions.lastElementChild.remove();
    get('#history').hidden = false;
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
    get('#pin-controls').hidden = !closeLive || liveState==='Connecting' || !!floating ||
      !window.documentPictureInPicture?.requestWindow;
    if (panelVisible()) {
      const state = floating.document.getElementById('voice-status');
      if (state) state.textContent = 'Microphone on · '+liveState;
    }
    get('#activity').textContent = liveState || (paused ? 'Paused' : recognition ? 'Listening' : speech ? 'Speaking' : 'Ready');
    get('#bubble').classList.toggle('active',!!(recognition || speech || closeLive));
    get('#reading').hidden = mode.value !== 'background';
    mic.disabled = !Recognition || paused;
    mic.textContent = recognition ? 'Stop listening' : 'Dictate';
    mic.setAttribute('aria-pressed',String(!!recognition));
    draftMic.disabled = !Recognition || paused;
    draftMic.textContent = recognition && dictatingDraft ? 'Stop listening' : 'Dictate draft';
    draftMic.setAttribute('aria-pressed',String(!!recognition && dictatingDraft));
    contact.disabled = paused;
    get('#screen').disabled = paused || !navigator.mediaDevices?.getDisplayMedia;
  }
  function stopMic() {
    const active = recognition;
    recognition = null;
    active?.abort();
    render();
  }
  function interrupt() {
    if (backgroundTask) finishTask(backgroundTask,'Cancelled');
    resetAssistance();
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
    eraseDraft();
    composer.open = false;
    input.value = '';
    log.replaceChildren();
    get('#actions').replaceChildren();
    get('#history').hidden = true;
    get('#history').open = false;
  }
  function stop() {
    disableNotices();
    planner=null;
    checkPlan.hidden=true;
    get('#assist').hidden = get('#translate').hidden = true;
    checkLive?.abort();
    get('#live-panel').hidden = true;
    if (!get('#quick').hidden) get('#bubble').click();
    stopScreen();
    paused = online.checked = false;
    muted = true;
    mode.value = 'dry';
    lastEscape = -Infinity;
    clear();
    document.title = pageTitle;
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
      if (closeLive && panelVisible()) stopMic();
      else if (mode.value === 'background' && (speech || backgroundTask)) stopMic();
      else interrupt();
      stopScreen();
    } else {
      dismissNotice();
      if (!backgroundTask) document.title = pageTitle;
    }
  });
  function escapeStop(event) {
    if (event.key !== 'Escape' || event.repeat || get('#preview').hidden) return;
    const now=performance.now();
    if (now - lastEscape < 600) stop();
    else lastEscape = now;
  }
  document.addEventListener('keydown',escapeStop);
  online.onchange = async () => {
    disableNotices();
    planner=null;
    checkPlan.hidden=true;
    interrupt();
    historyTurns = [];
    checkLive?.abort();
    get('#live-panel').hidden = true;
    get('#assist').hidden = get('#translate').hidden = true;
    if (!online.checked || location.protocol !== 'https:') return;
    const {signal} = checkLive = new AbortController();
    connectPlanner(signal).then(check=>{
      if (!signal.aborted) { planner=check; checkPlan.hidden=false; }
    }).catch(()=>{});
    fetch('/api/fly-high/assist',{signal,cache:'no-store'}).then(async res=>{
      if (res.ok && (await res.json()).available === true && !signal.aborted) {
        get('#assist').hidden = get('#translate').hidden = false;
      }
    }).catch(()=>{});
    if (!window.AudioWorkletNode || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const res = await fetch('/api/fly-high/live-ready',{signal,cache:'no-store'});
      if (res.ok && (await res.json()).live === true && !signal.aborted) get('#live-panel').hidden = false;
    } catch { /* Text and dictation remain available. */ }
  };
  mode.onchange = ()=>{disableNotices(); interrupt();};
  lang.onchange = interrupt;
  get('#clear').onclick = clear;
  get('#mute').onclick = () => {
    if (closeLive) { muted = true; endLive(); return; }
    muted = !muted;
    if (muted) silence();
    render();
  };
  get('#pause').onclick = () => {
    paused = !paused;
    if (paused) { interrupt(); resetNumbers(); stopScreen(); }
    render();
    report(paused ? 'Paused. Active work cancelled.' : 'Ready');
  };
  mic.onclick = () => dictate(false);
  draftMic.onclick = () => dictate(true);
  function dictate(toDraft) {
    if (recognition) return stopMic();
    interrupt();
    dictatingDraft = toDraft;
    try {
      const rec = recognition = new Recognition();
      rec.lang = locale();
      rec.onresult = event => {
        if (rec !== recognition) return;
        const text = event.results[0][0].transcript.trim().slice(0,800);
        const action = intent(text);
        if (action==='stop') return stop();
        if (toDraft) {
          const combined = [draft.value.trim(),text].filter(Boolean).join(' ');
          if (combined.length>800) return report('Draft full. Shorten it before dictating again.');
          draft.value = combined;
          report('Review the draft. Nothing has been shared with WhatsApp.');
        }
        else if (['mute','pause','resume','language','mode','te','hi','en','guide','dry','compose'].includes(action)) run(text);
        else { input.value = text; report('Review the transcript, then press Run.'); }
      };
      rec.onend = () => { if (rec === recognition) { recognition = null; render(); } };
      rec.onerror = () => { if (rec === recognition) report('Dictation unavailable. Try typing.'); };
      rec.start();
      render();
    } catch { recognition = null; render(); report('Dictation unavailable.'); }
  }
  const targets = new Map([['theme','#theme'],['screen','#screen'],['whatsapp','#whatsapp']]);
  function offerSteps(steps) {
    proposed=steps;
    if (!steps.length) return;
    const button=get('#use-plan');
    button.textContent='Review · '+steps.map(id=>get(targets.get(id)).textContent).join(' → ');
    button.hidden=false;
  }
  checkPlan.onclick=async ()=>{
    if (!planner || paused || !online.checked) return;
    const command=input.value.trim();
    if (!plan(command).length) return report('Try “Change theme then open WhatsApp”.');
    if (!confirm('Send these steps to Spici for a read-only check?\n\n'+command)) return;
    interrupt();
    const current=request=new AbortController();
    report('Checking steps…');
    try {
      const steps=await planner(command,current.signal);
      if (request!==current) return;
      offerSteps(steps);
      record('MCP · preview verified');
      report('Steps verified. Review before continuing.');
    } catch {
      if (request===current) report('Unable to verify the plan. No action taken.');
    } finally {
      if (request===current) request=null;
    }
  };
  get('#freeze').onclick = () => {
    const preview = get('canvas');
    if (paused || preview.hidden || !input.value.trim()) return report('Start screen preview and enter a question first.');
    interrupt();
    still.width = preview.width;
    still.height = preview.height;
    get('#still-area').style.width = Math.min(1000,55*still.width/still.height)+'vh';
    still.getContext('2d').drawImage(preview,0,0);
    stopScreen();
    get('#question').textContent = input.value.trim();
    review.hidden = false;
    get('#discard').focus();
  };
  get('#discard').onclick = interrupt;
  get('#use-plan').onclick = () => {
    const steps = proposed;
    interrupt();
    if (steps.length && !paused && online.checked) present(steps);
  };
  get('#accept-draft').onclick = () => {
    get('#draft').value = get('#translated').textContent;
    resetAssistance();
  };
  get('#draft').addEventListener('input',()=>{ get('#translation').hidden = true; });
  get('#translate').onclick = ()=>ask('translate');
  get('#locate').onclick = ()=>ask('locate');
  get('#plan-task').onclick = ()=>ask('plan');
  async function ask(kind) {
    if (paused || !online.checked || get('#assist').hidden) return;
    const text = (kind==='translate' ? get('#draft').value : kind==='locate' ? get('#question').textContent : input.value).trim();
    if (!text) return report('Enter text first.');
    const body = {kind,text,language:lang.value};
    if (kind==='locate') {
      if (review.hidden || !grid.hidden || get('#locate').hidden || request) return;
      const image = still.toDataURL('image/jpeg',0.8);
      if (!image.startsWith('data:image/jpeg;base64,') || image.length>600020) return report('Frame too large. Try a smaller window.');
      body.jpeg = image.split(',')[1];
      cover.hidden = true;
      get('#locate').hidden = true;
    } else {
      if (!confirm('Share this text with Spici and Google for '+(kind==='plan'?'planning':'translation')+'?\n\n'+text)) return;
      interrupt();
    }
    const current = request = new AbortController();
    report('Waiting for Spici…');
    record(kind+' · requested');
    try {
      const result = await assist(body,current.signal,state=>{ if (request===current) report(state); });
      if (request!==current) return;
      if (kind==='translate') {
        if (text!==get('#draft').value.trim()) return report('Draft changed. Translate it again.');
        get('#translated').textContent = result.text;
        get('#translation').hidden = false;
      } else if (kind==='locate') {
        if (result.box.length) {
          const [top,left,bottom,right] = result.box;
          const ctx = still.getContext('2d');
          ctx.strokeStyle = '#ffab18';
          ctx.lineWidth = 4;
          ctx.strokeRect(left*still.width/1000,top*still.height/1000,(right-left)*still.width/1000,(bottom-top)*still.height/1000);
        }
        get('#question').textContent = result.text;
      } else {
        append('Suggested plan · '+result.text);
        offerSteps(result.steps);
      }
      report('Review the suggestion. No action taken.');
      record(kind+' · suggestion ready');
    } catch {
      if (request===current) report('Request unavailable. No action taken.');
    } finally {
      if (request===current) request = null;
    }
  }
  get('#handoff').onclick = () => {
    const number = internationalNumber(phone.value);
    const message = get('#draft').value.trim();
    if (paused || mode.value !== 'drive') return report('Select Drive and resume to share a draft.');
    if (!number || !message) return report('Check the number and draft.');
    interrupt();
    stopScreen();
    if (!confirm('Share this draft with WhatsApp for +' + number + '?\n\n' + message)) return;
    record('WhatsApp draft · handoff approved');
    window.open('https://wa.me/'+number+'?text='+encodeURIComponent(message),'_blank','noopener,noreferrer');
  };
  next.onclick = () => {
    if (!queue.length || paused) return;
    if (mode.value==='guide') return guideNext();
    if (mode.value!=='drive') return;
    const id = queue[0];
    const target = get(targets.get(id));
    if (target.disabled || !confirm(target.textContent+'?')) {
      record(id+' · cancelled');
      interrupt();
      return report('Plan cancelled');
    }
    queue.shift();
    next.hidden = !queue.length;
    if (queue.length) next.textContent = 'Next · '+get(targets.get(queue[0])).textContent;
    append('Requested · '+target.textContent);
    record(id+' · approved');
    target.click();
  };
  function guideNext() {
    get('.highlight')?.classList.remove('highlight');
    const id = queue.shift();
    const target = get(targets.get(id));
    next.hidden = !queue.length;
    if (queue.length) next.textContent = 'Guide next · '+get(targets.get(queue[0])).textContent;
    if (target.disabled) return report('Control unavailable in this browser.');
    target.classList.add('highlight');
    target.focus();
    record(id+' · highlighted');
    report('Select the highlighted control · '+target.textContent);
  }
  function present(steps) {
    if (mode.value === 'background') return report('Choose Guide or Drive for actions. Background only handles replies.');
    const target = get(targets.get(steps[0]));
    if (target.disabled) return report('Unavailable in this browser.');
    const label = steps.map(step=>get(targets.get(step)).textContent).join(' → ');
    if (mode.value === 'dry') return append('Preview · '+label);
    queue = steps;
    if (mode.value === 'guide') return guideNext();
    return next.click();
  }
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
    if (action==='compose') {
      composer.open = true;
      (phone.value ? draft : phone).focus();
      return report('Choose a recipient and review your draft before sharing.');
    }
    if (action === 'language' || action === 'mode') return (action === 'mode' ? mode : lang).focus();
    if (['en','te','hi'].includes(action)) { lang.value = action; return; }
    if (['dry','guide','drive','background'].includes(action)) { disableNotices(); mode.value = action; render(); return; }
    const steps = plan(text);
    if (steps.length) return present(steps);
    if (!online.checked) return report('Unknown local command. Enable online chat to ask Spici AI.');
    const background = mode.value === 'background';
    if (background && !confirm('Send this question and recent online context to Spici AI and continue while this tab is hidden?\n\n'+text)) {
      input.value = text;
      return report('Question not sent.');
    }
    const current = request = new AbortController();
    if (background) {
      stopScreen();
      backgroundTask = current;
      get('#task-state').textContent = 'Waiting for a reply…';
      get('#task').hidden = false;
      document.title = 'Working · '+pageTitle;
      record('Background reply · approved');
    }
    append(text);
    const row = append('…');
    let timedOut = false;
    const timeout = setTimeout(()=>{
      if (request !== current) return;
      timedOut = true;
      if (background) finishTask(current,'Timed out');
      current.abort();
      request = null;
      row.textContent = 'Reply timed out.';
      report('Reply timed out. Try again.');
    },120000);
    report('Waiting for Spici AI…');
    try {
      const reply = await converse(text,historyTurns,lang.value,current.signal,count=>{
        if (request === current) row.textContent = 'Receiving reply… ' + count;
        if (backgroundTask === current) get('#task-state').textContent = 'Receiving reply · '+count;
      });
      if (request !== current) return;
      row.textContent = reply;
      log.scrollTop = log.scrollHeight;
      historyTurns = [...historyTurns,{role:'user',text},{role:'assistant',text:reply}].slice(-8);
      report('Ready');
      if (background) finishTask(current,'Reply ready');
      else speak(reply);
    } catch {
      if (background) finishTask(current,'Unavailable');
      if (request === current) { row.textContent = 'Chat unavailable.'; report('Try again or use local commands.'); }
    } finally {
      clearTimeout(timeout);
      if (request === current) request = null;
      else if (row.isConnected && !timedOut) row.textContent = 'Cancelled';
    }
  }
  get('form').onsubmit = event => {
    event.preventDefault();
    const text = input.value.trim();
    input.value = '';
    if (text) run(text);
  };
})();