// Isolated extension world. A second toolbar click tears down the current guide.
(()=>{
  if (globalThis.stopFlyGuide) return globalThis.stopFlyGuide();
  const host = document.createElement('div');
  host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important';
  const root = host.attachShadow({mode:'closed'});
  const style = document.createElement('style');
  style.textContent = [
    'aside{position:absolute;bottom:14px;right:14px;max-width:calc(100% - 52px);background:#101731;color:white;padding:12px;border-radius:18px;box-shadow:0 4px 22px #0004;pointer-events:auto;font:15px system-ui}',
    'button,select{font:inherit;color:white;background:#2c395e;padding:10px;border:0;border-radius:12px;margin:3px;cursor:pointer}',
    'button:focus-visible,select:focus-visible{outline:3px solid #97f1ea}',
    'button:last-child{background:#ab193f} output{display:block;padding:8px}',
    'div{position:absolute;box-shadow:0 0 0 4px #1ee6c0,0 0 0 6px #163c4e;border-radius:6px;pointer-events:none}'
  ].join('');
  const box = document.createElement('div');
  const panel = document.createElement('aside');
  panel.setAttribute('aria-label','Spici Fly High');
  const status = document.createElement('output');
  status.setAttribute('aria-live','polite');
  const filter = document.createElement('select');
  filter.setAttribute('aria-label','Control type');
  const types = new Map([
    ['Buttons','button,[role="button"],input[type="button"],input[type="submit"]'],
    ['Links','a[href],[role="link"]'],
    ['Fields','textarea,select,input:not([type="hidden"]):not([type="password"]):not([type="submit"]):not([type="button"]),[role="textbox"]'],
    ['Headings','h1,h2,h3,h4,h5,h6,[role="heading"]']
  ]);
  for (const name of types.keys()) filter.add(new Option(name,name));
  panel.append(status,filter);
  function button(label,fn) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = fn;
    panel.append(b);
  }
  let target, escape = -Infinity;
  function eligible(el) {
    return el.isConnected && el.matches(types.get(filter.value)) &&
      !el.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"],[autocomplete*="password"],[autocomplete*="one-time-code"],[autocomplete*="cc-"]') &&
      !el.matches(':disabled,input[type="password"]') &&
      el.checkVisibility({visibilityProperty:true,opacityProperty:true}) && el.getClientRects().length;
  }
  function move(delta) {
    const list = [];
    for (const el of document.querySelectorAll(types.get(filter.value))) {
      if (eligible(el)) list.push(el);
      if (list.length===250) break;
    }
    const previous = list.indexOf(target);
    const index = previous<0 ? 0 : (previous+delta+list.length)%list.length;
    target = list[index];
    status.textContent = 'Fly High · '+(target ? (index+1)+' of '+list.length+(list.length===250?'+':'') : 'No matching controls');
    if (target && delta) target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    draw();
  }
  function draw() {
    if (!host.isConnected) return stop();
    if (target && !eligible(target)) {
      status.textContent = 'Page changed · select Next';
      target = null;
    }
    box.hidden = !target;
    if (!target) return;
    const r = target.getBoundingClientRect();
    Object.assign(box.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
  }
  function key(e) {
    if (e.key !== 'Escape' || e.repeat) return;
    if (e.timeStamp-escape<600) stop();
    escape=e.timeStamp;
  }
  function stop() {
    clearInterval(tick);
    clearTimeout(limit);
    document.removeEventListener('keydown',key,true);
    window.removeEventListener('pagehide',stop);
    document.removeEventListener('visibilitychange',stop);
    host.remove();
    delete globalThis.stopFlyGuide;
  }
  filter.onchange = ()=>{target=null; move(1);};
  button('Previous',()=>move(-1));
  button('Next',()=>move(1));
  button('Show',()=>{
    move(0);
    target?.scrollIntoView({block:'center',behavior:'instant'});
    draw();
  });
  button('Stop',stop);
  root.append(style,box,panel);
  document.documentElement.append(host);
  const tick = setInterval(draw,200);
  const limit = setTimeout(stop,120000);
  globalThis.stopFlyGuide = stop;
  document.addEventListener('keydown',key,true);
  window.addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',stop);
  move(0);
})();
