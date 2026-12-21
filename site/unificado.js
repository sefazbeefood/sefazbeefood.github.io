// Monitor SEFAZ — BeeFood · visão UNIFICADA (fontes oficiais + Tecnospeed lado a lado)
(function () {
  'use strict';
  var NOME = { online: 'Funcionando', instavel: 'Instável', fora: 'Fora do ar', desconhecido: 'Sem leitura' };
  var PESO = { fora: 3, instavel: 2, online: 1, desconhecido: 0 };
  var MAPA = {
    RR: [0, 1], AP: [0, 3], AM: [1, 1], PA: [1, 2], MA: [1, 3], CE: [1, 4], RN: [1, 5],
    AC: [2, 0], RO: [2, 1], MT: [2, 2], TO: [2, 3], PI: [2, 4], PB: [2, 5],
    MS: [3, 2], GO: [3, 3], BA: [3, 4], PE: [3, 5], SP: [4, 2], DF: [4, 3], MG: [4, 4], AL: [4, 5],
    PR: [5, 2], RJ: [5, 3], ES: [5, 4], SE: [5, 5], SC: [6, 2], RS: [7, 2]
  };
  var REGIOES = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'];
  var $ = function (id) { return document.getElementById(id); };
  var dados = null, historico = [], linhas = [], somLigado = localStorage.getItem('somSefaz') !== '0', primeira = true;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function selo(st, txt) { return '<span class="selo ' + st + '">' + (txt || NOME[st]) + '</span>'; }
  function hora(iso) { return iso ? new Date(iso).toLocaleTimeString('pt-BR') : '—'; }
  function dataHora(iso) { var d = new Date(iso); return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR'); }
  function ruim(st) { return st === 'fora' || st === 'instavel'; }
  function pior(a, b) {
    if (a === 'desconhecido') return b;
    if (b === 'desconhecido') return a;
    return PESO[a] >= PESO[b] ? a : b;
  }

  // junta as duas fontes por estado
  function montar() {
    var ts = {};
    dados.tecnospeed.ufs.forEach(function (u) { ts[u.uf] = u; });
    linhas = dados.oficial.ufs.map(function (o) {
      var t = ts[o.uf] || { nfe: { status: 'desconhecido' }, nfce: { status: 'desconhecido' } };
      return {
        uf: o.uf, nome: o.nome, regiao: o.regiao,
        nfe: { st: pior(o.nfe.status, t.nfe.status), of: o.nfe, ts: t.nfe },
        nfce: { st: pior(o.nfce.status, t.nfce.status), of: o.nfce, ts: t.nfce }
      };
    });
  }

  function detOf(d, doc) {
    if (doc === 'nfe') return 'Oficial (' + d.autorizador + ')' + (d.problemas && d.problemas.length ? ': ' + d.problemas.join(', ') : '');
    return 'Oficial (' + d.autorizador + ')' + (ruim(d.status) && d.detalhe ? ': ' + d.detalhe : (d.ms != null ? ' · ' + (d.ms / 1000).toFixed(1) + ' s' : ''));
  }
  function detTs(d) { return 'Tecnospeed: ' + (d.texto || 'sem leitura') + (d.extras && d.extras.length ? ' · ' + d.extras.join(' · ') : ''); }

  function desenhar() {
    if (!dados) return;
    montar();
    var nfeFora = linhas.filter(function (u) { return u.nfe.st === 'fora'; }).length;
    var nfceFora = linhas.filter(function (u) { return u.nfce.st === 'fora'; }).length;
    var inst = linhas.filter(function (u) { return u.nfe.st === 'instavel' || u.nfce.st === 'instavel'; }).length;
    var ok = linhas.filter(function (u) { return u.nfe.st === 'online' && u.nfce.st === 'online'; }).length;
    $('cNfeFora').textContent = nfeFora; $('cNfceFora').textContent = nfceFora; $('cInst').textContent = inst; $('cOk').textContent = ok + '/27';
    $('cNfeFora').parentNode.classList.toggle('alerta', nfeFora > 0);
    $('cNfceFora').parentNode.classList.toggle('alerta', nfceFora > 0);
    document.title = (nfeFora + nfceFora ? '(' + (nfeFora + nfceFora) + ') ⚠ ' : '') + 'Monitor SEFAZ Unificado — BeeFood';

    var fo = dados.oficial.fontes, ft = dados.tecnospeed.fontes;
    $('infoFontes').innerHTML = 'Oficial: Portal Nacional + servidores NFC-e, coletado às <b>' + hora(fo.nfe.consultadoEm) + '</b>' +
      (fo.nfe.ultimaVerificacaoPortal ? ' (portal: ' + esc(fo.nfe.ultimaVerificacaoPortal) + ')' : '') +
      '<br>Tecnospeed: coletado às <b>' + hora(ft.nfe.consultadoEm) + '</b> · coleta automática a cada ~15 min';
    var avisos = [dados.fontes.nfe.erro, fo.nfe.erro, ft.nfe.erro, ft.nfce.erro].filter(Boolean);
    $('aviso').hidden = !avisos.length;
    $('aviso').textContent = avisos.join(' · ');

    // estados com problema
    var probl = linhas.filter(function (u) { return ruim(u.nfe.st) || ruim(u.nfce.st); });
    probl.sort(function (a, b) { return (PESO[b.nfe.st] + PESO[b.nfce.st]) - (PESO[a.nfe.st] + PESO[a.nfce.st]); });
    $('problemas').innerHTML = probl.length ? probl.map(function (u) {
      var p = (u.nfe.st === 'fora' || u.nfce.st === 'fora') ? 'fora' : 'instavel';
      return '<div class="cartao ' + p + '"><h3>' + u.uf + ' — ' + esc(u.nome) + '</h3>' +
        '<p>NF-e: ' + selo(u.nfe.st) + '</p><p class="fontes-det"><small>' + esc(detOf(u.nfe.of, 'nfe')) + ' · ' + selo(u.nfe.of.status) + '<br>' + esc(detTs(u.nfe.ts)) + ' · ' + selo(u.nfe.ts.status) + '</small></p>' +
        '<p>NFC-e: ' + selo(u.nfce.st) + '</p><p class="fontes-det"><small>' + esc(detOf(u.nfce.of, 'nfce')) + ' · ' + selo(u.nfce.of.status) + '<br>' + esc(detTs(u.nfce.ts)) + ' · ' + selo(u.nfce.ts.status) + '</small></p></div>';
    }).join('') : '<p class="tudo-ok">🐝 Todos os 27 estados estão com NF-e e NFC-e funcionando nas duas fontes.</p>';

    // mapa (cada faixa = pior das duas fontes)
    $('mapa').innerHTML = linhas.map(function (u) {
      var p = MAPA[u.uf];
      return '<div class="tile' + (u.nfe.st === 'fora' || u.nfce.st === 'fora' ? ' alerta' : '') + '" style="grid-row:' + (p[0] + 1) + ';grid-column:' + (p[1] + 1) + '" title="' +
        esc(u.nome) + '\nNF-e: oficial ' + NOME[u.nfe.of.status] + ' · Tecnospeed ' + NOME[u.nfe.ts.status] +
        '\nNFC-e: oficial ' + NOME[u.nfce.of.status] + ' · Tecnospeed ' + NOME[u.nfce.ts.status] + '">' +
        '<span class="' + u.nfe.st + '"></span><span class="' + u.nfce.st + '"></span><b>' + u.uf + '</b></div>';
    }).join('');

    desenharTabela();
  }

  function desenharTabela() {
    if (!linhas.length) return;
    var termo = $('busca').value.trim().toLowerCase(), so = $('soProblema').checked, html = '';
    REGIOES.forEach(function (r) {
      var lista = linhas.filter(function (u) {
        if (u.regiao !== r) return false;
        if (so && !(ruim(u.nfe.st) || ruim(u.nfce.st))) return false;
        return !termo || u.uf.toLowerCase() === termo || u.nome.toLowerCase().indexOf(termo) >= 0;
      });
      if (!lista.length) return;
      html += '<tr class="regiao"><td colspan="6">' + r + '</td></tr>';
      lista.forEach(function (u) {
        html += '<tr><td><b>' + u.uf + '</b></td><td>' + esc(u.nome) + '</td>' +
          '<td>' + selo(u.nfe.of.status) + '<small>' + esc(u.nfe.of.autorizador) + '</small></td>' +
          '<td>' + selo(u.nfe.ts.status) + '<small>' + esc(u.nfe.ts.texto || '') + '</small></td>' +
          '<td>' + selo(u.nfce.of.status) + '<small>' + esc(u.nfce.of.autorizador) + (u.nfce.of.ms != null ? ' · ' + (u.nfce.of.ms / 1000).toFixed(1) + ' s' : '') + '</small></td>' +
          '<td>' + selo(u.nfce.ts.status) + '<small>' + esc(u.nfce.ts.texto || '') + '</small></td></tr>';
      });
    });
    $('linhas').innerHTML = html || '<tr><td colspan="6">Nenhum estado encontrado.</td></tr>';
  }

  function desenharHistorico() {
    $('historico').innerHTML = historico.length ? historico.slice(0, 200).map(function (h) {
      return '<li><time>' + dataHora(h.em) + '</time><span class="tag-fonte">' + esc(h.fonte || '') + '</span><b>' + h.uf + ' · ' + h.doc + '</b> ' +
        selo(h.de) + ' → ' + selo(h.para) + ' <small>' + esc(h.detalhe || '') + '</small></li>';
    }).join('') : '<li class="vazio-h">Nenhuma mudança registrada ainda.</li>';
  }

  // ---------- alertas ----------
  function bipe(caiu) {
    if (!somLigado) return;
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      (caiu ? [880, 660, 880, 660] : [660, 990]).forEach(function (f, i) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f; o.type = 'square'; g.gain.value = 0.06; o.connect(g); g.connect(ctx.destination);
        o.start(ctx.currentTime + i * 0.18); o.stop(ctx.currentTime + i * 0.18 + 0.14);
      });
    } catch (e) {}
  }
  function notificar(eventos) {
    var caidas = eventos.filter(function (e) { return e.para === 'fora'; });
    if (caidas.length) bipe(true); else if (eventos.some(function (e) { return e.para === 'online'; })) bipe(false);
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    eventos.forEach(function (e) {
      if (e.para === 'instavel' && e.de === 'online') return;
      var t = e.para === 'fora' ? '⚠ ' + e.doc + ' fora do ar em ' + e.uf : e.para === 'online' ? '✅ ' + e.doc + ' voltou em ' + e.uf : e.doc + ' instável em ' + e.uf;
      try { new Notification(t, { body: e.nome + ' · fonte: ' + (e.fonte || '') + (e.detalhe ? '\n' + e.detalhe : ''), tag: e.uf + e.doc + e.fonte }); } catch (x) {}
    });
  }
  function botaoAlertas() {
    var b = $('btnAlertas');
    if (!('Notification' in window)) { b.disabled = true; b.textContent = 'Alertas indisponíveis'; return; }
    if (Notification.permission === 'granted') { b.disabled = true; b.textContent = 'Alertas ativos ✓'; }
    else if (Notification.permission === 'denied') { b.disabled = true; b.textContent = 'Alertas bloqueados'; }
  }
  $('btnAlertas').onclick = function () { Notification.requestPermission().then(botaoAlertas); };
  function botaoSom() { $('btnSom').textContent = 'Som: ' + (somLigado ? 'ligado' : 'desligado'); }
  $('btnSom').onclick = function () { somLigado = !somLigado; localStorage.setItem('somSefaz', somLigado ? '1' : '0'); botaoSom(); if (somLigado) bipe(false); };
  $('btnAtualizar').onclick = function () {
    var b = this; b.disabled = true; b.textContent = 'Atualizando…';
    fetch('/api/atualizar', { method: 'POST' }).then(function () { b.textContent = 'Pedido enviado ✓'; })
      .then(function () { setTimeout(function () { b.disabled = false; b.textContent = 'Atualizar agora'; }, 3000); });
  };
  $('busca').oninput = desenharTabela;
  $('soProblema').onchange = desenharTabela;
  botaoAlertas(); botaoSom();

  // ---------- contador (10 s) ----------
  var proxima = null, total = 10, atualizando = false;
  setInterval(function () {
    var rel = document.querySelector('.relogio');
    if (atualizando || !proxima) { rel.classList.add('atualizando'); $('relogioTxt').innerHTML = 'Atualizando agora…'; return; }
    var falta = Math.max(0, (proxima - Date.now()) / 1000);
    rel.classList.toggle('atualizando', falta <= 0);
    $('relogioTxt').innerHTML = falta > 0 ? 'Próxima atualização em <b>' + Math.ceil(falta) + '</b> s' : 'Atualizando agora…';
    $('relogioBarra').style.width = (falta / total * 100) + '%';
  }, 250);

  // ---------- subtela Tecnospeed ----------
  var docT = 'nfe';
  function urlT() { return 'https://monitor.tecnospeed.com.br/?filter-doc=' + docT; }
  $('btnTecno').onclick = function () { $('tecnoFrame').src = urlT(); $('tecnoNovaAba').href = urlT(); $('subtela').showModal(); };
  $('fecharSubtela').onclick = function () { $('subtela').close(); };
  $('subtela').addEventListener('close', function () { $('tecnoFrame').src = 'about:blank'; });
  $('subtela').addEventListener('click', function (e) { if (e.target === this) this.close(); });
  Array.prototype.forEach.call(document.querySelectorAll('.aba'), function (b) {
    b.onclick = function () {
      Array.prototype.forEach.call(document.querySelectorAll('.aba'), function (x) { x.classList.toggle('ativa', x === b); });
      docT = b.getAttribute('data-doc'); $('tecnoFrame').src = urlT(); $('tecnoNovaAba').href = urlT();
    };
  });

  // ---------- dados (via nuvem.js) ----------
  function aoVivo(ok, txt) { $('aoVivo').classList.toggle('off', !ok); $('aoVivo').querySelector('b').textContent = txt; }
  var es = new EventSource('/eventos');
  es.onopen = function () { aoVivo(true, 'Ao vivo'); };
  es.addEventListener('status', function (ev) {
    dados = JSON.parse(ev.data); desenhar(); aoVivo(true, 'Ao vivo · ' + hora(dados.agora));
    atualizando = false; if (dados.proximaEm) { proxima = new Date(dados.proximaEm).getTime(); total = dados.cicloSeg || 10; }
  });
  es.addEventListener('ciclo', function () { atualizando = true; });
  es.addEventListener('historico', function (ev) { historico = JSON.parse(ev.data); desenharHistorico(); });
  es.addEventListener('eventos', function (ev) {
    var novos = JSON.parse(ev.data); historico = novos.concat(historico); desenharHistorico();
    if (!primeira) notificar(novos);
  });
  es.onerror = function () { aoVivo(false, 'Sem conexão — tentando de novo…'); };
  setTimeout(function () { primeira = false; }, 3000);
})();
