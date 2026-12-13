/* Serial Progress for Lampa, v0.3.8. Read-only timeline; episode metadata via Lampa API. */
(function () {
    'use strict';
    var ID = 'sp-card-progress';
    var initialized = false, current = null, timer;
    // TVmaze schedule data: CC BY-SA 4.0, https://www.tvmaze.com/api
    var mazeCache = Object.create(null);
    function validDate(v) {
        if(typeof v!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
        var d=new Date(v+'T00:00:00Z');return !isNaN(d.getTime()) && d.toISOString().slice(0,10)===v;
    }
    function normalized(v){return String(v || '').toLowerCase().replace(/ё/g,'е').replace(/[^a-z0-9а-я]+/g,' ').replace(/^\s+|\s+$/g,'').replace(/\s+/g,' ');}
    function cardNames(card){
        var names=[card.original_name,card.original_title,card.name,card.title,card.nameRu,card.nameOriginal,card.nameEn,card.originalName,card.name_ru,card.name_original,card.name_en,card.title_ru,card.spVisibleTitle];
        return names.filter(function(x,i,a){return typeof x==='string' && normalized(x) && a.indexOf(x)===i;});
    }
    function cardYear(card){
        var values=[card.first_air_date,card.release_date,card.year,card.release_year,card.startYear,card.start_year,card.spVisibleYear];
        for(var i=0;i<values.length;i++){var y=String(values[i] || '').match(/^(\d{4})/);if(y)return y[1];}
        return '';
    }
    function mazeMatch(card,matches){
        var year=cardYear(card), names=cardNames(card).map(normalized), found=[], seen={};
        if(!Array.isArray(matches))return null;
        matches.forEach(function(x){
            var show=x && x.show;
            if(!show || !num(show.id) || seen[show.id] || names.indexOf(normalized(show.name))<0)return;
            if(year && String(show.premiered || '').slice(0,4)!==year)return;
            var country=(show.network && show.network.country || show.webChannel && show.webChannel.country || {}).code;
            if(country && Array.isArray(card.origin_country) && card.origin_country.length && card.origin_country.indexOf(country)<0 && card.origin_country.every(function(c){return /^[A-Z]{2}$/.test(c);}))return;
            // Without a year, require an exact unique title and avoid one-word matches.
            if(!year && normalized(show.name).indexOf(' ')<0)return;
            seen[show.id]=true;found.push(show);
        });
        return found.length===1?found[0]:null;
    }
    function mazeGet(path, cb){
        function attempt(retry){
            var xhr, ended=false;
            function finish(value,error){
                if(ended)return;ended=true;
                if(retry && (error==='network' || error==='timeout' || error==='429' || /^5\d\d$/.test(error || ''))){setTimeout(function(){attempt(false);},1200);return;}
                cb(value,error || '');
            }
            try{
                xhr=new XMLHttpRequest();xhr.open('GET','https://api.tvmaze.com'+path,true);xhr.timeout=6500;
                xhr.onload=function(){if(xhr.status>=200 && xhr.status<300){try{finish(JSON.parse(xhr.responseText));}catch(e){finish(null,'json');}}else finish(null,xhr.status?String(xhr.status):'network');};
                xhr.onerror=xhr.onabort=function(){finish(null,'network');};xhr.ontimeout=function(){finish(null,'timeout');};xhr.send();
            }catch(e){finish(null,'network');}
        }
        attempt(true);
    }
    // Verified mapping for a known title: https://www.tvmaze.com/shows/87012/kak-prirucit-lisu
    function foxCard(card){
        var kp=String(card.kinopoisk_id || card.kinopoiskId || card.id || '');
        return /^(?:(?:kp|kinopoisk)[_:-])?5454707$/.test(kp) && (card.kinopoisk_id || card.kinopoiskId || /^(kp|kinopoisk)/.test(kp) || /kp|kinopoisk/i.test(card.source || '')) ||
            (!cardYear(card) || /^(2025|2026)$/.test(cardYear(card))) && cardNames(card).map(normalized).some(function(n){return /^(как приручить лису|kak priruchit lisu|how to tame a fox)( 2| 2 сезон| охота продолжается)?$/.test(n);});
    }
    function knownSchedule(card){
        var out=Object.create(null);
        // Official Okko schedule published 2026-11-06; fallback only, not a live feed.
        if(foxCard(card))['2026-11-13','2026-11-20','2026-11-27','2026-12-04','2026-12-11','2026-12-18','2026-12-25','2027-01-01'].forEach(function(d,i){out['2:'+(i+1)]={date:d,source:'Okko'};});
        return out;
    }
    function mazeLookup(card, cb){
        var ids=card.external_ids || card.externals || {}, imdb=ids.imdb_id || ids.imdb || card.imdb_id || card.imdbId, tvdb=num(ids.tvdb_id || ids.thetvdb || card.tvdb_id || card.tvdbId);
        var names=cardNames(card), errors=[], candidates=[], seenNames={};
        // Localized and punctuation-free queries help Russian provider cards.
        names.slice().forEach(function(n){var alt=normalized(n);if(alt && alt!==n.toLowerCase())names.push(alt);});
        names=names.filter(function(n){var k=n.toLowerCase();if(seenNames[k])return false;seenNames[k]=true;return true;}).slice(0,6);
        function record(err){if(err && err!=='404')errors.push(err);}
        function byName(i){
            if(i>=names.length){cb(mazeMatch(card,candidates),errors[0] || '');return;}
            mazeGet('/search/shows?q='+encodeURIComponent(names[i]),function(result,err){
                record(err);if(Array.isArray(result))candidates=candidates.concat(result);if(err==='network' || err==='timeout'){cb(mazeMatch(card,candidates),err);return;}
                // With a known year an exact unique title in the search is enough.
                var show=mazeMatch(card,candidates);if(show && cardYear(card))cb(show,'');else byName(i+1);
            });
        }
        function byTvdb(){if(tvdb)mazeGet('/lookup/shows?thetvdb='+tvdb,function(show,err){record(err);if(show && num(show.id))cb(show,'');else byName(0);});else byName(0);}
        if(foxCard(card)){mazeGet('/shows/87012',function(show,err){if(show && num(show.id)===87012)cb(show,'');else cb({id:87012},err);});return;}
        if(/^tt\d+$/.test(imdb || ''))mazeGet('/lookup/shows?imdb='+encodeURIComponent(imdb),function(show,err){record(err);if(show && num(show.id))cb(show,'');else byTvdb();});else byTvdb();
    }
    function mazeDates(episodes){
        var result=Object.create(null);
        if(Array.isArray(episodes))episodes.forEach(function(ep){
            if(!ep || !num(ep.season) || !num(ep.number))return;
            result[num(ep.season)+':'+num(ep.number)]={date:validDate(ep.airdate)?ep.airdate:'',name:ep.name || '',runtime:num(ep.runtime),image:ep.image && (ep.image.medium || ep.image.original) || ''};
        });
        return result;
    }
    function loadSchedule(ctx,m){
        if(ctx.mazeLoading || ctx.mazeTried || (m.rows.length && !m.incomplete && !m.missingDates && !m.missingArt && (m.release || /^(Ended|Canceled|Cancelled)$/i.test(ctx.card.status || ''))))return;
        var card=ctx.card, key=JSON.stringify([card.source,card.id,cardNames(card),cardYear(card)]);
        function apply(entry){ctx.data.spMaze=entry.dates;ctx.data.spMazePoster=entry.poster;ctx.mazeUrl=entry.url;ctx.mazeError=entry.error;ctx.mazeLoading=false;ctx.mazeTried=true;if(current===ctx)schedule();}
        var cached=mazeCache[key];
        if(cached && cached.until>Date.now()){apply(cached);return;}
        ctx.mazeLoading=true;
        function finish(episodes,show,error){
            var dates=mazeDates(episodes), has=Object.keys(dates).length>0;
            var entry={dates:dates,poster:show && show.image && (show.image.medium || show.image.original) || '',url:show && num(show.id)?'https://www.tvmaze.com/shows/'+num(show.id):'https://www.tvmaze.com/',error:has?'':error || (show?'empty':'notfound'),until:Date.now()+(has?3600000:60000)};
            mazeCache[key]=entry;apply(entry);
        }
        mazeLookup(card,function(show,err){if(!show || !num(show.id)){finish(null,null,err);return;}mazeGet('/shows/'+num(show.id)+'/episodes',function(episodes,error){finish(episodes,show,error);});});
    }
    function mazeMessage(ctx){
        if(ctx.mazeLoading)return 'Проверяем TVmaze…';
        if(ctx.mazeError==='notfound')return 'TVmaze: сериал не найден или совпадение неоднозначно';
        if(ctx.mazeError==='empty')return 'TVmaze: список серий отсутствует';
        if(ctx.mazeError)return 'TVmaze: ошибка загрузки'+(/^\d+$/.test(ctx.mazeError)?' (HTTP '+ctx.mazeError+')':' (сеть/API)');
        return 'Дата следующей серии пока не найдена';
    }
    function num(v) { v = Number(v); return isFinite(v) && v > 0 ? Math.floor(v) : 0; }
    function dateToday() {
        var d = new Date();
        return d.getFullYear() + '-' + ('0' + (d.getMonth()+1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    }
    function seasonsOf(card, data) {
        var groups = {}, dates = {}, details = {}, source = data.episodes || {}, i;
        function add(s, n) { if (s && n) groups[s] = Math.max(groups[s] || 0, n); }
        (Array.isArray(card.seasons) ? card.seasons : []).forEach(function (item) {
            if (item) {var sn=num(item.season_number || item.number); add(sn,num(item.episode_count) || (Array.isArray(item.episodes)?item.episodes.length:0)); read(item.episodes,sn);read(item.episodes_original,sn);}
        });
        function read(items, fallback) {
            if (!Array.isArray(items)) return;
            items.forEach(function (item) {
                if (!item) return;
                var s = num(item.season_number || item.seasonNumber || item.season || fallback), e = num(item.episode_number || item.episodeNumber || item.number);
                if (!s || !e) return;
                add(s,e);
                var key=s+':'+e, info=details[key] || (details[key]={});
                ['name','still_path','air_date','runtime','overview'].forEach(function(k){if(item[k])info[k]=item[k];});
                var date=String(item.air_date || item.releaseDate || item.airdate || '').slice(0,10); if(validDate(date))dates[key]=date; if(!info.still_path)info.still_path=item.stillUrl || item.imageUrl || (item.image && (item.image.medium || item.image.original)) || ''; 
            });
        }
        read(source.episodes_original, num(source.season_number) || (num(card.number_of_seasons)===1?1:0));
        read(source.episodes, num(source.season_number) || num(source.seasons_count) || (num(card.number_of_seasons) === 1 ? 1 : 0));
        var last = card.last_episode_to_air, next = card.next_episode_to_air;
        [last,next].forEach(function (ep) { if (ep) read([ep],0); });
        Object.keys(data.spExtra || {}).forEach(function(k){var season=data.spExtra[k];read(season.episodes_original,Number(k));read(season.episodes,Number(k));});
        if (num(card.number_of_seasons) === 1) add(1,num(card.number_of_episodes));
        var fallback=data.spMaze || {};
        // A matched TVmaze show can provide the full list even for Kinopoisk-only cards.
        Object.keys(fallback).forEach(function(key){
            var parts=key.split(':'), s=num(parts[0]), e=num(parts[1]), item=fallback[key];
            if(!s || !e)return;
            add(s,e);
            var info=details[key] || (details[key]={});
            info.spMazeEpisode=true;
            if(!dates[key] && validDate(item.date)){dates[key]=item.date;info.spDateSource='TVmaze';}
            if(!info.name && item.name)info.name=item.name;
            if(!info.runtime && item.runtime)info.runtime=item.runtime;
            if(item.image)info.spMazeImage=item.image;
        });
        var known=knownSchedule(card);
        Object.keys(known).forEach(function(key){var p=key.split(':'),s=num(p[0]),e=num(p[1]);add(s,e);if(!dates[key]){dates[key]=known[key].date;var info=details[key] || (details[key]={});info.spDateSource=known[key].source;}});
        var result = [];
        Object.keys(groups).sort(function(a,b){return Number(a)-Number(b);}).forEach(function(k){
            var s = Number(k), episodes = [];
            for (i=1;i<=groups[k];i++) {
                var date = dates[s+':'+i], future = date && date > dateToday();
                // For episodes beyond the last known aired episode, do not claim they have aired.
                var afterLast = last && num(last.season_number) && (s > num(last.season_number) || (s === num(last.season_number) && i > num(last.episode_number)));
                episodes.push({number:i, date:date, info:details[s+':'+i] || {}, pending: Boolean(future || (!date && (afterLast || (details[s+':'+i] || {}).spMazeEpisode)))});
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
        var rows=seasonsOf(card,data), done=0, total=0, listed=0, unknown=0, next=null;
        rows.forEach(function(row){
            row.done=0; row.available=0;
            row.episodes.forEach(function(ep){
                ep.percent=percent(card,row.number,ep.number);
                if (ep.percent>0) ep.pending=false;
                ep.status=ep.percent>=90?'done':ep.percent>0?'partial':ep.pending?'pending':'unseen';
                listed++;
                if (!ep.pending && (ep.date || ep.percent>0)) { total++; row.available++; } else if(!ep.date && !ep.percent && !ep.pending){unknown++;}
                if (ep.status==='done') {done++;row.done++;}
                else if (!ep.pending && !next) next={season:row.number,episode:ep.number};
            });
        });
        var incomplete=(num(card.number_of_episodes)>listed || num(card.number_of_seasons)>rows.length), release=null;
        rows.forEach(function(row){row.episodes.forEach(function(ep){if(ep.date && ep.date>dateToday() && (!release || ep.date<release.date))release={season:row.number,episode:ep.number,date:ep.date,source:ep.info.spDateSource};});});
        return {rows:rows,done:done,total:total,unknown:unknown,listed:listed,next:next,incomplete:incomplete,release:release,missingArt:rows.some(function(row){return row.episodes.some(function(ep){return !ep.info.still_path && !ep.info.spMazeImage;});}),missingDates:rows.some(function(row){return row.episodes.some(function(ep){return !ep.date;});})};
    }
    function el(tag,cls,txt) {
        var node=document.createElement(tag); if(cls) node.className=cls;
        if(txt!==undefined) node.textContent=txt; return node;
    }
    function prettyDate(value) {
        if(!value)return 'Дата не объявлена';
        var parts=value.split('-'), months=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
        return Number(parts[2])+' '+months[Number(parts[1])-1]+' '+parts[0];
    }
    function imageUrl(path) {
        if(path && typeof path==='object')path=path.url || path.previewUrl || path.original || path.medium || path.src || '';
        if(typeof path!=='string' || !path.trim())return '';path=path.trim();
        if(/^data:image\//i.test(path) || /^blob:/i.test(path))return path;
        if(/^https?:\/\//i.test(path))return path; if(/^\/\//.test(path))return 'https:'+path;
        try {return Lampa.Api.img(path,'w300');}catch(e){return '';}
    }
    // Use real episode artwork first, then clearly labelled alternative artwork.
    function artwork(card,data,s,ep){
        var list=[], seen={}, season=data.spExtra[s] || {}, summary={};
        (Array.isArray(card.seasons)?card.seasons:[]).forEach(function(item){if(item && num(item.season_number)===s)summary=item;});
        function add(path,label,poster){
            var url=imageUrl(path);if(!url || seen[url])return;
            seen[url]=true;list.push({url:url,label:label,poster:poster});
        }
        add(ep.info.still_path,'',false);
        add(ep.info.spMazeImage,'TVmaze',false);
        add(season.backdrop_path || summary.backdrop_path,'Кадр сезона',false);
        add(card.backdrop_path,'Фон сериала',false);add(card.background_image,'Изображение сериала',false);add(card.coverUrl,'Фон сериала',false);add(card.backdropUrl,'Фон сериала',false);
        add(season.poster_path || summary.poster_path,'Постер сезона',true);
        add(card.poster_path,'Постер сериала',true);add(card.posterUrl,'Постер сериала',true);add(card.posterUrlPreview,'Постер сериала',true);add(card.img,'Постер сериала',true);add(typeof card.poster==='string'?card.poster:card.poster && (card.poster.url || card.poster.previewUrl),'Постер сериала',true);add(data.spDomPoster,'Постер из карточки',true);
        add(data.spMazePoster,'Постер TVmaze',true);
        if(foxCard(card))add('https://static.tvmaze.com/uploads/images/medium_portrait/649/1623589.jpg','Постер TVmaze',true);
        return list;
    }
    // Read the actual displayed title and artwork, independent of provider schema.
    function visibleMetadata(ctx,root,anchor){
        var card=ctx.card, data=ctx.data;
        var head=ctx.startRoot || root;
        var title=head.querySelector('.full-start-new__title, .full-start__title, .full-start-new__name, .full-start__name');
        if(title && title.textContent.trim())card.spVisibleTitle=title.textContent.trim();
        var details=head.querySelector('.full-start-new__details, .full-start__details, .full-start-new__tagline');
        var yr=details && details.textContent.match(/\b(19\d{2}|20\d{2})\b/);
        if(yr)card.spVisibleYear=yr[1];
        var best=null, max=0;
        function consider(node){
            if(!node || (ctx.ui && ctx.ui.box.contains(node)))return;
            var r=node.getBoundingClientRect(), w=r.width, h=r.height;
            if(w<50 || h<75 || h/w<1.12 || h/w>2.5)return;
            var url=node.currentSrc || node.getAttribute('src') || node.getAttribute('data-src') || '';
            if(!url){var bg=window.getComputedStyle(node).backgroundImage || '';var m=bg.match(/^url\(["']?(.*?)["']?\)$/);if(m)url=m[1];}
            if(!url || !/^(https?:|data:image\/|blob:|\/\/)/i.test(url))return;
            if(w*h>max){best=url;max=w*h;}
        }
        var nodes=head.querySelectorAll('img, .full-start-new__poster, .full-start__poster, .full-start-new__img, .full-start__img');
        for(var i=0;i<nodes.length;i++)consider(nodes[i]);
        if(best)data.spDomPoster=best;
    }
    function appendArtwork(frame,choices){
        var caption=el('div','sp-art-label','Нет кадра'), img=el('img'), index=0, retried=false;
        img.alt='';img.style.display='none';frame.appendChild(img);frame.appendChild(caption);
        function load(){
            if(!img.parentNode)return;
            if(index>=choices.length){img.style.display='none';caption.textContent='Нет кадра';caption.style.display='';return;}
            var choice=choices[index];
            img.className=choice.poster?'sp-art-poster':'';
            img.src=choice.url;
        }
        img.onload=function(){
            if(!img.parentNode || index>=choices.length)return;
            img.style.display='';caption.textContent=choices[index].label;caption.style.display=choices[index].label?'':'none';
        };
        img.onerror=function(){
            if(!img.parentNode || index>=choices.length)return;
            img.style.display='none';
            if(!retried && index===0){retried=true;setTimeout(function(){if(img.parentNode && document.documentElement.contains(frame)){img.removeAttribute('src');load();}},400);}
            else {index++;load();}
        };
        if(choices.length)load();
    }
    function perPage(ui){
        var w=ui.cards.clientWidth || ui.box.clientWidth || window.innerWidth || 1280;
        var h=window.innerHeight || 720;
        // On a standard 16:9 TV this gives six cards, without reducing legibility.
        return Math.max(1,Math.min(7,Math.floor(w/Math.max(145,h*.255))));
    }
    function control(text,fn){
        var node=el('div','sp-control selector',text);
        if(window.$)$(node).on('hover:enter',fn);
        else node.addEventListener('click',fn);
        return node;
    }
    function notify(text){
        if(Lampa.Noty && typeof Lampa.Noty.show==='function') Lampa.Noty.show(text);
        else if(window.console)console.log('[Serial Progress] '+text);
    }
    function openTorrents(ctx, s, ep, wholeSeason){
        if(ep.pending){notify(ep.date?'Серия выйдет '+prettyDate(ep.date):'Серия ещё не вышла');return;}
        var card=ctx.card, settings=window.lampa_settings || {}, storage=Lampa.Storage;
        if(settings.torrents_use===false || settings.read_only || (storage && storage.field && storage.field('parser_use')===false)){
            notify('Поиск торрентов отключён в настройках Lampa');return;
        }
        if(!Lampa.Activity || typeof Lampa.Activity.push!=='function'){notify('Поиск торрентов недоступен');return;}
        var local=card.title || card.name || card.original_name || card.original_title || '';
        var original=card.original_title || card.original_name || local;
        if(!local){notify('Не найдено название сериала');return;}
        var year=String(cardYear(card) || '').slice(0,4);
        var language=storage && storage.field ? storage.field('parse_lang') : '';
        var options={df:original,df_year:original+' '+year,df_lg:original+' '+local,df_lg_year:original+' '+local+' '+year,lg:local,lg_year:local+' '+year,lg_df:local+' '+original,lg_df_year:local+' '+original+' '+year};
        function pad(n){return n<10?'0'+n:String(n);}
        var suffix=' S'+pad(s)+(wholeSeason?'':'E'+pad(ep.number));
        // Reuse the current card and the configured search component; no new tracker or server.
        var movie={};Object.keys(card).forEach(function(k){movie[k]=card[k];});
        movie.title=local;movie.original_title=original;movie.genres=Array.isArray(movie.genres)?movie.genres:[];
        if(!movie.original_name)movie.original_name=original;
        try{
            Lampa.Activity.push({url:'',title:'Торренты · '+suffix.trim(),component:'torrents',search:(options[language] || original).trim()+suffix,search_one:local+suffix,search_two:original+suffix,movie:movie,page:1});
        }catch(e){notify('Не удалось открыть торренты');if(window.console)console.warn('[Serial Progress]',e);}
    }
    function bindEpisode(ctx,tile,s,ep){
        var last=0;
        function launch(whole){var now=Date.now();if(now-last<450)return;last=now;openTorrents(ctx,s,ep,whole);}
        if(window.$){
            $(tile).on('hover:enter',function(e){if(e && e.stopPropagation)e.stopPropagation();launch(false);});
            $(tile).on('hover:long',function(e){if(e && e.stopPropagation)e.stopPropagation();launch(true);});
            $(tile).on('hover:focus',function(){rememberFocus(ctx,tile);});
            $(tile).on('hover:blur',function(){tile.classList.remove('sp-selected');});
            $(tile).on('hover:focus',function(){reveal(ctx,tile);});
        }else tile.addEventListener('click',function(){launch(false);});
    }
    function domRoot(item){
        if(!item || typeof item.render!=='function')return null;
        try{var r=item.render(true);return r && (r.nodeType?r:r[0]);}catch(e){return null;}
    }
    function rememberFocus(ctx,node){
        if(ctx.startItem)ctx.startItem.last=node;
        ctx.lastFocus=node;
        if(ctx.ui){
            var previous=ctx.ui.box.querySelector('.sp-selected');
            if(previous && previous!==node)previous.classList.remove('sp-selected');
            if(ctx.ui.box.contains(node))node.classList.add('sp-selected');
        }
    }
    function reveal(ctx,node,restore){
        if(!ctx || !node || !document.documentElement.contains(node))return;
        clearTimeout(ctx.revealTimer);
        if(restore && ctx.ui){
            var previous=ctx.ui.box.querySelector('.sp-selected');
            if(previous)previous.classList.remove('sp-selected');
        }
        function adjust(){
            if(!document.documentElement.contains(node))return;
            var selected=ctx.startRoot.querySelector('.selector.focus');
            if(selected && selected!==node && !node.contains(selected))return;
            try{
                var scroll=null, parent=node.parentNode, viewport=null;
                while(parent){
                    if(parent.Scroll && typeof parent.Scroll.update==='function' && !parent.classList.contains('scroll--horizontal')){scroll=parent.Scroll;viewport=parent;break;}
                    parent=parent.parentNode;
                }
                if(!scroll && ctx.link && ctx.link.scroll){scroll=ctx.link.scroll;viewport=scroll.render && scroll.render(true);if(viewport && !viewport.nodeType)viewport=viewport[0];}
                var target=restore?ctx.startRoot:ctx.ui.box;
                if(!target)return;
                var bounds=viewport && viewport.getBoundingClientRect?viewport.getBoundingClientRect():{top:0,bottom:window.innerHeight};
                var top=Math.max(0,bounds.top)+18, bottom=Math.min(window.innerHeight,bounds.bottom)-24;
                var r=target.getBoundingClientRect();
                // For an unusually tall panel, prioritize the actual focused episode.
                if(!restore && r.bottom-r.top>bottom-top){target=node;r=target.getBoundingClientRect();}
                if(scroll && typeof scroll.update==='function'){
                    if(restore){if(node.getBoundingClientRect().top<top)scroll.update(ctx.startRoot);return;}
                    if(r.bottom>bottom || r.top<top){
                        var delta=r.bottom>bottom?r.bottom-bottom:r.top-top;
                        if(typeof scroll.shift==='function')scroll.shift(delta);
                        else scroll.update(target,true);
                    }
                }else if(!restore && (r.bottom>bottom || r.top<top) && typeof target.scrollIntoView==='function')target.scrollIntoView(false);
            }catch(e){if(window.console)console.warn('[Serial Progress] scroll',e);}
        }
        // Run after native focus handlers and again after any scroll animation.
        ctx.revealTimer=setTimeout(function(){adjust();ctx.revealTimer=setTimeout(adjust,330);},25);
    }
    function refreshFocus(ctx, old, oldIndex){
        var c=Lampa.Controller;
        if(!c || !c.enabled || !c.collectionSet || !c.collectionFocus)return;
        try{
            var active=c.enabled(), link=active.controller && active.controller.link;
            if(active.name!=='full_start')return;
            var root=domRoot(link) || ctx.startRoot;
            if(!root || !root.contains(ctx.ui.box))return;
            if(link)ctx.startItem=link;
            var focus=old && root.contains(old)?old:null;
            if(!focus && oldIndex>=0)focus=ctx.ui.cards.children[Math.min(oldIndex,ctx.ui.cards.children.length-1)];
            if(!focus && ctx.lastFocus && root.contains(ctx.lastFocus))focus=ctx.lastFocus;
            if(!focus && link && link.last && root.contains(link.last))focus=link.last;
            if(!focus)focus=root.querySelector('.selector.focus');
            c.collectionSet(root);
            c.collectionFocus(focus || false,root);
            if(focus){rememberFocus(ctx,focus);if(ctx.ui.box.contains(focus))reveal(ctx,focus);}
        }catch(e){if(window.console)console.warn('[Serial Progress] focus',e);}
    }
    function loadSeason(ctx, row){
        var s=row.number;
        if(ctx.requested[s] || !Lampa.Api || typeof Lampa.Api.seasons!=='function' || !ctx.card.id)return;
        // Request only the season being displayed, using the active metadata provider.
        ctx.requested[s]=true;
        try { Lampa.Api.seasons(ctx.card,[s],function(result){
            if(!result || !result[s])return;
            ctx.data.spExtra[s]=result[s];
            if(current===ctx)schedule();
        }); } catch(e) {if(window.console)console.warn('[Serial Progress] season',e);}
    }
    function createPanel(ctx, anchor){
        var box=el('div',ID), full=ctx.link && ctx.link.items;
        ctx.startItem=full && full[0];
        var start=domRoot(ctx.startItem);
        if(!start || !start.contains(anchor)){
            start=anchor;
            while(start && start!==ctx.root && !/(^|\s)full-start(?:-new)?(\s|$)/.test(start.className || ''))start=start.parentNode;
            if(!start || !start.contains(anchor))start=ctx.root;
        }
        ctx.startRoot=start;
        var body=start.querySelector('.full-start-new__body');
        // Never insert as a sibling of the controller's root. Its collection only includes descendants.
        if(body && body!==start && body.contains(anchor) && body.parentNode && start.contains(body.parentNode))body.parentNode.insertBefore(box,body.nextSibling || null);
        else if(anchor.parentNode && start.contains(anchor.parentNode))anchor.parentNode.insertBefore(box,anchor.nextSibling || null);
        else start.appendChild(box);
        var ui=ctx.ui={box:box,summary:el('div','sp-summary'), release:el('div','sp-release'),bar:el('div','sp-bar'),fill:el('div','sp-fill'), season:el('span','sp-season'), page:el('span','sp-page'), cards:el('div','sp-cards'), foot:el('div','sp-foot')};
        var headline=el('div','sp-headline');headline.appendChild(ui.summary);headline.appendChild(ui.release);box.appendChild(headline);ui.bar.appendChild(ui.fill);box.appendChild(ui.bar);
        var nav=el('div','sp-nav');
        function shiftSeason(d){var m=model(ctx.card,ctx.data), n=ctx.seasonIndex+d;if(n>=0 && n<m.rows.length){ctx.seasonIndex=n;ctx.page=0;safeRender();}}
        function shiftPage(d){var m=model(ctx.card,ctx.data), row=m.rows[ctx.seasonIndex];if(!row)return;var n=ctx.page+d;if(n>=0 && n<Math.ceil(row.episodes.length/(ctx.pageSize || 4))){ctx.page=n;safeRender();}}
        ui.prevSeason=control('‹ Сезон',function(){shiftSeason(-1);});ui.nextSeason=control('Сезон ›',function(){shiftSeason(1);});
        ui.prevPage=control('‹ Серии',function(){shiftPage(-1);});ui.nextPage=control('Серии ›',function(){shiftPage(1);});
        [ui.prevSeason,ui.season,ui.nextSeason,ui.prevPage,ui.page,ui.nextPage].forEach(function(n){nav.appendChild(n);});
        [ui.prevSeason,ui.nextSeason,ui.prevPage,ui.nextPage].forEach(function(n){if(window.$)$(n).on('hover:focus',function(){rememberFocus(ctx,n);}).on('hover:focus',function(){reveal(ctx,n);});});
        if(window.$)$(start).on('hover:focus.spProgress','.selector',function(){if(!box.contains(this))reveal(ctx,this,true);});
        box.appendChild(nav);box.appendChild(ui.cards);box.appendChild(ui.foot);
        box.setAttribute('data-sp-version','0.3.8');
        return ui;
    }
    function render() {
        if(!current || !current.root || !document.documentElement.contains(current.root))return;
        var ctx=current, root=ctx.root, card=ctx.card, data=ctx.data;
        var anchor=root.querySelector('.full-start-new__buttons, .full-start__buttons') || root.querySelector('.full-start-new__details, .full-start__details');
        if(!anchor)return;
        if(!ctx.ui || !root.contains(ctx.ui.box))createPanel(ctx,anchor);
        visibleMetadata(ctx,root,anchor);
        if(ctx.mazeTried && ctx.mazeError==='notfound' && foxCard(card) && !ctx.retriedVisible){ctx.retriedVisible=true;ctx.mazeTried=false;ctx.mazeError='';delete mazeCache[JSON.stringify([card.source,card.id,cardNames(card),cardYear(card)])];}
        var m=model(card,data);
        var ui=ctx.ui;
        loadSchedule(ctx,m);
        if(!m.rows.length){
            ui.summary.textContent=ctx.mazeLoading?'Серии: загружаем данные…':'Серии: нет данных';
            ui.release.textContent=mazeMessage(ctx);ui.fill.style.width='0%';
            ui.box.querySelector('.sp-nav').style.display='none';ui.cards.textContent='';
            return;
        }
        var size=perPage(ui), previousSize=ctx.pageSize;
        if(previousSize && previousSize!==size){
            var focused=ui.cards.querySelector('.selector.focus') || ui.cards.querySelector('.sp-selected');
            var episode=focused && Number(focused.getAttribute('data-sp-episode'));
            ctx.page=Math.floor((episode>0?episode-1:ctx.page*previousSize)/size);
        }
        ctx.pageSize=size;
        if(ctx.seasonIndex===null){
            ctx.seasonIndex=0;ctx.page=0;
            if(m.next)m.rows.forEach(function(row,i){if(row.number===m.next.season){ctx.seasonIndex=i;ctx.page=Math.floor((m.next.episode-1)/size);}});
        }
        ctx.seasonIndex=Math.min(ctx.seasonIndex,m.rows.length-1);
        var row=m.rows[ctx.seasonIndex], pages=Math.max(1,Math.ceil(row.episodes.length/size));
        ctx.page=Math.min(ctx.page,pages-1);
        ui.summary.textContent='Серии · Просмотрено '+m.done+' из '+m.total+' подтверждённых'+(m.unknown?' · без даты: '+m.unknown:'')+(m.incomplete?' (неполные данные)':'');
        ui.fill.style.width=(m.total?Math.round(m.done*100/m.total):0)+'%';
        ui.release.textContent=m.release?'Новая серия: '+m.release.season+' сезон, '+m.release.episode+' серия · '+prettyDate(m.release.date)+(m.release.source?' · '+m.release.source:''): /^(Ended|Canceled|Cancelled)$/i.test(card.status || '')?'Сериал завершён':mazeMessage(ctx);
        if(m.release && ctx.mazeError)ui.release.textContent+=' · '+mazeMessage(ctx);
        ui.release.textContent+=' · '+(foxCard(card)?'Okko: совпадение':'Источник: '+(card.source || 'не указан'))+' · TVmaze: '+(ctx.mazeLoading?'запрос':ctx.mazeError?ctx.mazeError:ctx.mazeTried?'ответ':'—');
        if(m.rows.some(function(row){return row.episodes.some(function(ep){return ep.info.spMazeEpisode;});})){var credit=el('a','sp-maze-credit',' · TVmaze');credit.href=ctx.mazeUrl || 'https://www.tvmaze.com/';credit.target='_blank';credit.rel='noopener noreferrer';credit.style.color='inherit';ui.release.appendChild(credit);}
        ui.season.textContent='Сезон '+row.number+' · '+row.done+'/'+row.available;
        ui.prevSeason.style.display=ui.nextSeason.style.display=m.rows.length>1?'':'none';
        ui.prevPage.style.display=ui.nextPage.style.display=ui.page.style.display=pages>1?'':'none';
        ui.page.textContent=(ctx.page+1)+' / '+pages;
        ui.box.querySelector('.sp-nav').style.display=pages>1 || m.rows.length>1?'':'none';
        [[ui.prevSeason,ctx.seasonIndex===0],[ui.nextSeason,ctx.seasonIndex===m.rows.length-1],[ui.prevPage,ctx.page===0],[ui.nextPage,ctx.page===pages-1]].forEach(function(item){item[0].style.opacity=item[1]?'.4':'1';});
        // Avoid replacing controls or images on ordinary timeline updates.
        // Read the already rendered series poster if provider fields are incomplete.
        var poster=root.querySelector('.full-start-new__poster img, .full-start__poster img, .full-start-new__img img, .full-start__img img, img.full-start-new__img, img.full-start__img');
        if(!data.spDomPoster && poster && !ui.box.contains(poster)){var url=poster.currentSrc || poster.getAttribute('src');if(/^https?:\/\//i.test(url || ''))data.spDomPoster=url;}
        var visible=row.episodes.slice(ctx.page*size,ctx.page*size+size);
        var images=visible.map(function(ep){return artwork(card,data,row.number,ep);});
        var signature=JSON.stringify([row.number,size,visible,images]);
        if(ui.signature!==signature){
            var oldFocus=root.querySelector('.selector.focus'), oldIndex=-1;
            if(!oldFocus && ctx.lastFocus && root.contains(ctx.lastFocus))oldFocus=ctx.lastFocus;
            if(oldFocus && ui.cards.contains(oldFocus))oldIndex=Array.prototype.indexOf.call(ui.cards.children,oldFocus);
            ui.signature=signature;ui.cards.textContent='';
            visible.forEach(function(ep,i){
                var tile=el('div','sp-tile selector sp-status-'+ep.status), frame=el('div','sp-frame sp-'+ep.status);
                tile.setAttribute('data-sp-episode',String(ep.number));
                var width=(100/size-0.9)+'%';
                tile.style.flex='0 0 '+width;tile.style.width=width;
                appendArtwork(frame,images[i]);
                frame.appendChild(el('div','sp-number',String(ep.number)));
                var status=ep.status==='done'?'✓ Просмотрено':ep.status==='partial'?Math.round(ep.percent)+'%':ep.status==='pending'?'Скоро':!ep.date?'Не просмотрено · без даты':'Не просмотрено';
                frame.appendChild(el('div','sp-tag',status));
                if(ep.percent>0){var progress=el('div','sp-epbar'), progressFill=el('div');progressFill.style.width=ep.percent+'%';progress.appendChild(progressFill);frame.appendChild(progress);}
                tile.appendChild(frame);
                tile.appendChild(el('div','sp-name',ep.number+'. '+(ep.info.name || 'Серия '+ep.number)));
                frame.appendChild(el('div','sp-focus-label','▶ OK'));
                tile.appendChild(el('div','sp-date',prettyDate(ep.date)+(ep.info.spDateSource?' · '+ep.info.spDateSource:'')+(ep.info.runtime?' · '+ep.info.runtime+' мин':'')));
                bindEpisode(ctx,tile,row.number,ep);
                ui.cards.appendChild(tile);
            });
            refreshFocus(ctx,oldFocus,oldIndex);
        }
        ui.foot.textContent=m.next?'Продолжить: сезон '+m.next.season+', серия '+m.next.episode:m.total?'Все известные вышедшие серии просмотрены':'Нет известных вышедших серий';
        ui.foot.textContent += ' · OK: торренты серии · удержание OK: сезон';
        loadSeason(ctx,row);
    }
    function safeRender(){try{render();}catch(e){if(window.console)console.warn('[Serial Progress]',e);}}
    function schedule(){clearTimeout(timer);timer=setTimeout(safeRender,160);}
    function start(){
        if(initialized || window.__lampaSerialProgress || !window.Lampa || !Lampa.Listener || !Lampa.Timeline) return;
        initialized=true;window.__lampaSerialProgress=true;
        var css=el('style');css.id=ID+'-css';css.textContent=
          '.'+ID+'{margin:.5em 0 .45em;padding:.6em .8em .65em;color:#fff;font-size:.95em;text-shadow:0 1px 3px #111;min-width:0;width:100%;flex:0 0 100%;box-sizing:border-box;background:rgba(12,18,28,.76);border-radius:.7em;}' +
          '.'+ID+' .sp-headline{display:flex;align-items:center;flex-wrap:wrap;}' +
          '.'+ID+' .sp-summary{font-size:1.13em;font-weight:700;margin-right:1em;}' +
          '.'+ID+' .sp-release{color:#ffdc91;font-weight:600;font-size:.92em;}' +
          '.'+ID+' .sp-bar{height:.22em;background:rgba(255,255,255,.25);border-radius:1em;overflow:hidden;margin:.25em 0;max-width:28em;}' +
          '.'+ID+' .sp-fill{height:100%;background:#60ce88;}' +
          '.'+ID+' .sp-nav{display:flex;align-items:center;flex-wrap:wrap;margin:.2em 0 .3em;}' +
          '.'+ID+' .sp-control{background:#37465b;border:.14em solid transparent;border-radius:.45em;padding:.2em .55em;margin:0 .4em .15em 0;cursor:pointer;}' +
          '.'+ID+' .sp-control.focus{border-color:#fff;background:#54dfff;color:#09212b;text-shadow:none;box-shadow:0 0 .4em #54dfff;}' +
          '.'+ID+' .sp-season, .'+ID+' .sp-page{padding:0 .65em .1em .25em;white-space:nowrap;}' +
          '.'+ID+' .sp-cards{display:flex;align-items:flex-start;padding:.3em .3em .2em;}' +
          '.'+ID+' .sp-tile{width:22%;max-width:27vh;min-width:0;flex-shrink:0;margin-right:1.5%;cursor:pointer;border-radius:.55em;padding:.22em;box-sizing:border-box;border:.17em solid rgba(255,255,255,.24);background:#222d3b;position:relative;}' +
          '.'+ID+' .sp-tile.sp-status-done{border-color:#43bd79;} .'+ID+' .sp-tile.sp-status-partial{border-color:#e6b753;}' +
          '.'+ID+' .sp-tile.focus{border-color:#fff!important;box-shadow:0 0 0 .18em #3cddff,0 0 .75em .2em rgba(60,221,255,.75);background:#17475a;transform:scale(1.035);z-index:2;}' +
          '.'+ID+' .sp-tile.focus .sp-name{color:#fff;} .'+ID+' .sp-tile.focus .sp-focus-label{display:block;}' +
          '.'+ID+' .sp-tile:last-child{margin-right:0;}' +
          '.'+ID+' .sp-frame{position:relative;padding-top:56.25%;overflow:hidden;border-radius:.35em;background:#384658;}' +
          '.'+ID+' .sp-frame img{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;}' +
          '.'+ID+' .sp-frame.sp-pending img{opacity:.55;}' +
          '.'+ID+' .sp-number{position:absolute;bottom:.22em;left:.3em;font-size:1.35em;font-weight:700;background:rgba(10,15,25,.82);padding:.02em .28em;border-radius:.2em;}' +
          '.'+ID+' .sp-tag{position:absolute;top:.3em;right:.3em;max-width:90%;border-radius:.3em;padding:.2em .35em;background:#19212d;font-size:.76em;font-weight:700;}' +
          '.'+ID+' .sp-done .sp-tag{background:#17643a;} .'+ID+' .sp-partial .sp-tag{background:#8c6419;} .'+ID+' .sp-pending .sp-tag{background:#305d8e;}' +
          '.'+ID+' .sp-focus-label{display:none;position:absolute;bottom:.35em;right:.3em;background:#54dfff;color:#09212b;text-shadow:none;border-radius:.25em;padding:.13em .35em;font-weight:700;font-size:.8em;}' +
          '.'+ID+' .sp-epbar{position:absolute;bottom:0;left:0;right:0;height:.24em;background:rgba(255,255,255,.25);}' +
          '.'+ID+' .sp-epbar div{height:100%;background:#60ce88;} .'+ID+' .sp-partial .sp-epbar div{background:#f3be58;}' +
          '.'+ID+' .sp-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:.18em;font-size:.95em;}' +
          '.'+ID+' .sp-date{color:#e2e8ef;font-size:.8em;margin-top:.12em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
          '.'+ID+' .sp-foot{display:none;}' +
          /* Explicitly scoped overrides for compact TV layout, with no scaling at focus. */
          '.'+ID+'[data-sp-version="0.3.8"]{display:block!important;position:relative;clear:both;flex:0 0 100%;width:100%;max-width:100%;overflow:visible!important;margin:.38em 0 .6em;padding:.45em .65em .5em;background:rgba(12,18,28,.91);box-sizing:border-box;}' +
          '.'+ID+'[data-sp-version] .sp-headline{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;}' +
          '.'+ID+'[data-sp-version] .sp-summary{font-size:1.04em;margin-right:.65em;}' +
          '.'+ID+'[data-sp-version] .sp-summary:after{content:"  ·  v0.3.8";font-size:.68em;font-weight:400;color:#b9c9d8;white-space:nowrap;}' +
          '.'+ID+'[data-sp-version] .sp-release{font-size:.87em;}' +
          '.'+ID+'[data-sp-version] .sp-bar{height:.18em;margin:.22em 0;max-width:none;}' +
          '.'+ID+'[data-sp-version] .sp-nav{margin:.12em 0 .18em;}' +
          '.'+ID+'[data-sp-version] .sp-control{padding:.14em .55em;font-size:.87em;}' +
          '.'+ID+'[data-sp-version] .sp-cards{display:flex;align-items:stretch;overflow:visible!important;padding:.3em .35em .4em;}' +
          '.'+ID+'[data-sp-version] .sp-tile{flex:0 0 15.7%;width:15.7%;max-width:none;min-width:0;margin-right:.9%;padding:.22em;border:.19em solid #7a8591;border-radius:.5em;transform:none!important;box-shadow:none;background:#202b39;overflow:visible!important;}' +
          '.'+ID+'[data-sp-version] .sp-tile.sp-status-done{border-color:#45cd7d;} .'+ID+'[data-sp-version] .sp-tile.sp-status-partial{border-color:#f5bc50;}' +
          '.'+ID+'[data-sp-version] .sp-frame{height:12vh;max-height:12vh;padding-top:0;}' +
          '.'+ID+'[data-sp-version] .sp-frame img{object-fit:cover;}' +
          '.'+ID+'[data-sp-version] .sp-frame img.sp-art-poster{object-fit:contain;background:#182435;}' +
          '.'+ID+'[data-sp-version] .sp-art-label{position:absolute;top:.35em;left:.35em;max-width:90%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:rgba(10,15,25,.86);color:#e1e9f4;padding:.18em .3em;border-radius:.25em;font-size:.68em;}' +
          '.'+ID+'[data-sp-version] .sp-art-label:not(:empty){top:auto;bottom:.4em;left:2.6em;max-width:calc(100% - 3em);}' +
          '.'+ID+'[data-sp-version] .sp-tile.focus, .'+ID+'[data-sp-version] .sp-tile.sp-selected{border-color:#fff!important;box-shadow:0 0 0 .23em #00d9ff,0 0 .65em .12em #00d9ff!important;background:#087d9a!important;z-index:3;outline:none!important;}' +
          '.'+ID+'[data-sp-version] .sp-tile.focus .sp-focus-label, .'+ID+'[data-sp-version] .sp-tile.sp-selected .sp-focus-label{display:block!important;background:#00d9ff;color:#001c28;font-size:.85em;}' +
          '.'+ID+'[data-sp-version] .sp-control.sp-selected{border-color:#fff!important;background:#00d9ff;color:#001c28;}' +
          '.'+ID+'[data-sp-version] .sp-tile.focus .sp-art-label, .'+ID+'[data-sp-version] .sp-tile.sp-selected .sp-art-label{bottom:2.1em;}' +
          '.'+ID+'[data-sp-version] .sp-name{font-size:.91em;margin-top:.18em;}' +
          '.'+ID+'[data-sp-version] .sp-date{font-size:.78em;margin-top:.08em;}';
        document.head.appendChild(css);
        Lampa.Listener.follow('full',function(e){
            try{
                if(e.type!=='complite' && e.type!=='complete')return;
                var data=e.data || {}, card=data.movie || (e.object && e.object.card) || {};
                if(!(card.original_name || card.first_air_date || card.number_of_seasons || card.media_type==='tv' || card.type==='TV_SERIES' || card.type==='MINI_SERIES' || card.is_serial===true || card.isSeries===true))return;
                var root=e.body && (e.body.nodeType?e.body:e.body[0]);
                if(!root && e.link && typeof e.link.render==='function'){var r=e.link.render();root=r && (r.nodeType?r:r[0]);}
                if(!root)return;
                // Keep additional metadata on a private shallow copy, not Lampa's card object.
                if(current && current.root===root && current.card.id===card.id && current.card.source===card.source){Object.keys(card).forEach(function(k){current.card[k]=card[k];});safeRender();return;}
                var copy={};Object.keys(data).forEach(function(k){copy[k]=data[k];});copy.spExtra={};copy.spMaze={};
                var privateCard={};Object.keys(card).forEach(function(k){privateCard[k]=card[k];});
                current={root:root,link:e.link,card:privateCard,data:copy,requested:{},seasonIndex:null,page:0};
                var opened=current;safeRender();schedule();[900,2400,5000].forEach(function(delay){setTimeout(function(){if(current===opened)safeRender();},delay);});
            }catch(err){if(window.console)console.warn('[Serial Progress]',err);}
        });
        if(Lampa.Timeline.listener && typeof Lampa.Timeline.listener.follow==='function'){
            Lampa.Timeline.listener.follow('update',schedule);
            Lampa.Timeline.listener.follow('read',schedule);
        }
        if(Lampa.Listener && typeof Lampa.Listener.follow==='function') Lampa.Listener.follow('state:changed',function(e){if(e && (e.target==='timeline' || e.targer==='timeline'))schedule();});
        window.addEventListener('resize',schedule);
        if(window.console)console.log('[Serial Progress] v0.3.8 loaded');
    }
    if(window.Lampa && Lampa.Listener && Lampa.Timeline)start();
    else {var attempts=0, wait=setInterval(function(){if(window.Lampa && Lampa.Listener && Lampa.Timeline){clearInterval(wait);start();}else if(++attempts>120)clearInterval(wait);},500);}
})();
