/* Serial Progress for Lampa, v0.1.0. Read-only, no external requests. */
(function () {
    'use strict';
    var ID = 'sp-card-progress';
    var initialized = false, current = null, timer;
    function num(v) { v = Number(v); return isFinite(v) && v > 0 ? Math.floor(v) : 0; }
    function dateToday() {
        var d = new Date();
        return d.getFullYear() + '-' + ('0' + (d.getMonth()+1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    }
    function seasonsOf(card, data) {
        var groups = {}, dates = {}, source = data.episodes || {}, i;
        function add(s, n) { if (s && n) groups[s] = Math.max(groups[s] || 0, n); }
        (Array.isArray(card.seasons) ? card.seasons : []).forEach(function (item) {
            if (item) add(num(item.season_number), num(item.episode_count));
        });
        function read(items, fallback) {
            if (!Array.isArray(items)) return;
            items.forEach(function (item) {
                if (!item) return;
                var s = num(item.season_number == null ? fallback : item.season_number), e = num(item.episode_number);
                if (!s || !e) return;
                add(s,e);
                if (item.air_date) dates[s + ':' + e] = String(item.air_date).slice(0,10);
            });
        }
        read(source.episodes_original, 0);
        read(source.episodes, num(source.season_number) || num(source.seasons_count) || (num(card.number_of_seasons) === 1 ? 1 : 0));
        var last = card.last_episode_to_air, next = card.next_episode_to_air;
        [last,next].forEach(function (ep) { if (ep) read([ep],0); });
        if (num(card.number_of_seasons) === 1) add(1,num(card.number_of_episodes));
        var result = [];
        Object.keys(groups).sort(function(a,b){return Number(a)-Number(b);}).forEach(function(k){
            var s = Number(k), episodes = [];
            for (i=1;i<=groups[k];i++) {
                var date = dates[s+':'+i], future = date && date > dateToday();
                // For episodes beyond the last known aired episode, do not claim they have aired.
                var afterLast = last && num(last.season_number) && (s > num(last.season_number) || (s === num(last.season_number) && i > num(last.episode_number)));
                episodes.push({number:i, pending: Boolean(future || (!date && afterLast))});
            }
            result.push({number:s, episodes:episodes});
        });
        return result;
    }
    function percent(card,s,e) {
        var t = Lampa.Timeline, p = 0, name = card.original_name || card.original_title || card.name || card.title;
        if (!t) return 0;
        if (typeof t.watchedEpisode === 'function') {
            try { p = Number(t.watchedEpisode(card,s,e)) || 0; } catch (ignore) {}
        }
        if (!p && name && typeof t.view === 'function' && Lampa.Utils && Lampa.Utils.hash) {
            try {
                var meta = typeof t.link === 'function' ? t.link(card,s,e) : undefined;
                var road = t.view(Lampa.Utils.hash([s,s>10?':':'',e,name].join('')),meta);
                p = Number(road && road.percent) || 0;
            } catch (ignore) {}
        }
        return Math.max(0,Math.min(100,p));
    }
    function model(card,data) {
        var rows=seasonsOf(card,data), done=0, total=0, listed=0, next=null;
        rows.forEach(function(row){
            row.done=0; row.available=0;
            row.episodes.forEach(function(ep){
                ep.percent=percent(card,row.number,ep.number);
                if (ep.percent>0) ep.pending=false;
                ep.status=ep.percent>=90?'done':ep.percent>0?'partial':ep.pending?'pending':'unseen';
                listed++;
                if (!ep.pending) { total++; row.available++; }
                if (ep.status==='done') {done++;row.done++;}
                else if (!ep.pending && !next) next={season:row.number,episode:ep.number};
            });
        });
        var incomplete=(num(card.number_of_episodes)>listed || num(card.number_of_seasons)>rows.length);
        return {rows:rows,done:done,total:total,listed:listed,next:next,incomplete:incomplete};
    }
    function el(tag,cls,txt) {
        var node=document.createElement(tag); if(cls) node.className=cls;
        if(txt!==undefined) node.textContent=txt; return node;
    }
    function render() {
        if(!current || !current.root || !document.documentElement.contains(current.root)) return;
        var root=current.root, card=current.card, data=current.data;
        var anchor=root.querySelector('.full-start-new__details, .full-start__details');
        if(!anchor) return;
        var old=root.querySelector('.'+ID), box=el('div',ID), m=model(card,data);
        if(old) old.parentNode.removeChild(old);
        if(!m.rows.length) { box.appendChild(el('div','sp-muted','Прогресс: нет данных о сериях')); }
        else {
            var summary='Просмотрено: '+m.done+' из '+m.total;
            if(m.incomplete) summary+=' (известные серии)';
            else if(m.listed>m.total) summary+=' вышедших';
            box.appendChild(el('div','sp-summary',summary));
            var bar=el('div','sp-bar'), fill=el('div','sp-fill');
            fill.style.width=(m.total?Math.round(m.done*100/m.total):0)+'%'; bar.appendChild(fill);box.appendChild(bar);
            m.rows.forEach(function(row){
                var line=el('div','sp-season'), label=el('div','sp-label','Сезон '+row.number+' · '+row.done+'/'+row.available), eps=el('div','sp-episodes');
                row.episodes.forEach(function(ep){
                    var badge=el('span','sp-ep sp-'+ep.status,String(ep.number));
                    badge.title=ep.status==='pending'?'Не вышла / дата не подтверждена':ep.percent+'%';
                    eps.appendChild(badge);
                });
                line.appendChild(label);line.appendChild(eps);box.appendChild(line);
            });
            var foot=m.next?'Следующая: сезон '+m.next.season+', серия '+m.next.episode:(m.incomplete?'Список серий неполный':m.total?'Все известные вышедшие серии просмотрены':'Нет известных вышедших серий');
            box.appendChild(el('div','sp-muted',foot));
        }
        anchor.parentNode.insertBefore(box,anchor.nextSibling);
    }
    function safeRender(){try{render();}catch(e){if(window.console)console.warn('[Serial Progress]',e);}}
    function schedule(){clearTimeout(timer);timer=setTimeout(safeRender,160);}
    function start(){
        if(initialized || window.__lampaSerialProgress || !window.Lampa || !Lampa.Listener || !Lampa.Timeline) return;
        initialized=true;window.__lampaSerialProgress=true;
        var css=el('style');css.id=ID+'-css';css.textContent=
          '.'+ID+'{margin:.65em 0 .45em;max-width:37em;color:#fff;font-size:.85em;text-shadow:0 1px 3px #111;}' +
          '.'+ID+' .sp-summary{font-weight:600;color:#8ce5a9;margin-bottom:.3em;}' +
          '.'+ID+' .sp-bar{height:.3em;background:rgba(255,255,255,.25);border-radius:1em;overflow:hidden;margin-bottom:.45em;max-width:24em;}' +
          '.'+ID+' .sp-fill{height:100%;background:#60ce88;}' +
          '.'+ID+' .sp-season{display:flex;align-items:flex-start;margin:.25em 0;}' +
          '.'+ID+' .sp-label{min-width:8.6em;padding-top:.12em;flex-shrink:0;}' +
          '.'+ID+' .sp-episodes{display:flex;flex-wrap:wrap;}' +
          '.'+ID+' .sp-ep{min-width:1.55em;padding:.12em .26em;margin:0 .22em .22em 0;text-align:center;border-radius:.28em;background:rgba(95,99,106,.86);box-sizing:border-box;}' +
          '.'+ID+' .sp-done{background:#236e45;} .'+ID+' .sp-partial{background:#8c6419;} .'+ID+' .sp-pending{background:transparent;border:1px dashed #9b9b9b;color:#ccc;}' +
          '.'+ID+' .sp-muted{opacity:.9;font-size:.87em;margin-top:.25em;}';
        document.head.appendChild(css);
        Lampa.Listener.follow('full',function(e){
            try{
                if(e.type!=='complite' && e.type!=='complete')return;
                var data=e.data || {}, card=data.movie || (e.object && e.object.card) || {};
                if(!(card.original_name || card.first_air_date || card.number_of_seasons || card.media_type==='tv'))return;
                var root=e.body && (e.body.nodeType?e.body:e.body[0]);
                if(!root && e.link && typeof e.link.render==='function'){var r=e.link.render();root=r && (r.nodeType?r:r[0]);}
                if(!root)return;
                current={root:root,card:card,data:data};safeRender();schedule();
            }catch(err){if(window.console)console.warn('[Serial Progress]',err);}
        });
        if(Lampa.Timeline.listener && typeof Lampa.Timeline.listener.follow==='function'){
            Lampa.Timeline.listener.follow('update',schedule);
            Lampa.Timeline.listener.follow('read',schedule);
        }
        if(Lampa.Listener && typeof Lampa.Listener.follow==='function') Lampa.Listener.follow('state:changed',function(e){if(e && e.target==='timeline')schedule();});
        if(window.console)console.log('[Serial Progress] v0.1.0 loaded');
    }
    if(window.Lampa && Lampa.Listener && Lampa.Timeline)start();
    else {var attempts=0, wait=setInterval(function(){if(window.Lampa && Lampa.Listener && Lampa.Timeline){clearInterval(wait);start();}else if(++attempts>120)clearInterval(wait);},500);}
})();
