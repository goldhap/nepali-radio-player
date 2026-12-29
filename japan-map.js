/* Japan real map — JP stations by prefecture pin/cluster.
   Boundary: geoBoundaries gbOpen JPN ADM0 (MLIT), CC BY 4.0.
   Pins are prefecture centres (approx); unknown-prefecture stations
   are grouped as "Online / Japan" — no invented locations. */
(function () {
  'use strict';
  var CENTRES = {
    Hokkaido:[142.8,43.4], Aomori:[140.7,40.8], Iwate:[141.5,39.7], Miyagi:[140.9,38.3],
    Akita:[140.4,39.7], Yamagata:[140.2,38.4], Fukushima:[140.4,37.4], Ibaraki:[140.4,36.3],
    Tochigi:[139.9,36.6], Gunma:[138.9,36.5], Saitama:[139.4,36.0], Chiba:[140.3,35.6],
    Tokyo:[139.7,35.7], Kanagawa:[139.4,35.4], Niigata:[139.0,37.9], Toyama:[137.2,36.7],
    Ishikawa:[136.6,36.6], Fukui:[136.2,35.9], Yamanashi:[138.6,35.7], Nagano:[138.2,36.2],
    Gifu:[137.0,35.7], Shizuoka:[138.4,35.0], Aichi:[137.1,35.2], Mie:[136.5,34.7],
    Shiga:[136.1,35.2], Kyoto:[135.7,35.2], Osaka:[135.5,34.7], Hyogo:[135.0,34.9],
    Nara:[135.8,34.4], Wakayama:[135.4,34.0], Tottori:[133.9,35.4], Shimane:[132.7,35.1],
    Okayama:[133.9,34.9], Hiroshima:[132.6,34.6], Yamaguchi:[131.6,34.2], Tokushima:[134.3,33.9],
    Kagawa:[134.0,34.2], Ehime:[132.9,33.7], Kochi:[133.5,33.5], Fukuoka:[130.6,33.7],
    Saga:[130.1,33.3], Nagasaki:[129.9,32.9], Kumamoto:[130.7,32.8], Oita:[131.5,33.2],
    Miyazaki:[131.3,32.3], Kagoshima:[130.6,31.4], Okinawa:[127.8,26.5]
  };
  var LON0=128.5,LON1=146.5,LAT0=30.5,LAT1=46,W=720,H=620;
  function X(lon){return (lon-LON0)/(LON1-LON0)*W;}
  function Y(lat){return (LAT1-lat)/(LAT1-LAT0)*H;}

  var section, groups={}, stations=[], selected=null, scale=1, tx=0, ty=0, gEl=null;

  function el(tag, cls, text){var e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;}

  function build() {
    var meta=document.querySelector('.directory-meta');
    if(!meta||document.getElementById('jpMap'))return;
    section=el('section','jp-map'); section.id='jpMap'; section.hidden=true;
    section.setAttribute('aria-label','Japan map of JP radio stations');
    var head=el('div','jp-map-head');
    var titles=el('div'); titles.appendChild(el('h3',null,'🗾 Japan Map · 日本'));
    var sub=el('p',null,'Prefecture pin tap gara — station list auchha'); sub.id='jpMapSub';
    titles.appendChild(sub); head.appendChild(titles);
    var tools=el('div','jp-map-tools');
    [['＋','Zoom in',function(){zoom(1.3);}],
     ['－','Zoom out',function(){zoom(1/1.3);}],
     ['⌂','Reset map',function(){scale=1;tx=ty=0;apply();}]]
     .forEach(function(t){var b=el('button',null,t[0]);b.type='button';b.setAttribute('aria-label',t[1]);b.addEventListener('click',t[2]);tools.appendChild(b);});
    head.appendChild(tools); section.appendChild(head);
    var wrap=el('div','jp-map-svgwrap'); wrap.id='jpMapWrap'; section.appendChild(wrap);
    var chips=el('div','jp-map-chips'); chips.id='jpMapChips'; section.appendChild(chips);
    var list=el('div','jp-map-list'); list.id='jpMapList'; section.appendChild(list);
    section.appendChild(el('p','jp-map-note','Pin = prefecture centre approx (exact GPS hoina). Map: geoBoundaries / MLIT, CC BY 4.0.'));
    meta.parentNode.insertBefore(section, meta.nextSibling);
    drag(wrap);
    load();
    watch();
  }
  function apply(){ if(gEl)gEl.setAttribute('transform','translate('+tx+','+ty+') scale('+scale+')'); }
  function zoom(f){ scale=Math.min(4,Math.max(1,scale*f)); if(scale===1){tx=ty=0;} apply(); }
  function drag(wrap){
    var down=null;
    wrap.addEventListener('pointerdown',function(e){down={x:e.clientX,y:e.clientY,tx:tx,ty:ty};});
    wrap.addEventListener('pointermove',function(e){if(!down)return;var r=wrap.getBoundingClientRect();
      tx=down.tx+(e.clientX-down.x)/r.width*W; ty=down.ty+(e.clientY-down.y)/r.height*H; apply();});
    ['pointerup','pointercancel','pointerleave'].forEach(function(ev){wrap.addEventListener(ev,function(){down=null;});});
  }
  function load(){
    Promise.all([
      fetch('japan-outline.json').then(function(r){return r.json();}),
      fetch('radios.json').then(function(r){return r.json();})
    ]).then(function(res){
      stations=res[1].filter(function(s){return s.country==='JP';});
      groups={};
      stations.forEach(function(s){
        var k=(s.prefecture&&CENTRES[s.prefecture])?s.prefecture:'Online / Japan';
        (groups[k]=groups[k]||[]).push(s);
      });
      draw(res[0].rings);
      var sub=document.getElementById('jpMapSub');
      if(sub)sub.textContent=stations.length+' JP station · prefecture pin tap gara';
    }).catch(function(){});
  }
  function draw(rings){
    var wrap=document.getElementById('jpMapWrap'); if(!wrap)return;
    var NS='http://www.w3.org/2000/svg';
    var svg=document.createElementNS(NS,'svg');
    svg.setAttribute('viewBox','0 0 '+W+' '+H); svg.setAttribute('role','img');
    svg.setAttribute('aria-label','Map of Japan with radio station pins by prefecture');
    gEl=document.createElementNS(NS,'g');
    rings.forEach(function(ring){
      var pts=ring.filter(function(p){return p[0]>=LON0-1&&p[1]>=LAT0-1;});
      if(pts.length<3)return;
      var path=document.createElementNS(NS,'path');
      path.setAttribute('class','jp-land');
      path.setAttribute('d','M'+pts.map(function(p){return X(p[0]).toFixed(1)+','+Y(p[1]).toFixed(1);}).join(' L')+' Z');
      gEl.appendChild(path);
    });
    Object.keys(groups).forEach(function(k){
      if(k==='Online / Japan')return;
      var c=CENTRES[k], n=groups[k].length;
      var g=document.createElementNS(NS,'g');
      g.setAttribute('class','jp-pin'); g.setAttribute('role','button');
      g.setAttribute('tabindex','0'); g.setAttribute('aria-pressed','false');
      g.setAttribute('aria-label',k+': '+n+' stations');
      g.dataset.pref=k;
      var r=n>=10?20:(n>=4?16:13);
      var circle=document.createElementNS(NS,'circle');
      circle.setAttribute('cx',X(c[0])); circle.setAttribute('cy',Y(c[1])); circle.setAttribute('r',r);
      var t=document.createElementNS(NS,'text');
      t.setAttribute('x',X(c[0])); t.setAttribute('y',Y(c[1])+4); t.textContent=n;
      var lab=document.createElementNS(NS,'text');
      lab.setAttribute('class','jp-pin-label');
      lab.setAttribute('x',X(c[0])); lab.setAttribute('y',Y(c[1])-r-5); lab.textContent=k;
      g.appendChild(circle); g.appendChild(t); g.appendChild(lab);
      g.addEventListener('click',function(){select(k);});
      g.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();select(k);}});
      gEl.appendChild(g);
    });
    svg.appendChild(gEl); wrap.appendChild(svg);
    var chips=document.getElementById('jpMapChips');
    Object.keys(groups).sort(function(a,b){return groups[b].length-groups[a].length;}).forEach(function(k){
      var b=el('button',null,k+' · '+groups[k].length); b.type='button';
      b.setAttribute('aria-pressed','false'); b.dataset.pref=k;
      b.addEventListener('click',function(){select(k);});
      chips.appendChild(b);
    });
  }
  function select(k){
    selected=k;
    document.querySelectorAll('.jp-pin,.jp-map-chips button').forEach(function(n){
      n.setAttribute('aria-pressed', n.dataset.pref===k?'true':'false');
    });
    var list=document.getElementById('jpMapList'); list.innerHTML='';
    (groups[k]||[]).forEach(function(s){
      var b=el('button',null,'▶  '+s.name); b.type='button';
      b.addEventListener('click',function(){
        var card=document.querySelector('.station-card[data-station-id="'+CSS.escape(s.id)+'"]');
        if(card){card.scrollIntoView({behavior:'smooth',block:'center'});card.click();}
      });
      list.appendChild(b);
    });
  }
  function watch(){
    var sel=document.getElementById('provinceFilter');
    function sync(){ if(section)section.hidden=!(sel&&sel.value==='JP'); }
    if(sel){sel.addEventListener('change',sync);sel.addEventListener('input',sync);}
    document.addEventListener('click',function(){setTimeout(sync,60);});
    sync();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',build);
  else build();
})();
