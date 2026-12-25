import {intent,converse,plan,assist,internationalNumber,connectPlanner} from './core.mjs';
import {screenPreview} from './screen.mjs';
import {validBridgeToken,sendBridgeAction} from '../fly-high-island/bridge.mjs?v=3';
(() => {
  const get = selector => document.querySelector(selector);
  const orb = get('.orb');
  for (const height of [33,66,100,66,33]) {
    const bar = document.createElement('i');
    bar.style.height = height + '%';
    bar.style.animationDelay = -height / 20 + 's';
    orb.append(bar);
  }
  const scheme = matchMedia('(prefers-color-scheme: light)');
  let appearance = 'auto';
  function theme(choice) {
    appearance = choice;
    const light = choice === 'auto' ? scheme.matches : choice === 'light';
    document.documentElement.classList.toggle('light', light);
    get('#theme').textContent = light ? 'Dark theme' : 'Light theme';
    for (const button of document.querySelectorAll('[data-theme]')) {
      button.setAttribute('aria-pressed', String(button.dataset.theme === choice));
    }
  }
  theme(appearance);
  scheme.addEventListener('change',()=>theme(appearance));
  get('#theme').onclick = () => theme(document.documentElement.classList.contains('light') ? 'dark' : 'light');
  for (const button of document.querySelectorAll('[data-theme]')) button.onclick=()=>theme(button.dataset.theme);
  get('#back').onclick = event => {
    if (document.referrer && new URL(document.referrer).origin === location.origin && history.length > 1) {
      event.preventDefault();
      history.back();
    }
  };


  const input = get('#command'), log = get('#log'), lang = get('#lang'), mode = get('#mode');
  const mic = get('#mic'), synth = window.speechSynthesis;
  const online = { checked: false, onchange: null };
  // Pure BYOK: encrypted on device via Web Crypto AES-GCM (non-extractable key in IndexedDB).
  const BYOK_SERVICES = [
    { id: 'openai', name: 'OpenAI', model: 'gpt-6.1-terra', url: 'https://api.openai.com/v1/chat/completions', rx: /^sk-(?:proj|svcacct|admin)-/ },
    { id: 'gemini', name: 'Google', model: 'gemini-2.5-flash', url: 'https://generativelanguage.googleapis.com/v1beta/models/', rx: /^(?:AIza|AQ\.)/ },
    { id: 'openrouter', name: 'OpenRouter', model: 'openai/gpt-4o-mini', url: 'https://openrouter.ai/api/v1/chat/completions', rx: /^sk-or-/ },
    { id: 'vercel', name: 'Vercel', model: 'openai/gpt-4o-mini', url: 'https://ai-gateway.vercel.sh/v1/chat/completions', rx: /^vck_/ },
    { id: 'deepseek', name: 'DeepSeek', model: 'deepseek-chat', url: 'https://api.deepseek.com/chat/completions', rx: null },
    { id: 'trustedrouter', name: 'TrustedRouter', model: 'anthropic/claude-haiku-5.5', url: 'https://api.trustedrouter.com/v1/chat/completions', rx: /^tr[-_]/ },
    { id: 'aimlapi', name: 'AI/ML API', model: 'openai/gpt-4o-mini', url: 'https://api.aimlapi.com/v1/chat/completions', rx: null },
  ];
  let byok = null; // { id, name, model, key } held only in memory after decrypt
  const idbOpen = () => new Promise((resolve, reject) => {
    if (!window.indexedDB || !crypto?.subtle) return reject(Error('no-crypto'));
    const req = indexedDB.open('fly-high-byok', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  async function idbGet(k) {
    const db = await idbOpen();
    return new Promise((res, rej) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  }
  async function idbSet(k, v) {
    const db = await idbOpen();
    return new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  }
  async function idbDel(k) {
    const db = await idbOpen();
    return new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  }
  async function byokCryptoKey() {
    let ck = await idbGet('ck');
    if (!ck) {
      ck = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await idbSet('ck', ck);
    }
    return ck;
  }
  async function saveByok(svc, rawKey) {
    byok = { id: svc.id, name: svc.name, model: svc.model, url: svc.url, key: rawKey };
    online.checked = true;
    try {
      const ck = await byokCryptoKey();
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, ck, new TextEncoder().encode(JSON.stringify(byok)));
      await idbSet('enc', { iv, ct });
    } catch { /* Memory-only fallback if storage is blocked. */ }
    render();
  }
  async function loadByok() {
    try {
      const ck = await idbGet('ck');
      const enc = await idbGet('enc');
      if (!ck || !enc) return;
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: enc.iv }, ck, enc.ct);
      const parsed = JSON.parse(new TextDecoder().decode(pt));
      if (parsed?.id && parsed?.key) { byok = parsed; online.checked = true; render(); }
    } catch { /* Ignore corrupted/missing key. */ }
  }
  async function clearByok() {
    byok = null;
    online.checked = false;
    try { await idbDel('enc'); } catch {}
    render();
  }
  async function askByok(text, turns, language, signal) {
    if (!byok?.key) throw Error('No API key');
    const sys = 'You are Fly High, a concise assistant. Reply briefly in ' + (language === 'te' ? 'Telugu' : language === 'hi' ? 'Hindi' : 'English') + '.';
    if (byok.id === 'gemini') {
      const contents = [...turns.slice(-6).map(t => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.text }] })), { role: 'user', parts: [{ text }] }];
      const res = await fetch(byok.url + encodeURIComponent(byok.model) + ':generateContent', {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': byok.key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents }),
      });
      if (!res.ok) throw Error('Provider returned ' + res.status);
      const json = await res.json();
      const out = json.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
      if (!out) throw Error('Empty reply');
      return out;
    }
    const messages = [{ role: 'system', content: sys }, ...turns.slice(-6).map(t => ({ role: t.role, content: t.text })), { role: 'user', content: text }];
    const res = await fetch(byok.url, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + byok.key },
      body: JSON.stringify({ model: byok.model, messages }),
    });
    if (!res.ok) throw Error('Provider returned ' + res.status);
    const json = await res.json();
    const out = json.choices?.[0]?.message?.content?.trim();
    if (!out) throw Error('Empty reply');
    return out;
  }
  const byokDialog = get('#byok-dialog'), byokKey = get('#byok-key'), byokChips = get('#byok-chips'), byokStatus = get('#byok-status'), byokSave = get('#byok-save');
  let byokChosen = null;
  const chipBtns = BYOK_SERVICES.map(s => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = s.name;
    b.onclick = () => { byokChosen = s; syncByok(); };
    byokChips.append(b);
    return { s, b };
  });
  function syncByok() {
    const val = byokKey.value.trim();
    byokKey.type = val ? 'password' : 'text';
    const auto = BYOK_SERVICES.find(s => s.rx && s.rx.test(val));
    if (auto) byokChosen = auto;
    for (const c of chipBtns) {
      c.b.setAttribute('aria-pressed', String(byokChosen === c.s));
      c.b.style.outline = byokChosen === c.s ? '2px solid var(--blue)' : 'none';
    }
    byokStatus.textContent = byokChosen ? byokChosen.name + ' · ' + byokChosen.model : '';
    byokSave.disabled = !val || !byokChosen;
  }
  byokKey.oninput = syncByok;
  get('#add-api-key').onclick = () => { byokKey.value = ''; byokChosen = null; syncByok(); byokDialog.showModal(); byokKey.focus(); };
  get('#byok-cancel').onclick = () => byokDialog.close();
  byokSave.onclick = async () => {
    const val = byokKey.value.trim();
    if (!val || !byokChosen) return;
    byokSave.disabled = true;
    byokStatus.textContent = 'Saving encrypted on this device…';
    await saveByok(byokChosen, val);
    byokKey.value = '';
    byokDialog.close();
    report(byokChosen.name + ' API key saved on this device.');
  };
  get('#byok-clear').onclick = async () => { await clearByok(); report('API key removed.'); };
  const draftMic = get('#draft-mic'), draft = get('#draft'), phone = get('#phone');
  const contact = get('#contact'), numbers = get('#numbers'), composer = get('#composer');
  const form=get('form'), askBar=get('#ask'), menu=get('#menu');
  function navigation(open) {
    get('#sidebar').classList.toggle('open',open);
    menu.setAttribute('aria-expanded',String(open));
    get('#shade').hidden=!open;
  }
  menu.onclick=()=>navigation(true);
  get('#shade').onclick=()=>navigation(false);
  function show(page) {
    navigation(false);
    quickMenu(false);
    for (const view of document.querySelectorAll('[data-view]')) view.hidden=view.dataset.view!==page;
    for (const button of document.querySelectorAll('#sidebar [data-page]')) {
      if (button.dataset.page===page) button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    }
    const slot=get(page==='tasks' ? '#task-entry' : '#home-entry');
    if (form.parentNode!==slot) {
      slot.before(log);
      slot.append(form);
    }
    get('#workspace').scrollTop=0;
    if (page==='home' || page==='tasks') log.scrollTop=log.scrollHeight;
    if (page==='activity') get('#history').open=true;
  }
  for (const button of document.querySelectorAll('[data-page]')) button.onclick=()=>show(button.dataset.page);
  function openTask(id,field) {
    show('tasks');
    get(id).open=true;
    get(field).focus();
  }
  get('#note').onclick=()=>openTask('#notes','#note-text');
  get('#video').onclick=()=>openTask('#videos','#search');
  get('#search-video').onclick=()=>{
    const query=get('#search').value.trim();
    if (!query) return get('#search').focus();
    window.open('https://www.youtube.com/results?search_query='+encodeURIComponent(query),'_blank','noopener,noreferrer');
    record('Video search · opened');
  };
  get('#search').onkeydown=event=>{ if (event.key==='Enter' && !event.isComposing) get('#search-video').click(); };
  function download(name,text) {
    if (!text.trim()) return report('Nothing to download yet.');
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
    link.download=name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  get('#save-note').onclick=()=>download('Fly High note.txt',get('#note-text').value);
  get('#download').onclick=()=>download('Fly High activity.txt',Array.from(get('#actions').children,item=>item.textContent).join('\n'));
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
  const pairing=get('#pair'), code=get('#pair-code'), drive=get('#desktop-drive');
  let windowsKey='', pairingRequest, desktopRequest, activityTimer, lastActivitySeq=0;
  const companion=get('#companion'), desktopHelp=get('#desktop-help'), standardHelp=desktopHelp.textContent;
  for (const button of companion.querySelectorAll('[data-panel]')) button.onclick=async()=>{
    const key=windowsKey;
    if (!key || companion.hidden) return;
    try {
      const result=await sendBridgeAction(key,'open_panel',{panel:button.dataset.panel});
      if (!result.ok) throw Error();
      if (key===windowsKey) report('Opened '+button.textContent+' on Windows.');
    } catch { if (key===windowsKey) disconnect(); }
  };
  get('#site-origin').textContent=location.origin;
  drive.checked=false;
  function cancelDesktop() {
    if (!desktopRequest) return;
    desktopRequest.abort();
    desktopRequest=null;
    if (windowsKey) sendBridgeAction(windowsKey,'cancel_task').catch(()=>{});
  }
  function stopActivityPoll() {
    clearInterval(activityTimer);
    activityTimer=null;
    lastActivitySeq=0;
  }
  function startActivityPoll() {
    stopActivityPoll();
    const key=windowsKey;
    if (!key) return;
    activityTimer=setInterval(async()=>{
      if (windowsKey!==key || companion.hidden) return stopActivityPoll();
      try {
        const res=await sendBridgeAction(key,'activity',{since:lastActivitySeq},{timeoutMs:2500});
        if (!res?.ok || windowsKey!==key) return;
        if (Number.isInteger(res.lastSeq)) lastActivitySeq=res.lastSeq;
        for (const ev of res.events || []) {
          if (ev?.kind && ['done','error','cancelled','paused','resumed','stopped'].includes(ev.kind)) {
            record('Desktop · '+ev.kind+(ev.text ? ' — '+ev.text : ''));
            report('Desktop: '+(ev.text || ev.kind));
          }
        }
      } catch { /* Transient poll failures must not kill an idle link. */ }
    },2000);
  }
  function disconnect(stopWindows=false) {
    stopActivityPoll();
    pairingRequest?.abort();
    pairingRequest=null;
    cancelDesktop();
    if ((stopWindows || !companion.hidden) && windowsKey) sendBridgeAction(windowsKey,'stop').catch(()=>{});
    companion.hidden=true;
    desktopHelp.textContent=standardHelp;
    code.value=windowsKey='';
    pairing.disabled=drive.checked=code.hidden=false;
    drive.disabled=true;
    pairing.textContent='Connect Windows';
    get('#pair-status').textContent='Disconnected';
    render();
  }
  pairing.onclick=async ()=>{
    if (windowsKey) return disconnect();
    const key=code.value.trim();
    code.value='';
    if (!validBridgeToken(key)) return report('Enter the pairing token shown in the Windows app.');
    const current=pairingRequest=new AbortController();
    pairing.disabled=true;
    try {
      const state=await sendBridgeAction(key,'ping',{},{signal:current.signal,timeoutMs:12000});
      if (current.signal.aborted) return;
      if (!state.ok || state.platform!=='windows' || !state.desktop) throw Error();
      windowsKey=key;
      companion.hidden=state.companion!=='fly-high';
      if (!companion.hidden) desktopHelp.textContent='Enable Drive and start a request with “Desktop,” to send any Fly High command, including Hinglish, to the desktop app for review. Try “Desktop, screenshot lo”. Stop disconnects Windows.';
      code.hidden=true;
      drive.disabled=false;
      pairing.textContent='Disconnect';
      get('#pair-status').textContent='Connected to Fly High for Windows';
      report(companion.hidden ? 'Connected. Enable desktop steps and select Drive in Windows.' : 'Connected. Enable desktop steps to send commands for review.');
      if (!companion.hidden) {
        lastActivitySeq=Number.isInteger(state.lastSeq) ? state.lastSeq : 0;
        startActivityPoll();
      }
      render();
    } catch {
      if (!current.signal.aborted) report('Check the Windows app, pairing token, site origin and local network permission.');
    } finally {
      if (current===pairingRequest) { pairing.disabled=false; pairingRequest=null; }
    }
  };
  drive.onchange=()=>{
    cancelDesktop();
    if (drive.checked) { mode.value='drive'; mode.onchange(); }
    report(drive.checked ? 'Desktop Drive enabled for this connection.' : 'Desktop Drive disabled.');
  };
  function desktopCommand(text) {
    if (!companion.hidden && planningPrefix.test(text)) return true;
    return /^(?:(?:please|desktop|windows)[ ,:]+)*(?:(?:open|start|launch|switch to) (?:notepad|calculator|whatsapp)\b|(?:type|enter text|click|press|focus|scroll|snap|tile) |(?:maximize|minimize|restore)(?: window)?\b|(?:నోట్‌ప్యాడ్|నోట్ ప్యాడ్|క్యాలిక్యులేటర్|नोटपैड|कैलकुलेटर) |(?:టైప్|క్లిక్|टाइप|क्लिक) )/iu.test(text.trim());
  }
  const desktopEnabled=()=>windowsKey && drive.checked && mode.value==='drive' && !paused;
  const planningPrefix=/^(?:desktop|డెస్క్‌టాప్|डेस्कटॉप)[ ,:]+/iu;
  const ordinarySteps=new Set(['open notepad','open calculator','switch to notepad','switch to calculator',
    'maximize window','minimize window','restore window','snap left','snap right','scroll up','scroll down']);
  async function executeDesktop(text,signal) {
    if (!desktopEnabled() || signal?.aborted || desktopRequest) return 'Desktop Drive is unavailable or busy.';
    const task=desktopRequest=new AbortController();
    const cancel=()=>{ if (task===desktopRequest) cancelDesktop(); };
    signal?.addEventListener('abort',cancel,{once:true});
    report('Running on Windows…');
    try {
      const result=await sendBridgeAction(windowsKey,'desktop_task',{text},{signal:task.signal});
      if (task.signal.aborted) return 'Cancelled.';
      const label=result.submitted ? 'Submitted. Check Activity in Fly High on Windows.' : result.ok ? 'Windows completed '+Number(result.steps)+' step(s).' :
        ({drive:'Select Drive in Windows first.',target:'Select a Windows target or open an app first.',busy:'A desktop task is in progress.',cancelled:'Desktop task cancelled.',unsupported:'Unsupported desktop command. No steps started.',blocked:'The requested control is unavailable or protected.'})[result.reason] || 'Windows stopped the task.';
      record(result.submitted ? 'Desktop · submitted' : result.ok ? 'Desktop · completed' : 'Desktop · stopped');
      report(label);
      return label;
    } catch {
      if (task.signal.aborted) return 'Cancelled.';
      disconnect();
      report('Windows disconnected. Check progress there before retrying.');
      return 'Windows disconnected.';
    } finally {
      signal?.removeEventListener('abort',cancel);
      if (desktopRequest===task) desktopRequest=null;
    }
  }
  const prefKey = 'fly-high.ui.v1';
  get('#forget').onclick = () => {
    try { localStorage.removeItem(prefKey); report('Saved preferences removed.'); }
    catch { report('Storage unavailable.'); }
  };
  get('#remember').onclick = () => {
    try {
      localStorage.setItem(prefKey,JSON.stringify({lang:lang.value,appearance,expires:Date.now()+604800000}));
      report('Theme and language saved for seven days.');
    } catch { report('Storage unavailable.'); }
  };
  try {
    const saved = JSON.parse(localStorage.getItem(prefKey));
    if (saved && saved.expires > Date.now() && ['en','hi','te'].includes(saved.lang)) {
      lang.value = saved.lang;
      theme(['auto','light','dark'].includes(saved.appearance) ? saved.appearance : saved.light ? 'light' : 'dark');
    } else if (saved) localStorage.removeItem(prefKey);
  } catch { /* Storage is optional. */ }
  const stopScreen = screenPreview(get('#screen'),get('canvas'),report);
  let paused = false, muted = true, request, recognition, wakeMode = false;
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
      const {startLive} = await import('./live.mjs?v=2');
      if (pending.signal.aborted) return;
      mutedBeforeLive = muted;
      muted = false;
      closeLive = startLive({
        language:lang.value,hasHistory:!!historyTurns.length,ended,desktopDrive:!!desktopEnabled(),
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
        answer:async (text,signal,detected,heard='',steps)=>{
          if (desktopEnabled() && (planningPrefix.test(heard) || desktopCommand(text) || desktopCommand(heard))) {
            // A tool call alone cannot authorize a desktop task.
            const normalize=value=>value.toLowerCase().replace(/[.,!?।]/gu,'').replace(/\s+/g,' ').trim();
            if (normalize(text)!==normalize(heard))
              return 'The voice transcript did not match. Please repeat or type the command.';
            if (planningPrefix.test(heard)) {
              if (!companion.hidden) return executeDesktop(heard.replace(planningPrefix,''),signal);
              if (!Array.isArray(steps) || !steps.length || steps.length>8 || !steps.every(s=>ordinarySteps.has(s)))
                return 'No complete supported desktop plan. No action taken.';
              append('Desktop · '+steps.join(' → '));
              return executeDesktop(steps.join(' then '),signal);
            }
            if (!desktopCommand(heard)) return 'Please repeat or type the desktop command.';
            return executeDesktop(heard,signal);
          }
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
  const barToggle=get('#toggle-bar'), quick=get('#quick'), barSettings=get('#bar-settings');
  const setup=get('#setup');
  function quickPage(id) {
    for (const page of quick.children) page.hidden=page.id!==id;
    quick.scrollTop=0;
    if (id!=='quick-main') get('#'+id+' .bar-back').focus({preventScroll:true});
  }
  function quickMenu(open) {
    quick.hidden=!open;
    for (const button of [bubble,barSettings]) button.setAttribute('aria-expanded',String(open));
    if (open) {
      quickPage('quick-main');
      get('#quick-mode').textContent=mode.selectedOptions[0].textContent;
      // Leave room for the menu when the bar has been dragged to an edge.
      const rect=dock.getBoundingClientRect();
      if (rect.right>innerWidth-6 || rect.bottom>innerHeight-6) resetDock();
    }
  }
  function toggleBar(expand=false) {
    navigation(false);
    dock.hidden=!dock.hidden;
    barToggle.setAttribute('aria-checked',String(!dock.hidden));
    quickMenu(!dock.hidden && expand);
    if (!dock.hidden) askBar.focus();
  }
  barToggle.onclick=()=>toggleBar(true);
  get('#bar-close').onclick=get('#shortcut').onclick=()=>toggleBar();
  for (const [button,page] of [['bar-more','quick-more'],['bar-ai','quick-provider'],['bar-mode','quick-modes']]) {
    const opener=get('#'+button);
    opener.onclick=()=>quickPage(page);
    get('#'+page+' .bar-back').onclick=()=>{ quickPage('quick-main'); opener.focus(); };
  }
  for (const choice of quick.querySelectorAll('[data-mode]')) choice.onclick=()=>{
    if (choice.dataset.mode===mode.value) return;
    mode.value=choice.dataset.mode;
    mode.dispatchEvent(new Event('change'));
    render();
  };
  document.addEventListener('pointerdown',event=>{
    if (!quick.hidden && !dock.contains(event.target)) quickMenu(false);
  });
  document.addEventListener('keydown',event=>{
    if (!get('#preview').hidden && event.ctrlKey && event.code==='Space' && !event.repeat) {
      event.preventDefault();
      if (setup.open) {
        if (setupStep!==steps.length-1) return;
        setup.close();
        if (!dock.hidden) return askBar.focus();
      }
      toggleBar();
    }
  });
  askBar.onkeydown=event=>{
    if (event.key!=='Enter' || event.isComposing || !askBar.value.trim()) return;
    const text=askBar.value.trim();
    askBar.value='';
    quickMenu(false);
    run(text);
  };
  bubble.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    moved = false;
    const rect = dock.getBoundingClientRect();
    drag = {x:event.clientX,y:event.clientY,left:rect.left,top:rect.top};
    bubble.setPointerCapture(event.pointerId);
  };
  bubble.onpointermove = event => {
    if (!drag || !event.isPrimary) return;
    const dx = drag.x-event.clientX, dy = drag.y-event.clientY;
    if (!moved && Math.hypot(dx,dy)<6) return;
    moved = true;
    dock.style.transform='none';
    dock.style.left = Math.max(8,Math.min(innerWidth-dock.offsetWidth-8,drag.left-dx))+'px';
    dock.style.top = Math.max(8,Math.min(innerHeight-dock.offsetHeight-8,drag.top-dy))+'px';
    if (!quick.hidden) quickMenu(false);
  };
  bubble.onlostpointercapture = () => { drag = null; };
  function resetDock() { dock.style.left = dock.style.top = dock.style.transform = ''; }
  window.addEventListener('resize',resetDock);
  bubble.onclick = event => { if (!moved || !event.detail) quickMenu(quick.hidden); };
  barSettings.onclick=()=>quickMenu(quick.hidden);
  get('#sound').onclick = () => get('#mute').click();
  get('#hold').onclick = () => get('#pause').click();
  get('#open').onclick = () => { show('home'); input.focus(); };
  const steps=[
    ['Your computer, by voice','Say what you want, or type it. Start with a note, a video or a task.','Set up Fly High'],
    ['Let Fly High hear you','Choose a language and start dictation in Voice. Browser speech services may process audio online.','Voice settings','Continue without voice','voice'],
    ['Try “Show controls”','Use one of these phrases in the command box or with dictation.','Continue'],
    ['Choose your AI','Local commands work offline. Connections lets you opt into Spici AI and check Gemini Live availability.','Connections','Keep current settings','connections'],
    ['Call it from this tab','Press Ctrl + Space together to open the floating bar.','Finish']
  ];
  let setupStep=0;
  function setupPage(index) {
    setupStep=index;
    const [title,copy,next,skip]=steps[index];
    get('#setup-title').textContent=title;
    get('#setup-copy').textContent=copy;
    get('#setup-next').textContent=next;
    get('#setup-back').hidden=index===0;
    get('#setup-skip').hidden=!skip;
    get('#setup-skip').textContent=skip || '';
    [...get('#setup-art').children].forEach((art,i)=>art.toggleAttribute('hidden',index!==i));
    get('#setup-steps').style.setProperty('--progress',(steps.length-1-index)/(steps.length-1)*100+'%');
    setup.scrollTop=0;
    get('#setup-next').focus({preventScroll:true});
  }
  for (const button of document.querySelectorAll('[data-setup]')) button.onclick=()=>{
    quickMenu(false);
    setup.showModal();
    setupPage(0);
  };
  get('#setup-close').onclick=()=>setup.close();
  get('#setup-back').onclick=()=>setupPage(setupStep-1);
  get('#setup-skip').onclick=()=>setupPage(setupStep+1);
  get('#setup-next').onclick=()=>{
    const page=steps[setupStep][4];
    if (!page && setupStep<steps.length-1) return setupPage(setupStep+1);
    setup.close();
    show(page || 'home');
    if (!page) input.focus();
  };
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
    orb.classList.toggle('active',!!(recognition || speech || closeLive));
    get('#provider span').textContent=closeLive ? 'Gemini Live' : byok ? byok.name : 'Local commands';
    get('#quick-ai').textContent=get('#provider span').textContent;
    get('#connection-state').textContent=byok ? byok.name + ' connected' : 'Local commands only';
    get('#byok-provider').textContent=byok ? byok.name : 'Local commands';
    get('#byok-detail').textContent=byok ? byok.model + ' · Encrypted on this device' : 'No API key required for built-in commands.';
    get('#byok-clear').hidden=!byok;
    get('#quick-live').textContent=closeLive ? liveState : get('#live-panel').hidden ? 'Check availability in Voice' : 'Ready to start in Voice';
    get('#quick-mode').textContent=mode.selectedOptions[0].textContent;
    for (const choice of quick.querySelectorAll('[data-mode]')) choice.setAttribute('aria-pressed',String(choice.dataset.mode===mode.value));
    get('#quick-voice').textContent=closeLive ? 'Gemini Live' : Recognition ? 'Browser dictation' : 'Dictation unavailable';
    get('#quick-access').textContent=windowsKey ? 'Windows connected' : 'Browser only';
    get('#sound').disabled=!synth && !closeLive;
    get('#mic-state').textContent=closeLive ? liveState : recognition ? 'Mic on' : 'Mic off';
    get('#controller').textContent=paused ? 'Paused · Resume ›' : windowsKey ? 'Windows controller ready ›' : 'Browser controls ready ›';
    get('#controller').onclick=()=>paused ? get('#pause').click() : show('tasks');
    get('#live-help').hidden=!get('#live-panel').hidden;
    get('#live-help').textContent=online.checked ? 'Live voice is unavailable here. Check HTTPS, sign-in and model access.' : 'Add your API key in Connections to use AI replies.';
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
    for (const button of [mic,get('#bar-mic'),get('#voice-dictate')]) {
      button.disabled = !Recognition || paused;
      button.title = recognition ? 'Stop listening' : Recognition ? 'Dictate' : 'Dictation unavailable in this browser';
      button.setAttribute('aria-label',button.title);
      button.setAttribute('aria-pressed',String(!!recognition));
    }
    get('#voice-dictate').textContent=mic.title;
    for (const button of [get('#wake'),get('#wake-voice')]) {
      button.disabled=!Recognition || paused;
      button.textContent=!Recognition ? 'Hands-free unavailable' : wakeMode ? 'Stop listening for “Hey Fly High”' : 'Enable “Hey Fly High”';
    }
    draftMic.disabled = !Recognition || paused;
    draftMic.textContent = recognition && dictatingDraft ? 'Stop listening' : 'Dictate draft';
    draftMic.setAttribute('aria-pressed',String(!!recognition && dictatingDraft));
    contact.disabled = paused;
    get('#screen').disabled = paused || !navigator.mediaDevices?.getDisplayMedia;
  }
  function stopMic() {
    const active = recognition;
    wakeMode=false;
    recognition = null;
    active?.abort();
    render();
  }
  function interrupt() {
    cancelDesktop();
    if (backgroundTask) finishTask(backgroundTask,'Cancelled');
    resetAssistance();
    endLive();
    queue = [];
    next.hidden = true;
    request?.abort();
    request = null;
    silence();
    stopMic();
    clearHighlight();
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
    input.value = askBar.value = get('#note-text').value = get('#search').value = '';
    get('#notes').open = get('#videos').open = false;
    log.replaceChildren();
    get('#actions').replaceChildren();
    get('#history').hidden = true;
    get('#history').open = false;
  }
  function stop() {
    disconnect(true);
    disableNotices();
    planner=null;
    checkPlan.hidden=true;
    get('#assist').hidden = get('#translate').hidden = true;
    checkLive?.abort();
    get('#live-panel').hidden = true;
    if (setup.open) setup.close();
    stopScreen();
    paused = false;
    online.checked = !!byok;
    muted = true;
    mode.value = 'dry';
    clear();
    show('home');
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
    stop();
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
    render();
    if (!online.checked || !window.isSecureContext) return;
    const {signal} = checkLive = new AbortController();
    if (location.protocol==='https:') connectPlanner(signal).then(check=>{
      if (!signal.aborted) { planner=check; checkPlan.hidden=false; }
    }).catch(()=>{});
    if (location.protocol==='https:') fetch('/api/fly-high/assist',{signal,cache:'no-store'}).then(async res=>{
      if (res.ok && (await res.json()).available === true && !signal.aborted) {
        get('#assist').hidden = get('#translate').hidden = false;
      }
    }).catch(()=>{});
    if (!window.AudioWorkletNode || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const res = await fetch('/api/fly-high/live-ready',{signal,cache:'no-store'});
      if (res.ok && (await res.json()).live === true && !signal.aborted) get('#live-panel').hidden = false;
      render();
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
  mic.onclick = get('#bar-mic').onclick = get('#voice-dictate').onclick = () => dictate(false);
  get('#wake').onclick = get('#wake-voice').onclick = () => {
    if (recognition) return stopMic();
    if (confirm('Listen for “Hey Fly High” in this tab? Your browser may send audio to its speech service.')) dictate(false,true);
  };
  draftMic.onclick = () => dictate(true);
  function dictate(toDraft,wake=false) {
    if (recognition) return stopMic();
    interrupt();
    dictatingDraft = toDraft;
    try {
      const rec = recognition = new Recognition();
      rec.lang = locale();
      wakeMode=rec.continuous=wake;
      let heardWake=false;
      rec.onresult = event => {
        if (rec !== recognition) return;
        let text = event.results[event.resultIndex || 0][0].transcript.trim().slice(0,800);
        if (wake) {
          if (intent(text)==='stop') return stop();
          const phrase=/^hey[ ,]+fly\s*high\b[ ,.!?]*/i;
          if (!heardWake && !phrase.test(text)) return;
          heardWake=true;
          text=text.replace(phrase,'').trim();
          if (!text) return report('Listening for a task…');
          stopMic();
        }
        const action = intent(text);
        if (action==='stop') return stop();
        if (toDraft) {
          const combined = [draft.value.trim(),text].filter(Boolean).join(' ');
          if (combined.length>800) return report('Draft full. Shorten it before dictating again.');
          draft.value = combined;
          report('Review the draft. Nothing has been shared with WhatsApp.');
        }
        else if (desktopEnabled() && desktopCommand(text)) { stopMic(); run(text); }
        else if (['mute','pause','resume','language','mode','te','hi','en','guide','dry','compose'].includes(action) ||
          /^(take a note|show controls|find a video|home)[.!?]*$/i.test(text)) run(text);
        else { show('home'); input.value = text; input.focus(); report('Review the transcript, then press Enter.'); }
      };
      rec.onend = () => { if (rec === recognition) { recognition = null; wakeMode=false; render(); } };
      rec.onerror = () => { if (rec === recognition) report('Dictation unavailable. Try typing.'); };
      rec.start();
      render();
    } catch { recognition = null; wakeMode=false; render(); report('Dictation unavailable.'); }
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
    if (id==='screen') show('tasks');
    target.click();
  };
  function clearHighlight() {
    get('.highlight')?.classList.remove('highlight');
    get('.guide-wing')?.remove();
  }
  function guideNext() {
    clearHighlight();
    const id = queue.shift();
    const target = get(targets.get(id));
    next.hidden = !queue.length;
    if (queue.length) next.textContent = 'Guide next · '+get(targets.get(queue[0])).textContent;
    if (target.disabled) return report('Control unavailable in this browser.');
    show(target.closest('[data-view]').dataset.view);
    target.classList.add('highlight');
    target.focus();
    const wing=get('#back .logo').cloneNode(true);
    wing.classList.add('guide-wing');
    wing.setAttribute('aria-hidden','true');
    target.append(wing);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const origin=(dock.hidden ? get('#provider') : bubble).getBoundingClientRect();
      const end=wing.getBoundingClientRect();
      const dx=origin.left-end.left, dy=origin.top-end.top;
      wing.animate([
        {transform:'translate('+dx+'px,'+dy+'px) rotate(-30deg)',opacity:0},
        {transform:'translate('+(dx*.32)+'px,'+(dy*.55)+'px) rotate(20deg)',opacity:1},
        {transform:'none'}
      ],{duration:490,easing:'ease-out'});
    }
    record(id+' · highlighted');
    report('Select the highlighted control · '+target.textContent);
  }
  function present(steps) {
    if (mode.value === 'background') return report('Choose Guide or Drive for actions. Background only handles replies.');
    const target = get(targets.get(steps[0]));
    if (target.disabled) return report('Unavailable in this browser.');
    const label = steps.map(step=>get(targets.get(step)).textContent).join(' → ');
    if (mode.value === 'dry') { show('home'); return append('Preview · '+label); }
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
    if (planningPrefix.test(text) && desktopEnabled()) {
      if (!companion.hidden) return executeDesktop(text.replace(planningPrefix,''));
      if (closeLive?.planDesktop?.(text)) return report('Planning with Gemini Live…');
      input.value=text;
      show('voice');
      return report('Start Live voice with desktop steps enabled, then submit the request again.');
    }
    if (desktopCommand(text) && desktopEnabled()) return executeDesktop(text);
    if (desktopCommand(text) && intent(text)!=='whatsapp') {
      show('connections');
      input.value=text;
      return report('Connect Windows and enable desktop steps in Drive. The task was not sent.');
    }
    interrupt();
    switch (text.trim().toLowerCase().replace(/[.!?]+$/,'')) {
      case 'take a note': return get('#note').click();
      case 'find a video': return get('#video').click();
      case 'show controls': return show('tasks');
      case 'home': return show('home');
    }
    if (action==='compose') {
      show('tasks');
      composer.open = true;
      (phone.value ? draft : phone).focus();
      return report('Choose a recipient and review your draft before sharing.');
    }
    if (action === 'language' || action === 'mode') {
      show(action==='mode' ? 'tasks' : 'voice');
      return (action === 'mode' ? mode : lang).focus();
    }
    if (['en','te','hi'].includes(action)) { lang.value = action; return; }
    if (['dry','guide','drive','background'].includes(action)) { disableNotices(); mode.value = action; render(); show('tasks'); return; }
    const steps = plan(text);
    if (steps.length) return present(steps);
    if (!online.checked) {
      show('home');
      input.value=text;
      input.select();
      return report('Unknown command. Try “show controls” or add your API key in Connections.');
    }
    const background = mode.value === 'background';
    if (background && !confirm('Send this question directly to ' + (byok?.name || 'your provider') + ' and continue while this tab is hidden?\n\n'+text)) {
      input.value = text;
      return report('Question not sent.');
    }
    show(background ? 'tasks' : 'home');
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
    report('Waiting for ' + (byok?.name || 'provider') + '…');
    try {
      const reply = byok
        ? await askByok(text,historyTurns,lang.value,current.signal)
        : await converse(text,historyTurns,lang.value,current.signal,count=>{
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
  form.onsubmit = event => {
    event.preventDefault();
    const text = input.value.trim();
    input.value = '';
    if (text) run(text);
  };
  render();
  loadByok();
})();
