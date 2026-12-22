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

  const commands = new Map([
    ['stop','stop'], ['cancel','stop'], ['ఆపు','stop'], ['रुको','stop'],
    ['mute','mute'], ['unmute','unmute'], ['pause','pause'], ['resume','resume']
  ]);
  let paused = false, muted = false, lastEscape = -Infinity;
  const status = get('[role=status]');
  function stop() {
    paused = muted = false;
    lastEscape = -Infinity;
    status.textContent = get('input').value = '';
    orb.classList.remove('quiet');
    get('#preview').hidden = true;
    get('#welcome').hidden = false;
    get('#start').focus();
  }
  get('#start').onclick = () => {
    get('#welcome').hidden = true;
    get('#preview').hidden = false;
    get('input').focus();
  };
  get('#stop').onclick = stop;
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.repeat || get('#preview').hidden) return;
    if (event.timeStamp - lastEscape < 600) stop();
    else lastEscape = event.timeStamp;
  });
  get('form').onsubmit = event => {
    event.preventDefault();
    const action = commands.get(get('input').value.trim().toLowerCase());
    get('input').value = '';
    if (action === 'stop') return stop();
    if (!action) {
      status.textContent = 'Try mute, unmute, pause, resume or stop.';
      return;
    }
    if (action === 'pause' || action === 'resume') paused = action === 'pause';
    else muted = action === 'mute';
    orb.classList.toggle('quiet', paused || muted);
    status.textContent = 'Preview · ' + (paused ? 'Paused' : 'Running') + (muted ? ' · Muted' : ' · Unmuted');
  };
})();
