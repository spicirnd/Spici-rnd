// Frames stay in this tab. Discard late permission grants after Stop.
export function screenPreview(button, canvas, report, doc = document, media = navigator.mediaDevices) {
  const source = doc.createElement('video');
  source.muted = source.playsInline = true;
  const probe = doc.createElement('canvas');
  probe.width = 32; probe.height = 18;
  const ctx = probe.getContext('2d',{willReadFrequently:true});
  let generation = 0, timer, last;
  function stop() {
    generation++;
    clearInterval(timer);
    source.srcObject?.getTracks().forEach(track=>track.stop());
    source.srcObject = null;
    canvas.hidden = true;
    canvas.width = probe.width = 32;
    last = null;
    button.textContent = 'Preview screen';
    button.setAttribute('aria-pressed','false');
  }
  button.disabled = !media?.getDisplayMedia;
  button.onclick = async () => {
    if (button.getAttribute('aria-pressed') === 'true') return stop();
    const id = ++generation;
    button.textContent = 'Stop screen preview';
    button.setAttribute('aria-pressed','true');
    try {
      const stream = await media.getDisplayMedia({video:true,audio:false});
      if (generation !== id) return stream.getTracks().forEach(track=>track.stop());
      source.srcObject = stream;
      stream.getVideoTracks()[0].onended = () => { if (id === generation) stop(); };
      await source.play();
      if (id !== generation) return;
      const frame = doc.createElement('canvas');
      let encoding = false;
      timer = setInterval(()=>{
        if (encoding || source.readyState < 2 || !source.videoWidth) return;
        ctx.drawImage(source,0,0,32,18);
        const pixels = ctx.getImageData(0,0,32,18).data;
        if (last && !pixels.some((v,i)=>Math.abs(v-last[i])>20)) return;
        last = pixels;
        frame.width = Math.min(800,source.videoWidth);
        frame.height = Math.round(frame.width*source.videoHeight/source.videoWidth);
        frame.getContext('2d').drawImage(source,0,0,frame.width,frame.height);
        encoding = true;
        frame.toBlob(async blob=>{
          try {
            if (id !== generation) return;
            const bitmap = await createImageBitmap(blob);
            if (id === generation) {
              canvas.width = bitmap.width;
              canvas.height = bitmap.height;
              canvas.getContext('2d').drawImage(bitmap,0,0);
              canvas.hidden = false;
            }
            bitmap.close();
          } catch {
            if (id === generation) { stop(); report('Screen preview failed.'); }
          } finally { encoding = false; }
        },'image/jpeg',0.72);
      },500);
    } catch {
      if (generation === id) { stop(); report('Screen preview unavailable or cancelled.'); }
    }
  };
  return stop;
}
