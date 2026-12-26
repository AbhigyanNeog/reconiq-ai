// Draw the track once per viewport. Project the coin faces and rims each frame.
if (document.documentElement.dataset.page === "home") {
  const canvas = document.querySelector("#scene");
  const ctx = canvas.getContext("2d");
  const track = document.createElement("canvas");
  const pen = track.getContext("2d");
  const copy = document.querySelector(".copy");
  const launch = document.querySelector(".cta");
  const button = document.querySelector("#motion");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const tau = 2 * Math.PI;
  let width, height, unit, time = 0, last, frame, paused = reduce.matches;

  function surface(x) {
    return height * .87 - unit * (.18 * (1 + Math.cos(tau * (x - .04))) + .16 * x);
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    // Measure the final layout without the entrance animation's transform.
    const contentBottom = copy.offsetTop + launch.offsetTop + launch.offsetHeight;
    const available = Math.max(50, height - contentBottom);
    unit = Math.min(width * .83, height * (width < 700 ? .52 : .76), available * 1.25);
    canvas.style.setProperty("--copy-end", contentBottom + "px");
    const scale = Math.min(devicePixelRatio, 2);
    canvas.width = track.width = width * scale;
    canvas.height = track.height = height * scale;
    ctx.setTransform(scale,0,0,scale,0,0);
    pen.setTransform(scale,0,0,scale,0,0);
    const metal = pen.createLinearGradient(0,0,width,0);
    ["#525474","#fafaff","#77789d","#232239","#13142a","#a8aace","#fff","#6f7299",
      "#191b33","#393859","#d4d6ff","#575b84","#17182c"].forEach((c,i)=>metal.addColorStop(i/12,c));
    for (let i=0; i<=110; i++) {
      const t=i/110;
      pen.lineWidth = i===0 || i===110 ? 1.3 : .78;
      pen.strokeStyle = i===0 || i===110 ? "#cbcbe6" : metal;
      pen.globalAlpha = .7 + .3 * Math.cos(t * tau);
      pen.beginPath();
      for (let j=0;j<=500;j++) {
        const x=j/500;
        const twist = .047 + .058*Math.cos(tau*(x-.29));
        pen.lineTo(x*width,surface(x) + unit*(.055 + t*twist));
      }
      pen.stroke();
    }
    draw();
  }

  function coin(x,y,r,rotation,tilt,hue,symbol) {
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(rotation);
    const color = (light,alpha=1)=>'hsla('+hue+',96%,'+light+'%,'+alpha+')';
    const glow=ctx.createRadialGradient(0,0,r*.6,0,0,r*1.85);
    glow.addColorStop(0,color(52,.38));
    glow.addColorStop(1,color(50,0));
    ctx.fillStyle=glow;
    ctx.fillRect(-2*r,-2*r,4*r,4*r);
    const depth=.23*r*Math.sin(tilt);
    const rim=ctx.createLinearGradient(0,-r,0,r);
    [35,82,43,24,58,96,34,19].forEach((l,i)=>rim.addColorStop(i/7,color(l)));
    ctx.fillStyle=rim;
    ctx.beginPath();
    ctx.rect(-depth/2,-r,depth,2*r);
    ctx.ellipse(depth/2,0,r*Math.cos(tilt),r,0,0,tau);
    ctx.fill();
    ctx.translate(-depth/2,0);
    ctx.scale(Math.cos(tilt),1);
    const face=ctx.createLinearGradient(-r,-r,r,r);
    [94,62,44,28,59].forEach((l,i)=>face.addColorStop(i/4,color(l)));
    ctx.fillStyle=face;
    ctx.beginPath();
    ctx.arc(0,0,r,0,tau);
    ctx.fill();
    ctx.lineWidth=r*.038;
    ctx.strokeStyle=rim;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0,0,.87*r,0,tau);
    ctx.strokeStyle="#ffffff77";
    ctx.lineWidth=.015*r;
    ctx.stroke();
    ctx.fillStyle="#fffef0";
    ctx.font="bold "+r*1.18+"px Arial";
    ctx.textAlign="center";
    ctx.textBaseline="middle";
    ctx.fillText(symbol,0,r*.05);
    ctx.restore();
  }

  function draw() {
    ctx.clearRect(0,0,width,height);
    const tokens = [[.09,283,"₹"],[.265,46,"$"],[.51,326,"₹"],[.735,171,"€"],[.91,260,"₹"]];
    tokens.forEach(([start,hue,symbol],i)=>{
      const phase = time*.42 + i*2;
      const x = start + .076*Math.sin(phase);
      const radius = unit * [.103,.073,.096,.08,.11][i];
      const drop = Math.max(0,1-time*1.2+i*.095);
      const y = surface(x)+.055*unit-radius - height*drop*drop -
        unit*(.018 + .08*Math.pow(Math.abs(Math.sin(phase*1.8)),3));
      coin(x*width,y,radius,.63*Math.sin(phase*1.6)-.16,.68+.44*Math.sin(phase*2.1),hue,symbol);
    });
    ctx.drawImage(track,0,0,width,height);
  }

  function tick(now) {
    time += Math.min(50,now-last)/1000;
    last=now;
    draw();
    frame=requestAnimationFrame(tick);
  }

  function playState() {
    cancelAnimationFrame(frame);
    button.textContent=paused ? "▶" : "Ⅱ";
    button.setAttribute("aria-label",paused ? "Play animation" : "Pause animation");
    if (!paused && !document.hidden && canvas.getBoundingClientRect().bottom>0) {
      last=performance.now();
      frame=requestAnimationFrame(tick);
    }
  }
  button.onclick=()=>{paused=!paused;playState()};
  reduce.onchange=()=>{paused=reduce.matches;playState()};
  document.addEventListener("visibilitychange",playState);
  // A restored page can retain the last frame instead of running the intro.
  window.addEventListener("pageshow", event => {
    if (event.persisted && !paused) {
      time=0;
      playState();
    }
  });
  new IntersectionObserver(playState).observe(canvas);
  const layout = new ResizeObserver(resize);
  layout.observe(canvas);
  layout.observe(copy);
  if (paused) time=2;
  resize();
  playState();
}
