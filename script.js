'use strict';

// ─────────────────────── canvas setup ───────────────────────
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');

function resizeCanvas() {
  canvas.width  = canvas.offsetWidth  || 800;
  canvas.height = canvas.offsetHeight || 600;
}
resizeCanvas();

// ─────────────────────── global state ───────────────────────
let mode = 'boids';
let raf  = null;
let mx = -9999, my = -9999;
let mouseDown = false;
let mouseRepel = false;
let frame = 0;
let lastTs = 0, fpsTick = 0, fpsFrames = 0;

// ─────────────────────── params ─────────────────────────────
const P = {
  boids: {
    count: 160,
    speed: 2.5,
    sep:   1.5,
    ali:   1.0,
    coh:   1.0,
    vision: 80,
    sepR:   22,
  },
  ants: {
    count:       120,
    evaporation: 0.994,
    strength:    60,
    randomness:  0.35,
  },
  pso: {
    count:    45,
    inertia:  0.70,
    c1:       1.50,
    c2:       1.50,
    maxVel:   3.5,
  },
  fireflies: {
    count:    90,
    coupling: 0.08,
    diversity: 0.025,
  },
};

// ════════════════════════════════════════════════════════════
//  BOIDS
// ════════════════════════════════════════════════════════════
let boids = [];

function initBoids() {
  boids = [];
  for (let i = 0; i < P.boids.count; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = P.boids.speed * (0.7 + Math.random() * 0.6);
    boids.push({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      hist: [],
      hue: 195 + Math.random() * 80,
    });
  }
}

function updateBoids() {
  const W = canvas.width, H = canvas.height;
  const { speed, sep, ali, coh, vision, sepR } = P.boids;
  const visSq = vision * vision;
  const sepSq = sepR * sepR;

  for (const b of boids) {
    let sx=0,sy=0, ax=0,ay=0, cx=0,cy=0;
    let sc=0, ac=0, cc=0;

    for (const o of boids) {
      if (o === b) continue;
      const dx = o.x - b.x, dy = o.y - b.y;
      const d2 = dx*dx + dy*dy;
      if (d2 < sepSq && d2 > 0) {
        const d = Math.sqrt(d2);
        sx -= dx/d; sy -= dy/d; sc++;
      }
      if (d2 < visSq) {
        ax += o.vx; ay += o.vy; ac++;
        cx += o.x;  cy += o.y;  cc++;
      }
    }

    let fx=0, fy=0;
    if (sc) { fx += (sx/sc)*sep; fy += (sy/sc)*sep; }
    if (ac) { fx += (ax/ac - b.vx)*ali*0.04; fy += (ay/ac - b.vy)*ali*0.04; }
    if (cc) { fx += (cx/cc - b.x)*coh*0.0008; fy += (cy/cc - b.y)*coh*0.0008; }

    // mouse influence
    const mdx = mx - b.x, mdy = my - b.y;
    const md2 = mdx*mdx + mdy*mdy;
    if (md2 < 180*180 && md2 > 0) {
      const md = Math.sqrt(md2);
      const f = (1 - md/180) * (mouseRepel ? -2 : 1.2);
      fx += (mdx/md)*f; fy += (mdy/md)*f;
    }

    b.vx += fx; b.vy += fy;
    const spd = Math.sqrt(b.vx*b.vx + b.vy*b.vy);
    const max = speed * 1.8, min = speed * 0.4;
    if (spd > max) { b.vx=b.vx/spd*max; b.vy=b.vy/spd*max; }
    else if (spd < min && spd > 0) { b.vx=b.vx/spd*min; b.vy=b.vy/spd*min; }

    b.hist.push({x: b.x, y: b.y});
    if (b.hist.length > 18) b.hist.shift();

    b.x += b.vx; b.y += b.vy;
    if (b.x < 0) b.x += W; if (b.x > W) b.x -= W;
    if (b.y < 0) b.y += H; if (b.y > H) b.y -= H;
  }
}

function drawBoids() {
  ctx.fillStyle = 'rgba(8,8,24,0.18)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (const b of boids) {
    const spd = Math.sqrt(b.vx*b.vx + b.vy*b.vy);
    const t = Math.min(spd / (P.boids.speed * 1.8), 1);
    const hue = b.hue + t * 60;

    // trail
    if (b.hist.length > 1) {
      ctx.beginPath();
      ctx.moveTo(b.hist[0].x, b.hist[0].y);
      for (let i = 1; i < b.hist.length; i++) ctx.lineTo(b.hist[i].x, b.hist[i].y);
      ctx.strokeStyle = `hsla(${hue},70%,60%,0.12)`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // body (triangle)
    const ang = Math.atan2(b.vy, b.vx);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.lineTo(-4, 3.5);
    ctx.lineTo(-4, -3.5);
    ctx.closePath();
    ctx.fillStyle = `hsla(${hue},80%,68%,0.92)`;
    ctx.shadowColor = `hsla(${hue},100%,72%,0.6)`;
    ctx.shadowBlur = 5;
    ctx.fill();
    ctx.restore();
  }
  ctx.shadowBlur = 0;
}

// ════════════════════════════════════════════════════════════
//  ANT COLONY
// ════════════════════════════════════════════════════════════
const GRID = 3;
let phFood, phHome, gridCols, gridRows;
let ants = [], colony = null, foods = [];

function initAntGrid() {
  gridCols = Math.ceil(canvas.width  / GRID);
  gridRows = Math.ceil(canvas.height / GRID);
  phFood = new Float32Array(gridCols * gridRows);
  phHome = new Float32Array(gridCols * gridRows);
}

function phIdx(x, y) {
  const c = Math.floor(x/GRID), r = Math.floor(y/GRID);
  if (c<0||r<0||c>=gridCols||r>=gridRows) return -1;
  return r*gridCols+c;
}
function getph(arr, x, y) { const i=phIdx(x,y); return i<0?0:arr[i]; }
function addph(arr, x, y, v) { const i=phIdx(x,y); if(i>=0) arr[i]=Math.min(arr[i]+v,300); }

function initAnts() {
  const W = canvas.width, H = canvas.height;
  initAntGrid();

  colony = { x: W*0.5, y: H*0.5 };
  foods = [
    { x: W*0.18, y: H*0.2,  amt: 600, max: 600 },
    { x: W*0.82, y: H*0.22, amt: 600, max: 600 },
    { x: W*0.15, y: H*0.78, amt: 600, max: 600 },
    { x: W*0.83, y: H*0.75, amt: 600, max: 600 },
    { x: W*0.5,  y: H*0.12, amt: 400, max: 400 },
  ];

  ants = [];
  for (let i = 0; i < P.ants.count; i++) {
    const a = Math.random() * Math.PI * 2;
    ants.push({
      x: colony.x + (Math.random()-0.5)*16,
      y: colony.y + (Math.random()-0.5)*16,
      angle: a,
      state: 'seek',
      tired: 0,
    });
  }
}

function updateAnts() {
  const W = canvas.width, H = canvas.height;
  const evap = P.ants.evaporation;
  const rnd  = P.ants.randomness;

  for (let i = 0; i < phFood.length; i++) { phFood[i]*=evap; phHome[i]*=evap; }

  for (const ant of ants) {
    const spd = 2.2;

    if (ant.state === 'seek') {
      ant.tired++;

      let ate = false;
      for (const f of foods) {
        if (f.amt <= 0) continue;
        const dx=f.x-ant.x, dy=f.y-ant.y;
        if (dx*dx+dy*dy < 14*14) {
          f.amt--;
          ant.state = 'return';
          ant.angle = Math.atan2(colony.y-ant.y, colony.x-ant.x);
          ant.tired = 0;
          ate = true;
          break;
        }
      }
      if (!ate) {
        const sd = 22, sa = 0.45;
        const angles = [ant.angle-sa, ant.angle, ant.angle+sa];
        let best=-1, bestA=ant.angle;
        for (const a of angles) {
          const v = getph(phFood, ant.x+Math.cos(a)*sd, ant.y+Math.sin(a)*sd);
          if (v>best) { best=v; bestA=a; }
        }
        if (best > 1) ant.angle = bestA + (Math.random()-0.5)*rnd*0.4;
        else           ant.angle += (Math.random()-0.5)*rnd*2.2;

        addph(phHome, ant.x, ant.y, 4);

        if (ant.tired > 1200) { ant.state='return'; ant.tired=0; }
      }
    } else {
      const dx=colony.x-ant.x, dy=colony.y-ant.y;
      const d=Math.sqrt(dx*dx+dy*dy);
      if (d < 14) {
        ant.state='seek';
        ant.angle=Math.random()*Math.PI*2;
      } else {
        ant.angle = Math.atan2(dy,dx)+(Math.random()-0.5)*0.18;
        addph(phFood, ant.x, ant.y, P.ants.strength/8);
      }
    }

    ant.x += Math.cos(ant.angle)*spd;
    ant.y += Math.sin(ant.angle)*spd;

    if (ant.x<4)   { ant.x=4;   ant.angle=Math.PI-ant.angle; }
    if (ant.x>W-4) { ant.x=W-4; ant.angle=Math.PI-ant.angle; }
    if (ant.y<4)   { ant.y=4;   ant.angle=-ant.angle; }
    if (ant.y>H-4) { ant.y=H-4; ant.angle=-ant.angle; }
  }
}

function drawAnts() {
  const W = canvas.width, H = canvas.height;
  ctx.fillStyle = '#060610';
  ctx.fillRect(0, 0, W, H);

  const img = ctx.createImageData(W, H);
  const d   = img.data;
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const idx = r*gridCols+c;
      const food = phFood[idx];
      const home = phHome[idx];
      const rf = Math.min(255, food*1.2);
      const rb = Math.min(255, home*1.4);
      const alpha = Math.min(230, (food+home)*1.5);
      if (alpha < 1) continue;
      for (let dy=0; dy<GRID; dy++) {
        for (let dx=0; dx<GRID; dx++) {
          const px=c*GRID+dx, py=r*GRID+dy;
          if (px>=W||py>=H) continue;
          const pi=(py*W+px)*4;
          d[pi]  = rf;
          d[pi+1]= Math.min(40, food*0.15);
          d[pi+2]= rb;
          d[pi+3]= alpha;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  const pulse = 0.5 + 0.5*Math.sin(frame*0.08);
  ctx.beginPath(); ctx.arc(colony.x,colony.y,18+pulse*4,0,Math.PI*2);
  ctx.strokeStyle=`rgba(80,150,255,${0.25+pulse*0.2})`; ctx.lineWidth=2; ctx.stroke();
  ctx.beginPath(); ctx.arc(colony.x,colony.y,12,0,Math.PI*2);
  ctx.fillStyle='#3b82f6'; ctx.shadowColor='#3b82f6'; ctx.shadowBlur=18; ctx.fill();
  ctx.shadowBlur=0;

  for (const f of foods) {
    if (f.amt <= 0) continue;
    const r = f.amt/f.max;
    ctx.beginPath(); ctx.arc(f.x,f.y,10*r+4,0,Math.PI*2);
    ctx.fillStyle=`rgba(34,197,94,${0.4+r*0.6})`;
    ctx.shadowColor='#22c55e'; ctx.shadowBlur=12+r*8; ctx.fill(); ctx.shadowBlur=0;
  }

  for (const ant of ants) {
    ctx.beginPath(); ctx.arc(ant.x,ant.y,2.2,0,Math.PI*2);
    if (ant.state==='return') {
      ctx.fillStyle='#fbbf24'; ctx.shadowColor='#fbbf24'; ctx.shadowBlur=4;
    } else {
      ctx.fillStyle='#c2954a'; ctx.shadowBlur=0;
    }
    ctx.fill();
  }
  ctx.shadowBlur=0;
}

// ════════════════════════════════════════════════════════════
//  PARTICLE SWARM OPTIMIZATION
// ════════════════════════════════════════════════════════════
const PSO_PEAKS = [
  {cx:0.25,cy:0.25,h:65,sx:0.09,sy:0.09},
  {cx:0.75,cy:0.28,h:55,sx:0.08,sy:0.10},
  {cx:0.22,cy:0.74,h:60,sx:0.10,sy:0.08},
  {cx:0.78,cy:0.72,h:48,sx:0.07,sy:0.09},
  {cx:0.50,cy:0.50,h:100,sx:0.13,sy:0.11},
  {cx:0.40,cy:0.38,h:40,sx:0.07,sy:0.07},
  {cx:0.62,cy:0.80,h:50,sx:0.09,sy:0.07},
  {cx:0.18,cy:0.50,h:35,sx:0.07,sy:0.08},
  {cx:0.82,cy:0.48,h:45,sx:0.08,sy:0.07},
];
const PSO_RIPPLE = 4;

function fitness(x, y) {
  const nx = x/canvas.width, ny = y/canvas.height;
  let v = 0;
  for (const p of PSO_PEAKS) {
    const dx=(nx-p.cx)/p.sx, dy=(ny-p.cy)/p.sy;
    v += p.h * Math.exp(-(dx*dx+dy*dy)/2);
  }
  v += PSO_RIPPLE * Math.sin(nx*18) * Math.sin(ny*18);
  return v;
}

let psoParticles = [], gBest = null, gBestVal = -Infinity, landscapeImg = null, psoIter = 0;

function buildLandscape() {
  const W = canvas.width, H = canvas.height;
  const off = document.createElement('canvas');
  off.width=W; off.height=H;
  const oc = off.getContext('2d');
  const img = oc.createImageData(W, H);
  const d = img.data;
  const step=3, vals=[];
  let mn=Infinity, mx=-Infinity;

  for (let y=0;y<H;y+=step) for (let x=0;x<W;x+=step) {
    const v=fitness(x,y); vals.push(v);
    if(v<mn)mn=v; if(v>mx)mx=v;
  }

  let vi=0;
  for (let y=0;y<H;y+=step) {
    for (let x=0;x<W;x+=step) {
      const t=(vals[vi++]-mn)/(mx-mn||1);
      let r,g,b;
      if(t<0.2)      { const s=t/0.2;       r=8+s*30;   g=8+s*20;   b=40+s*100; }
      else if(t<0.4) { const s=(t-0.2)/0.2; r=38+s*20;  g=28+s*80;  b=140+s*50; }
      else if(t<0.6) { const s=(t-0.4)/0.2; r=58+s*30;  g=108+s*80; b=190-s*90; }
      else if(t<0.8) { const s=(t-0.6)/0.2; r=88+s*120; g=188+s*50; b=100-s*60; }
      else           { const s=(t-0.8)/0.2; r=208+s*40; g=238-s*100;b=40-s*20;  }

      for(let dy=0;dy<step&&y+dy<H;dy++) for(let dx=0;dx<step&&x+dx<W;dx++){
        const i=((y+dy)*W+(x+dx))*4;
        d[i]=r*0.28; d[i+1]=g*0.28; d[i+2]=b*0.28; d[i+3]=255;
      }
    }
  }
  oc.putImageData(img,0,0);
  landscapeImg=off;
}

function initPSO() {
  const W=canvas.width, H=canvas.height;
  gBest=null; gBestVal=-Infinity; psoIter=0;
  buildLandscape();
  psoParticles=[];
  for(let i=0;i<P.pso.count;i++){
    const x=Math.random()*W, y=Math.random()*H, v=fitness(x,y);
    const p={
      x,y,
      vx:(Math.random()-0.5)*P.pso.maxVel*2,
      vy:(Math.random()-0.5)*P.pso.maxVel*2,
      pbx:x,pby:y,pbv:v,
      hue: Math.random()*360,
      trail:[],
    };
    if(v>gBestVal){gBestVal=v;gBest={x,y};}
    psoParticles.push(p);
  }
}

function updatePSO() {
  const {inertia,c1,c2,maxVel}=P.pso;
  const W=canvas.width, H=canvas.height;
  psoIter++;

  for(const p of psoParticles){
    const r1=Math.random(),r2=Math.random();
    p.vx=inertia*p.vx+c1*r1*(p.pbx-p.x)+c2*r2*(gBest.x-p.x);
    p.vy=inertia*p.vy+c1*r1*(p.pby-p.y)+c2*r2*(gBest.y-p.y);

    const spd=Math.sqrt(p.vx*p.vx+p.vy*p.vy);
    if(spd>maxVel){p.vx=p.vx/spd*maxVel;p.vy=p.vy/spd*maxVel;}

    p.trail.push({x:p.x,y:p.y});
    if(p.trail.length>14) p.trail.shift();

    p.x+=p.vx; p.y+=p.vy;
    if(p.x<0){p.x=0;p.vx*=-0.4;} if(p.x>W){p.x=W;p.vx*=-0.4;}
    if(p.y<0){p.y=0;p.vy*=-0.4;} if(p.y>H){p.y=H;p.vy*=-0.4;}

    const v=fitness(p.x,p.y);
    if(v>p.pbv){p.pbv=v;p.pbx=p.x;p.pby=p.y;}
    if(v>gBestVal){gBestVal=v;gBest={x:p.x,y:p.y};}
  }
}

function drawPSO() {
  const W=canvas.width,H=canvas.height;
  if(landscapeImg) ctx.drawImage(landscapeImg,0,0);
  else{ctx.fillStyle='#080818';ctx.fillRect(0,0,W,H);}

  if(gBest) for(const p of psoParticles){
    const dx=gBest.x-p.x, dy=gBest.y-p.y;
    const d=Math.sqrt(dx*dx+dy*dy);
    if(d<160){
      ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(gBest.x,gBest.y);
      ctx.strokeStyle=`rgba(255,210,80,${(1-d/160)*0.12})`;
      ctx.lineWidth=1;ctx.stroke();
    }
  }

  for(const p of psoParticles){
    ctx.beginPath();ctx.arc(p.pbx,p.pby,3,0,Math.PI*2);
    ctx.fillStyle='rgba(130,200,255,0.25)';ctx.fill();
  }

  for(const p of psoParticles){
    if(p.trail.length>1){
      ctx.beginPath();ctx.moveTo(p.trail[0].x,p.trail[0].y);
      for(let i=1;i<p.trail.length;i++) ctx.lineTo(p.trail[i].x,p.trail[i].y);
      ctx.strokeStyle=`hsla(${p.hue},70%,60%,0.18)`;
      ctx.lineWidth=1.5;ctx.stroke();
    }
    ctx.beginPath();ctx.arc(p.x,p.y,5,0,Math.PI*2);
    ctx.fillStyle=`hsla(${p.hue},85%,65%,0.95)`;
    ctx.shadowColor=`hsla(${p.hue},100%,70%,0.8)`;
    ctx.shadowBlur=8;ctx.fill();
  }
  ctx.shadowBlur=0;

  if(gBest){
    const pulse=0.5+0.5*Math.sin(frame*0.12);
    ctx.beginPath();ctx.arc(gBest.x,gBest.y,20+pulse*10,0,Math.PI*2);
    ctx.strokeStyle=`rgba(255,215,0,${0.3+pulse*0.3})`;
    ctx.lineWidth=2;ctx.stroke();
    ctx.beginPath();ctx.arc(gBest.x,gBest.y,8,0,Math.PI*2);
    ctx.fillStyle='#fde047';ctx.shadowColor='#facc15';ctx.shadowBlur=20;ctx.fill();
    ctx.shadowBlur=0;
    ctx.fillStyle='rgba(255,255,200,0.9)';
    for(let i=0;i<4;i++){
      const a=i*Math.PI/2+frame*0.02;
      ctx.beginPath();
      ctx.moveTo(gBest.x+Math.cos(a)*11,gBest.y+Math.sin(a)*11);
      ctx.arc(gBest.x+Math.cos(a)*11,gBest.y+Math.sin(a)*11,2,0,Math.PI*2);
      ctx.fill();
    }
  }

  ctx.fillStyle='rgba(200,180,100,0.7)';
  ctx.font='12px monospace';
  ctx.fillText(`Iter: ${psoIter}  Best: ${gBestVal.toFixed(1)}`,12,H-12);
}

// ════════════════════════════════════════════════════════════
//  FIREFLIES
// ════════════════════════════════════════════════════════════
let flies = [], syncR = 0;

function initFireflies() {
  const W=canvas.width, H=canvas.height;
  flies=[];
  for(let i=0;i<P.fireflies.count;i++){
    flies.push({
      x:40+Math.random()*(W-80),
      y:40+Math.random()*(H-80),
      phase:Math.random()*Math.PI*2,
      freq:0.055+(Math.random()-0.5)*P.fireflies.diversity,
      vx:(Math.random()-0.5)*0.4,
      vy:(Math.random()-0.5)*0.4,
      bright:0,
    });
  }
}

function updateFireflies() {
  const W=canvas.width, H=canvas.height;
  const K=P.fireflies.coupling;

  for(const f of flies){
    f.phase += f.freq;
    if(f.phase>Math.PI*2) f.phase-=Math.PI*2;

    let sum=0;
    for(const o of flies){
      if(o===f) continue;
      const dx=o.x-f.x,dy=o.y-f.y,d2=dx*dx+dy*dy;
      if(d2<130*130){
        const d=Math.sqrt(d2);
        sum+=Math.sin(o.phase-f.phase)*(1-d/130);
      }
    }
    f.phase+=K*sum;

    f.bright=Math.max(0,Math.cos(f.phase));
    f.bright=f.bright*f.bright*f.bright;

    f.x+=f.vx; f.y+=f.vy;
    f.vx+=(Math.random()-0.5)*0.06; f.vy+=(Math.random()-0.5)*0.06;
    f.vx*=0.98; f.vy*=0.98;
    if(f.x<25||f.x>W-25) f.vx*=-1;
    if(f.y<25||f.y>H-25) f.vy*=-1;
    f.x=Math.max(25,Math.min(W-25,f.x));
    f.y=Math.max(25,Math.min(H-25,f.y));
  }

  let sc=0,ss=0;
  for(const f of flies){sc+=Math.cos(f.phase);ss+=Math.sin(f.phase);}
  syncR=Math.sqrt(sc*sc+ss*ss)/flies.length;
}

function drawFireflies() {
  const W=canvas.width, H=canvas.height;
  ctx.fillStyle='rgba(3,7,3,0.28)';
  ctx.fillRect(0,0,W,H);

  for(const f of flies){
    if(f.bright>0.01){
      const R=4+f.bright*18;
      const g=ctx.createRadialGradient(f.x,f.y,0,f.x,f.y,R*3);
      g.addColorStop(0,`rgba(210,255,140,${f.bright*0.95})`);
      g.addColorStop(0.25,`rgba(160,240,80,${f.bright*0.5})`);
      g.addColorStop(1,'rgba(0,60,0,0)');
      ctx.beginPath();ctx.arc(f.x,f.y,R*3,0,Math.PI*2);
      ctx.fillStyle=g;ctx.fill();
    }
    const b=30+Math.floor(f.bright*225);
    ctx.beginPath();ctx.arc(f.x,f.y,2.5,0,Math.PI*2);
    ctx.fillStyle=`rgb(${b},${b},${Math.floor(b*0.55)})`;
    ctx.fill();
  }

  const mx2=W-175, my=18, mw=150, mh=14;
  ctx.fillStyle='rgba(0,0,0,0.55)';
  ctx.beginPath();ctx.rect(mx2-8,my-10,mw+16,48);ctx.fill();

  ctx.font='11px "Segoe UI",sans-serif';
  ctx.fillStyle='rgba(180,255,180,0.75)';
  ctx.fillText('Synchronization',mx2,my+4);

  ctx.fillStyle='#0c1e0c';ctx.fillRect(mx2,my+8,mw,mh);
  const col=syncR<0.35?'#ef4444':syncR<0.65?'#fb923c':syncR<0.85?'#facc15':'#4ade80';
  ctx.fillStyle=col;
  ctx.fillRect(mx2,my+8,mw*syncR,mh);
  ctx.strokeStyle='rgba(180,255,180,0.2)';ctx.lineWidth=1;
  ctx.strokeRect(mx2,my+8,mw,mh);

  ctx.fillStyle='rgba(220,255,220,0.8)';
  ctx.font='10px monospace';
  ctx.fillText(`${Math.round(syncR*100)}%`,mx2+mw/2-13,my+21);

  const lbl=syncR<0.35?'Desynchronized':syncR<0.65?'Partially synced':syncR<0.85?'Mostly synced':'Fully synchronized!';
  ctx.fillStyle=col; ctx.font='10px "Segoe UI",sans-serif';
  ctx.fillText(lbl, mx2, my+42);
}

// ════════════════════════════════════════════════════════════
//  MAIN LOOP
// ════════════════════════════════════════════════════════════
function loop(ts=0) {
  raf=requestAnimationFrame(loop);
  frame++;

  fpsFrames++;
  fpsTick+=ts-lastTs; lastTs=ts;
  if(fpsTick>600){
    document.getElementById('fps-badge').textContent=`${Math.round(fpsFrames/fpsTick*1000)} FPS`;
    fpsFrames=0;fpsTick=0;
  }

  if(mode==='boids')     {updateBoids();    drawBoids();}
  else if(mode==='ants') {updateAnts();     drawAnts();}
  else if(mode==='pso')  {updatePSO();      drawPSO();}
  else                   {updateFireflies();drawFireflies();}

  updateStats();
}

function startMode(m) {
  mode=m;
  if(raf){cancelAnimationFrame(raf);raf=null;}
  ctx.clearRect(0,0,canvas.width,canvas.height);
  frame=0;

  if(m==='boids')      initBoids();
  else if(m==='ants')  initAnts();
  else if(m==='pso')   initPSO();
  else                 initFireflies();

  buildSidebar(m);
  updateFooter(m);
  loop();
}

// ════════════════════════════════════════════════════════════
//  UI BUILDING
// ════════════════════════════════════════════════════════════
const META = {
  boids: {
    title:'Reynolds Boids (1987)',
    desc:`<strong>Three local rules</strong> — Separation, Alignment, Cohesion — produce realistic flocking with no central coordination. Each boid sees only its neighbors within a perception radius.`,
    legend:[
      {color:'#818cf8',label:'Boid body'},
      {color:'#60a5fa',label:'Flight trail'},
      {color:'#f472b6',label:'High speed'},
    ],
    controls:[
      {id:'sep', label:'Separation',   min:0,   max:3,   step:0.05, key:'sep',    mode:'boids'},
      {id:'ali', label:'Alignment',    min:0,   max:3,   step:0.05, key:'ali',    mode:'boids'},
      {id:'coh', label:'Cohesion',     min:0,   max:3,   step:0.05, key:'coh',    mode:'boids'},
      {id:'spd', label:'Speed',        min:0.5, max:6,   step:0.1,  key:'speed',  mode:'boids'},
      {id:'vis', label:'Vision Radius',min:20,  max:200, step:5,    key:'vision', mode:'boids'},
    ],
    actions:[
      {id:'restart-b',   label:'Restart',       primary:true,  fn:"startMode('boids')"},
      {id:'toggle-mouse',label:'Mouse: Attract', primary:false, toggle:true},
    ],
    footer:`<em>Hover the canvas</em> to attract boids toward the cursor. Three rules, infinite complexity — a hallmark of emergence.`,
  },
  ants: {
    title:'Ant Colony Optimization (Dorigo, 1992)',
    desc:`Ants deposit two types of <strong>pheromone</strong>: <em>home</em> (blue) when searching, <em>food</em> (red) when returning. Shorter paths evaporate less — so they receive more reinforcement over time.`,
    legend:[
      {color:'#f87171',label:'Food pheromone'},
      {color:'#818cf8',label:'Home pheromone'},
      {color:'#3b82f6',label:'Colony'},
      {color:'#22c55e',label:'Food source'},
      {color:'#fbbf24',label:'Ant (carrying food)'},
    ],
    controls:[
      {id:'evap',label:'Evaporation Rate',    min:0.970,max:0.999,step:0.001,key:'evaporation',mode:'ants'},
      {id:'str', label:'Pheromone Strength',  min:10,   max:120,  step:5,    key:'strength',   mode:'ants'},
      {id:'rnd', label:'Randomness',          min:0.05, max:1.2,  step:0.05, key:'randomness', mode:'ants'},
    ],
    actions:[
      {id:'restart-a',label:'Restart',primary:true,fn:"startMode('ants')"},
    ],
    footer:`<em>Red trails</em> mark paths to food; <em>blue</em> marks paths home. Watch shortest routes emerge and dominate over time.`,
  },
  pso: {
    title:'Particle Swarm Optimization (Kennedy & Eberhart, 1995)',
    desc:`Particles explore a <strong>multimodal fitness landscape</strong>. Each particle balances its own memory (personal best) with social knowledge (global best). Inertia controls exploration vs. exploitation.`,
    legend:[
      {color:'#fde047',label:'Global best (gold star)'},
      {color:'#93c5fd',label:'Personal best (ghost)'},
      {color:'#a78bfa',label:'Particle'},
    ],
    controls:[
      {id:'w',  label:'Inertia (ω)',    min:0.1, max:0.99,step:0.01,key:'inertia',mode:'pso'},
      {id:'c1', label:'Cognitive (c₁)', min:0.1, max:3,   step:0.1, key:'c1',     mode:'pso'},
      {id:'c2', label:'Social (c₂)',    min:0.1, max:3,   step:0.1, key:'c2',     mode:'pso'},
      {id:'vel',label:'Max Velocity',   min:0.5, max:8,   step:0.5, key:'maxVel', mode:'pso'},
    ],
    actions:[
      {id:'restart-p',label:'Restart',       primary:true, fn:"startMode('pso')"},
      {id:'new-land',  label:'New Landscape', primary:false,fn:'rebuildLandscape()'},
    ],
    footer:`<em>Yellow star</em> = global best found so far. <em>Ghost dots</em> = each particle's personal best. High inertia → exploration; low → exploitation.`,
  },
  fireflies: {
    title:'Firefly Synchronization (Kuramoto Model, 1984)',
    desc:`Each firefly is an <strong>oscillator</strong> with a natural frequency. The Kuramoto coupling term pulls nearby fireflies toward phase agreement — above a critical coupling strength, global synchrony emerges spontaneously.`,
    legend:[
      {color:'#bef264',label:'Flashing firefly'},
      {color:'#365314',label:'Dark (mid-phase)'},
    ],
    controls:[
      {id:'kc', label:'Coupling Strength (K)',min:0.001,max:0.4, step:0.005,key:'coupling', mode:'fireflies'},
      {id:'div',label:'Freq. Diversity (Δω)', min:0.001,max:0.12,step:0.005,key:'diversity',mode:'fireflies'},
    ],
    actions:[
      {id:'restart-f',label:'Restart',        primary:true, fn:"startMode('fireflies')"},
      {id:'scramble',  label:'Scramble Phases',primary:false,fn:'scrambleFireflies()'},
    ],
    footer:`Watch the sync bar climb as fireflies lock phases. Try high <em>Diversity</em> + low <em>Coupling</em> to see desynchronized chaos.`,
  },
};

function buildSidebar(m) {
  const meta = META[m];
  const p    = P[m];
  let html   = '';

  html += `<div class="sb-section">
    <div class="sb-title">Algorithm</div>
    <div class="algo-desc"><strong>${meta.title}</strong><br><br>${meta.desc}</div>
    <div class="legend">${meta.legend.map(l=>`
      <div class="legend-item">
        <div class="legend-dot" style="background:${l.color};color:${l.color}"></div>
        <span>${l.label}</span>
      </div>`).join('')}
    </div>
  </div>`;

  html += `<div class="sb-section"><div class="sb-title">Parameters</div>`;
  for(const c of meta.controls){
    html+=`<div class="slider-row">
      <div class="slider-meta">
        <span class="slider-name">${c.label}</span>
        <span class="slider-val" id="sv-${c.id}">${p[c.key]}</span>
      </div>
      <input type="range" id="sl-${c.id}" min="${c.min}" max="${c.max}" step="${c.step}" value="${p[c.key]}"
        oninput="onSlider('${c.mode}','${c.key}','${c.id}',this.value)">
    </div>`;
  }
  html+=`</div>`;

  html+=`<div class="sb-section"><div class="sb-title">Actions</div><div class="btn-row">`;
  for(const a of meta.actions){
    const cls=a.primary?'btn primary':'btn';
    const fn=a.toggle?`toggleMouseMode(this)`:a.fn?a.fn:'';
    html+=`<button class="${cls}" id="${a.id}" onclick="${fn}">${a.label}</button>`;
  }
  html+=`</div></div>`;

  html+=`<div class="sb-section"><div class="sb-title">Live Stats</div>
    <div class="stats-grid" id="stats-grid">
      <div class="stat-card"><div class="stat-val" id="s0">—</div><div class="stat-lbl" id="sl0">—</div></div>
      <div class="stat-card"><div class="stat-val" id="s1">—</div><div class="stat-lbl" id="sl1">—</div></div>
      <div class="stat-card"><div class="stat-val" id="s2">—</div><div class="stat-lbl" id="sl2">—</div></div>
      <div class="stat-card"><div class="stat-val" id="s3">—</div><div class="stat-lbl" id="sl3">—</div></div>
    </div>
  </div>`;

  document.getElementById('sidebar').innerHTML=html;
}

function onSlider(m,key,id,val){
  P[m][key]=parseFloat(val);
  const el=document.getElementById('sv-'+id);
  if(el) el.textContent=parseFloat(val).toFixed(
    val.includes('.')?Math.min(3,(val.split('.')[1]||'').length):0
  );
  if(key==='diversity'){
    for(const f of flies) f.freq=0.055+(Math.random()-0.5)*P.fireflies.diversity;
  }
}

function setStat(i,val,lbl){
  const v=document.getElementById('s'+i),l=document.getElementById('sl'+i);
  if(v)v.textContent=val; if(l)l.textContent=lbl;
}

function updateStats(){
  if(mode==='boids'){
    const n=boids.length;
    const avgSpd=boids.reduce((s,b)=>s+Math.sqrt(b.vx**2+b.vy**2),0)/n;
    const cx=boids.reduce((s,b)=>s+b.x,0)/n, cy=boids.reduce((s,b)=>s+b.y,0)/n;
    const spread=Math.sqrt(boids.reduce((s,b)=>s+(b.x-cx)**2+(b.y-cy)**2,0)/n);
    const cohIdx=Math.max(0,100-Math.round(spread/Math.max(canvas.width,canvas.height)*200));
    setStat(0,n,'Boids');
    setStat(1,avgSpd.toFixed(1),'Avg Speed');
    setStat(2,Math.round(spread)+'px','Spread');
    setStat(3,cohIdx+'%','Cohesion');
  } else if(mode==='ants'){
    const returning=ants.filter(a=>a.state==='return').length;
    const foodLeft=foods.reduce((s,f)=>s+f.amt,0);
    const foodTotal=foods.reduce((s,f)=>s+f.max,0);
    const active=foods.filter(f=>f.amt>0).length;
    setStat(0,ants.length,'Ants');
    setStat(1,returning,'Returning');
    setStat(2,Math.round(foodLeft/foodTotal*100)+'%','Food Left');
    setStat(3,active+'/'+foods.length,'Sources');
  } else if(mode==='pso'){
    const conv=psoParticles.filter(p=>{
      const dx=p.x-(gBest?.x||0),dy=p.y-(gBest?.y||0);
      return Math.sqrt(dx*dx+dy*dy)<40;
    }).length;
    setStat(0,psoParticles.length,'Particles');
    setStat(1,psoIter,'Iterations');
    setStat(2,conv,'Converged');
    setStat(3,gBestVal.toFixed(1),'Best Value');
  } else {
    const flashing=flies.filter(f=>f.bright>0.4).length;
    setStat(0,flies.length,'Fireflies');
    setStat(1,flashing,'Flashing');
    setStat(2,Math.round(syncR*100)+'%','Sync Level');
    setStat(3,syncR>=0.85?'Yes':'No','In Sync?');
  }
}

function updateFooter(m){
  document.getElementById('footer-text').innerHTML=META[m].footer;
}

// ════════════════════════════════════════════════════════════
//  ACTIONS & HELPERS
// ════════════════════════════════════════════════════════════
function toggleMouseMode(btn){
  mouseRepel=!mouseRepel;
  if(btn){btn.textContent='Mouse: '+(mouseRepel?'Repel':'Attract');btn.classList.toggle('active-toggle',mouseRepel);}
}

function rebuildLandscape(){
  buildLandscape();
  gBest=null; gBestVal=-Infinity;
  for(const p of psoParticles){p.pbv=-Infinity;}
}

function scrambleFireflies(){
  for(const f of flies) f.phase=Math.random()*Math.PI*2;
}

// ════════════════════════════════════════════════════════════
//  MOUSE
// ════════════════════════════════════════════════════════════
canvas.addEventListener('mousemove',e=>{
  const r=canvas.getBoundingClientRect();
  mx=e.clientX-r.left; my=e.clientY-r.top;
});
canvas.addEventListener('mouseleave',()=>{mx=-9999;my=-9999;});
canvas.addEventListener('mousedown',()=>mouseDown=true);
canvas.addEventListener('mouseup',()=>mouseDown=false);

// ════════════════════════════════════════════════════════════
//  TAB SWITCHING
// ════════════════════════════════════════════════════════════
document.querySelectorAll('.tab').forEach(t=>{
  t.addEventListener('click',()=>{
    document.querySelectorAll('.tab').forEach(x=>x.classList.remove('active'));
    t.classList.add('active');
    startMode(t.dataset.mode);
  });
});

// ════════════════════════════════════════════════════════════
//  RESIZE
// ════════════════════════════════════════════════════════════
let resizeTimer=null;
window.addEventListener('resize',()=>{
  clearTimeout(resizeTimer);
  resizeTimer=setTimeout(()=>{
    resizeCanvas();
    if(mode==='ants') initAntGrid();
    if(mode==='pso')  buildLandscape();
  },120);
});

// ════════════════════════════════════════════════════════════
//  BOOT
// ════════════════════════════════════════════════════════════
window.addEventListener('load',()=>{
  resizeCanvas();
  startMode('boids');
});
