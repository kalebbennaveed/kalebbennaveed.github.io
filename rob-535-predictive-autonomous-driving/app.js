/* Worked examples are illustrative. Occupancy, model packets and videos are archived evidence. */
(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const colors = { navy: '#00274c', blue: '#087fa6', purple: '#8653a2', gray: '#566976', gold: '#c2881b' };
  const text = (x, y, value, color = colors.navy, size = 16, anchor = 'start') => `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" text-anchor="${anchor}">${value}</text>`;
  const line = (x1,y1,x2,y2,color=colors.gray,extra='') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="2" ${extra}/>`;
  const svg = (body, label, height=280) => `<svg viewBox="0 0 530 ${height}" role="img" aria-label="${label}">${body}</svg>`;
  function pressed(group, button) {
    document.querySelectorAll(group).forEach(b => b.setAttribute('aria-pressed', String(b === button)));
  }
  function conformal(stage) {
    const x = p => 48 + (p-8)*78;
    let body = line(48,185,477,185);
    for (let p=8;p<=13;p++) body += line(x(p),181,x(p),190)+text(x(p),215,String(p),colors.gray,15,'middle');
    body += text(477,249,'Position along the road (m)',colors.gray,15,'end');
    if (stage < 2) {
      body += `<circle cx="${x(10)}" cy="155" r="8" fill="${colors.blue}"/>`;
      body += text(x(10),126,'Forecast: 10 m',colors.blue,17,'middle');
      if (stage === 1) {
        body += `<circle cx="${x(11.2)}" cy="155" r="8" fill="${colors.gold}"/>`;
        body += text(x(11.2),93,'Observed: 11.2 m',colors.gold,17,'middle');
        body += line(x(10),166,x(11.2),166,colors.purple)+text((x(10)+x(11.2))/2,52,'Error = 1.2 m',colors.purple,20,'middle');
      } else body += text(48,49,'Predict first; compare when the future is observed.',colors.gray,16);
      $('#cp-explanation').textContent = stage===0
        ? 'A past forecast placed a car center at 10 m. The observed position at that future time will tell us the prediction error.'
        : 'The observed center was 11.2 m: an error of 1.2 m. With fixed scale 0.5 m, the scaled error is 2.4. A run’s score R is the largest such error over the whole run.';
    } else {
      body += `<rect x="${x(10.7)}" y="132" width="${2.6*78}" height="44" fill="#e6d9ee" stroke="${colors.purple}" stroke-width="2"/>`;
      body += `<circle cx="${x(12)}" cy="154" r="8" fill="${colors.blue}"/>`;
      body += text(x(12),106,'New forecast: 12 m',colors.blue,18,'middle');
      body += text(x(12),54,'Center region: 10.7–13.3 m',colors.purple,20,'middle');
      $('#cp-explanation').textContent = 'Suppose separate calibration runs gave q = 2.6. With scale 0.5 m, the margin is 1.3 m. Add it on both sides of a new 12 m forecast. The threshold is not estimated from this single error.';
    }
    $('#cp-diagram').innerHTML = svg(body,'Illustrative conformal prediction example on a road-position axis');
  }
  document.querySelectorAll('[data-cp]').forEach(b => b.addEventListener('click',()=>{pressed('[data-cp]',b);conformal(Number(b.dataset.cp));}));
  conformal(0);

  function motion() {
    const delay = Number($('#delay').value), dt=.2;
    let speed=8, distance=0;
    const samples = [[0,speed]];
    for(let i=1;i<=25;i++) {
      const next = i*dt > delay ? Math.max(2,speed-3*dt) : speed;
      distance += .5*(speed+next)*dt;
      speed=next;
      samples.push([i*dt,speed]);
    }
    const x = t=>55+t*83, y=v=>210-v*19;
    let body = line(55,210,470,210)+line(55,43,55,210);
    for(let t=0;t<=5;t++) body+=text(x(t),235,String(t),colors.gray,15,'middle');
    for(const v of [0,2,4,6,8]) body+=text(40,y(v)+5,String(v),colors.gray,15,'end');
    body += text(55,26,'Speed (m/s)',colors.gray,16)+text(470,265,'Time after forecast (s)',colors.gray,15,'end');
    body += line(x(delay),50,x(delay),210,'#a7b9c4','stroke-dasharray="5 5"');
    body += `<path d="${samples.map((p,i)=>(i?'L':'M')+x(p[0])+','+y(p[1])).join(' ')}" fill="none" stroke="${colors.blue}" stroke-width="4"/>`;
    body += text(x(delay)+7,45,'Delay ends',colors.gray,14);
    $('#motion-diagram').innerHTML=svg(body,'Illustrative traffic-car speed forecast with a delay followed by bounded braking');
    $('#delay-value').textContent=delay.toFixed(1)+' s';
    $('#motion-caption').textContent=`Hold 8 m/s for ${delay.toFixed(1)} s, then brake at up to 3 m/s² toward 2 m/s. Predicted travel over 5 s: ${distance.toFixed(1)} m (0.2 s numerical steps).`;
  }
  $('#delay').addEventListener('input',motion);
  motion();

  async function response(path, type='json') {
    const r = await fetch(path);
    if(!r.ok) throw new Error(`Could not load ${path}: ${r.status}`);
    return type==='text' ? r.text() : r.json();
  }
  Promise.all([response('data/input.txt','text'),response('data/output.txt','text')]).then(([input,output])=>{
    $('#record-input').textContent=input;
    $('#record-response').textContent=output;
  }).catch(()=>{
    $('#record-input').textContent='The saved prompt could not load. Use the download link below.';
    $('#record-response').textContent='The saved response could not load. Use the download link below.';
  });
  Promise.all([response('data/occupancy-times.json'),response('data/measurements.json')]).then(([data,measurement])=>{
    const currentPosition=measurement.positions_xy[measurement.actors.indexOf(data.actor)][1];
    function occupancy(index) {
      // Rotate the recorded map into a horizontal view: forward = world y.
      // Preserve physical aspect ratio; lateral dimensions are not exaggerated.
      const x = p=>62+p*11, centerY=145, scale=11;
      const lo=data.lower_xy[index], hi=data.upper_xy[index];
      const width=(hi[1]-lo[1])*scale, height=(hi[0]-lo[0])*scale;
      let body=`<rect x="48" y="109" width="440" height="72" fill="#e9eef1"/>`;
      body+=line(48,145,488,145,'#c8b367','stroke-dasharray="10 8"');
      body+=`<rect x="${x(lo[1])}" y="${centerY-height/2}" width="${width}" height="${height}" fill="#c7a2db" fill-opacity=".65" stroke="${colors.purple}" stroke-width="2"/>`;
      // Current actor center (from the matching recorded observation) and body.
      body+=`<rect x="${x(currentPosition)-2.15*scale}" y="${centerY-.86*scale}" width="${4.3*scale}" height="${1.72*scale}" rx="3" fill="${colors.gold}" stroke="${colors.navy}" stroke-width="1.5"/>`;
      body+=text(x(currentPosition),207,'Car now',colors.navy,16,'middle');
      body+=text(x((lo[1]+hi[1])/2),82,'Possible whole-car occupancy',colors.purple,16,'middle');
      body+=line(62,239,477,239);
      for(const p of [0,10,20,30]) body+=text(x(p),263,String(p),colors.gray,15,'middle');
      body+=text(62,297,'Position along the route (world y, m)',colors.gray,15);
      body+=text(48,28,`Future interval: ${data.interval_starts[index].toFixed(1)}–${data.interval_ends[index].toFixed(1)} s`,colors.navy,20);
      $('#occupancy-diagram').innerHTML=svg(body,'Actual recorded whole-car occupied interval and current car, at a fixed scale',315);
      $('#occupancy-caption').textContent=`Along-route extent: ${lo[1].toFixed(1)}–${hi[1].toFixed(1)} m. Across-route width: ${(hi[0]-lo[0]).toFixed(2)} m. The scale stays fixed when switching times.`;
    }
    document.querySelectorAll('[data-occupancy]').forEach(b=>b.addEventListener('click',()=>{pressed('[data-occupancy]',b);occupancy(Number(b.dataset.occupancy));}));
    occupancy(0);
  }).catch(()=>{$('#occupancy-caption').textContent='The archived forecast could not load. The source is data/occupancy-times.json.';});

  const scenarios={
    intersection:{title:'Intersection.',description:'Yield to cross traffic, then cross the priority road. This recorded run reaches the goal.',outcome:'Goal reached at 13.86 s'},
    lane_change:{title:'Lane change.',description:'Move into the adjacent lane while accounting for traffic behind and ahead. This recorded run reaches the goal.',outcome:'Goal reached at 11.82 s'},
    overtaking:{title:'Overtaking.',description:'Attempt to pass a slower lead car and return to the original lane. This run does not complete the maneuver before the time limit.',outcome:'Timeout at 24 s · no collision'}
  };
  document.querySelectorAll('[data-scenario]').forEach(button=>button.addEventListener('click',()=>{
    const key=button.dataset.scenario, scenario=scenarios[key], video=$('#mujoco-video');
    pressed('[data-scenario]',button);
    video.pause();
    video.poster=`assets/images/mujoco-${key}.jpg`;
    video.querySelector('source').src=`assets/videos/mujoco-${key}.mp4`;
    video.querySelector('a').href=`assets/videos/mujoco-${key}.mp4`;
    video.setAttribute('aria-label',`Recorded MuJoCo ${key.replace('_',' ')} simulation`);
    video.load();
    $('#scenario-title').textContent=scenario.title;
    $('#scenario-description').textContent=scenario.description;
    $('#scenario-meta').textContent=`Seed 23000 · VLM + conformal + Gatekeeper · ${scenario.outcome}`;
  }));
  document.querySelectorAll('video').forEach(video=>video.addEventListener('play',()=>{
    document.querySelectorAll('video').forEach(other=>{if(other!==video)other.pause();});
  }));
  if(window.renderMathInElement) renderMathInElement(document.body,{
    delimiters:[{left:'\\[',right:'\\]',display:true},{left:'\\(',right:'\\)',display:false}],throwOnError:false
  });
})();
