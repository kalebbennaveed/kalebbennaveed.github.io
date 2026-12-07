// Adapted directly from pred-safety-autdrive/slides/teaching.js.
// Same six steps, trajectories and animation; S/B notation matches the poster.
/* Interactive teaching examples. All numbers are illustrative, not run evidence. */
(() => {
  'use strict';
  const navy = '#00274c', blue = '#1679ad', green = '#237b63', red = '#b94636', gray = '#667681';
  const text = (x,y,s,size=25,color=navy,weight=400,anchor='start') => `<text x='${x}' y='${y}' font-size='${size}' fill='${color}' font-weight='${weight}' text-anchor='${anchor}'>${s}</text>`;
  const line = (x1,y1,x2,y2,color=gray,width=2,extra='') => `<line x1='${x1}' y1='${y1}' x2='${x2}' y2='${y2}' stroke='${color}' stroke-width='${width}' ${extra}/>`;
  const rect = (x,y,w,h,fill,stroke='none') => `<rect x='${x}' y='${y}' width='${w}' height='${h}' rx='3' fill='${fill}' stroke='${stroke}'/>`;
  const dot = (x,y,color,r=7) => `<circle cx='${x}' cy='${y}' r='${r}' fill='${color}'/>`;
  const svg = (content,height=470,label='') => `<svg viewBox='0 0 1450 ${height}' role='img' aria-label='${label}' xmlns='http://www.w3.org/2000/svg'>${content}</svg>`;
  const path = (points,color,width=4,extra='') => `<path d='${points.map((p,i)=>(i?'L':'M')+p.join(',')).join(' ')}' fill='none' stroke='${color}' stroke-width='${width}' ${extra}/>`;

  // Exact double-integrator trajectories for the teaching example.
  function stateAt(t,switchTime) {
    const nominal = Math.min(t,switchTime);
    const braking = Math.max(0,Math.min(2,t-switchTime));
    return {p:6*nominal+6*braking-1.5*braking*braking,v:6-3*braking};
  }
  function gatekeeper(step) {
    const px = p=>75+p*75, py = v=>410-v*31;
    let s = text(75,30,'Candidate preview on the road',25,navy,700);
    s += rect(55,65,960,64,'#edf2f5')+rect(px(10),65,190,64,'#f5dbd5');
    s += text(px(10)+15,54,'Obstacle',24,red,700);
    s += text(75,151,'Rejected candidates are simulated here. The car never executes them.',18,gray);
    s += text(75,184,'State trajectory: position and speed',25,navy,700);
    s += rect(75,196,750,214,'#f6faf8')+rect(px(10),196,190,214,'#f5dbd5');
    s += text(120,345,'Safe set S',22,green,700);
    s += line(75,410,1015,410)+line(75,195,75,410);
    s += `<text x='12' y='330' transform='rotate(-90 12 330)' font-size='20' fill='${gray}'>Speed (m/s)</text>`;
    s += text(1020,472,'Position (m)',20,gray,400,'end');
    for (const v of [0,3,6]) s += text(60,py(v)+6,String(v),20,navy,400,'end');
    for (const p of [0,3,6,9,12]) s += text(px(p),438,String(p),20,navy,400,'middle');
    s += line(75,410,px(9.8),410,green,9)+text(235,462,'Backup set B: stopped states before the obstacle',22,green,700);
    if (step>=1) {
      s += line(75,py(6),px(12),py(6),blue,4,"stroke-dasharray='9 6'");
      s += line(75,98,px(12),98,blue,3,"stroke-dasharray='9 6'");
      s += text(555,py(6)-17,'Nominal trajectory',22,blue,700);
    }
    if (step>=2) {
      for (const ts of [.9,.6,.3]) {
        const selected = step>=4 && ts===.6;
        const rejected = step>=3 && ts===.9;
        const color = selected ? green : rejected ? red : '#8b9eaa';
        const points = Array.from({length:61},(_,i)=>{const st=stateAt(ts+2*i/60,ts);return [px(st.p),py(st.v)];});
        s += path(points,color,selected?6:3,selected||rejected?'':"stroke-dasharray='5 5'");
        s += dot(px(6*ts),py(6),color,6)+dot(px(6*ts+6),py(0),color,6);
        s += text(px(6*ts),py(6)-17,`Tₛ=${ts.toFixed(1)} s`,20,color,700,'middle');
      }
    }
    if (step>=4) s += line(75,py(6),px(3.6),py(6),blue,6);
    s += `<g data-car transform='translate(${px(0)},98)'>${rect(-20,-13,40,26,navy)}${rect(-5,-10,17,20,'#cadde9')}</g>`;
    s += `<circle data-state cx='75' cy='${py(6)}' r='10' fill='${navy}' stroke='white' stroke-width='2'/>`;
    const panels = [
      ['Start from the current state','The car moves toward an obstacle.','Position and speed define its state.','The green line is the backup set:','zero speed, before the obstacle.'],
      ['Propose nominal motion','The nominal controller keeps','the desired speed.','This unchecked trajectory','would reach the obstacle.'],
      ['Construct several candidates','Follow the nominal trajectory','until a switching time Tₛ.','Then apply the same braking','controller to each candidate.'],
      ['Reject the latest switch','Tₛ = 0.9 s: braking begins late.','The trajectory enters the obstacle','before the car stops.','A backup controller alone','does not make a candidate safe.'],
      ['Accept an earlier switch','Tₛ = 0.6 s: the entire motion','avoids the obstacle and reaches B.','It is the longest passing option','in this tested set.','The 0.3 s option is not needed.'],
      ['Commit the accepted trajectory','Store nominal motion plus backup.','The car can follow this plan','all the way to a safe stop.','Backup control keeps it in B.']
    ];
    const panel = panels[step];
    s += text(1060,85,panel[0],25,navy,700);
    panel.slice(1).forEach((t,i)=>s+=text(1060,139+i*43,t,22));
    return svg(s,490,'Gatekeeper candidates in position-speed space with an obstacle and an invariant stopped backup set');
  }

  function init() {
    const demos=[];
    document.querySelectorAll('.teaching-demo').forEach(root=>{
      const kind=root.dataset.demo;
      const count=6;
      let step=0, timer=null, frame=null;
      root.innerHTML=`<div class='demo-screen'></div><div class='demo-controls'><button type='button' data-back>Previous step</button><button type='button' data-next>Next step</button><button type='button' data-play>Play</button><span class='demo-status' aria-live='polite'></span></div>`;
      const screen=root.querySelector('.demo-screen'), back=root.querySelector('[data-back]'), next=root.querySelector('[data-next]'), play=root.querySelector('[data-play]'), status=root.querySelector('.demo-status');
      function stop() { clearInterval(timer);timer=null;cancelAnimationFrame(frame);frame=null;play.textContent='Play'; }
      function draw() {
        cancelAnimationFrame(frame);
        screen.innerHTML=gatekeeper(step);
        back.disabled=step===0; next.disabled=step===count-1;
        status.textContent=`Step ${step+1} of ${count}`;
        if(kind==='gatekeeper' && step>=3) {
          const ts=step===3?.9:.6, duration=ts+2;
          const car=screen.querySelector('[data-car]'), state=screen.querySelector('[data-state]');
          const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          let start;
          const move=now=>{
            if(start===undefined) start=now;
            const f=reduced?1:Math.min(1,(now-start)/3200);
            const st=stateAt(duration*f,ts);
            car.setAttribute('transform',`translate(${75+75*st.p},98)`);
            state.setAttribute('cx',String(75+75*st.p));state.setAttribute('cy',String(410-31*st.v));
            if(f<1) frame=requestAnimationFrame(move);
          };
          frame=requestAnimationFrame(move);
        }
      }
      back.addEventListener('click',()=>{stop();step=Math.max(0,step-1);draw();});
      next.addEventListener('click',()=>{stop();step=Math.min(count-1,step+1);draw();});
      play.addEventListener('click',()=>{
        if(timer) {stop();return;}
        step=0;draw();play.textContent='Pause';
        timer=setInterval(()=>{if(step===count-1){stop();return;}step++;draw();},5200);
      });
      draw(); demos.push({root,stop});
    });
    document.addEventListener('visibilitychange',()=>{if(document.hidden)demos.forEach(d=>d.stop());});
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init); else init();
})();
