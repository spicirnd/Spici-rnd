const menu = document.querySelector('#menu');
function toggleMenu(open) {
  menu.setAttribute('aria-expanded', String(open));
  menu.querySelector('span').textContent = open ? '−' : '＋';
}
document.addEventListener('click', event => {
  toggleMenu(menu.contains(event.target) && menu.getAttribute('aria-expanded') !== 'true');
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    toggleMenu(false);
    menu.focus();
  }
});
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const scene = document.querySelector('.dawn');
const journey = scene.parentElement;
const canvas = scene.appendChild(document.createElement('canvas'));
const ctx = canvas.getContext('2d');
const intro = scene.querySelector('.intro');
scene.querySelector('.down').onclick = event => {
  event.preventDefault();
  document.querySelector('#inquiry').scrollIntoView({behavior:reduce.matches ? 'instant' : 'smooth'});
};
let frame, width, height;
function resizeScene() {
  width = scene.clientWidth;
  height = scene.clientHeight;
  const dpi = Math.min(2, devicePixelRatio);
  canvas.width = width * dpi;
  canvas.height = height * dpi;
  ctx.scale(dpi, dpi);
  updateScene();
}
function updateScene() {
  cancelAnimationFrame(frame);
  const bounds = journey.getBoundingClientRect();
  const progress = reduce.matches ? 0 : Math.min(1, Math.max(0,-bounds.top / Math.max(1,bounds.height-height)));
  scene.style.setProperty('--progress', progress);
  intro.inert = progress > .64;
  ctx.clearRect(0,0,width,height);
  if (reduce.matches || bounds.bottom <= 0 || !width || document.hidden) return;
  // Project two tilted elliptical orbits around the lotus.
  function orbit(time) {
    ctx.clearRect(0,0,width,height);
    const small = width <= height;
    const radius = Math.min(width*.46,height*.6);
    for (let i=0;i<48;i++) {
      const a = i*2.4 + time*.00017 + progress*2;
      const depth = Math.sin(a);
      const scale = 1/(1-depth*.22);
      const x = Math.cos(a)*radius*scale;
      const y = depth*height*.075 + x*(i%2 ? .21 : -.21);
      const r = (i%9 ? 1.35 : 5)*scale;
      ctx.beginPath();
      ctx.arc(width/2+x,height*(small?.79:.7)+y,r,0,Math.PI*2);
      ctx.fillStyle = 'rgba(255,250,222,'+(.64+.32*depth)+')';
      ctx.shadowBlur=9;
      ctx.shadowColor='#ffba64';
      ctx.fill();
    }
    frame=requestAnimationFrame(orbit);
  }
  frame=requestAnimationFrame(orbit);
}
new ResizeObserver(resizeScene).observe(scene);
addEventListener('scroll',updateScene,{passive:true});
document.addEventListener('visibilitychange',updateScene);
reduce.addEventListener('change',()=>{
  updateScene();
  if (reduce.matches) document.getAnimations().forEach(a=>a.cancel());
});
const reveal = new IntersectionObserver(entries=>{
  for(const entry of entries) {
    if (!entry.isIntersecting) continue;
    if (!reduce.matches) entry.target.animate([
      {opacity:0,filter:'blur(9px)',transform:'translateY(42px)'},
      {opacity:1,filter:'blur(0)',transform:'none'}
    ],{duration:760,easing:'cubic-bezier(.2,.72,.2,1)'});
    reveal.unobserve(entry.target);
  }
});
document.querySelectorAll('.mini-card,.founder-card,.mirror-box,.home-scroll-band h2').forEach(el=>reveal.observe(el));
