// Monitor SEFAZ — interface em tempo real (Server-Sent Events)
(function () {
  'use strict';
  var NOME = { online: 'Funcionando', instavel: 'Instável', fora: 'Fora do ar', desconhecido: 'Sem leitura' };
  // posição de cada estado no mapa [linha, coluna]
  var MAPA = {
    RR: [0, 1], AP: [0, 3],
    AM: [1, 1], PA: [1, 2], MA: [1, 3], CE: [1, 4], RN: [1, 5],
    AC: [2, 0], RO: [2, 1], MT: [2, 2], TO: [2, 3], PI: [2, 4], PB: [2, 5],
    MS: [3, 2], GO: [3, 3], BA: [3, 4], PE: [3, 5],
    SP: [4, 2], DF: [4, 3], MG: [4, 4], AL: [4, 5],
    PR: [5, 2], RJ: [5, 3], ES: [5, 4], SE: [5, 5],
    SC: [6, 2], RS: [7, 2]
  };
  var REGIOES = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'];
  var $ = function (id) { return document.getElementById(id); };
  var dados = null, historico = [], somLigado = localStorage.getItem('somSefaz') !== '0';
  var primeiraLeitura = true;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function selo(st) { return '<span class="selo ' + st + '">' + NOME[st] + '</span>'; }
  function hora(iso) { return iso ? new Date(iso).toLocaleTimeString('pt-BR') : '—'; }
  function dataHora(iso) { var d = new Date(iso); return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR'); }
  function ruim(st) { return st === 'fora' || st === 'instavel'; }

  // ---------- desenho ----------
  function desenhar() {
    if (!dados) return;
    var ufs = dados.ufs;
    var nfeFora = ufs.filter(function (u) { return u.nfe.status === 'fora'; }).length;
    var nfceFora = ufs.filter(function (u) { return u.nfce.status === 'fora'; }).length;
    var inst = ufs.filter(function (u) { return u.nfe.status === 'instavel' || u.nfce.status === 'instavel'; }).length;
    var ok = ufs.filter(function (u) { return u.nfe.status === 'online' && u.nfce.status === 'online'; }).length;
    $('cNfeFora').textContent = nfeFora; $('cNfceFora').textContent = nfceFora; $('cInst').textContent = inst; $('cOk').textContent = ok + '/27';
    $('cNfeFora').parentNode.classList.toggle('alerta', nfeFora > 0);
    $('cNfceFora').parentNode.classList.toggle('alerta', nfceFora > 0);
    var totalFora = nfeFora + nfceFora;
    document.title = (totalFora ? '(' + totalFora + ') ⚠ ' : '') + 'Monitor SEFAZ — BeeFood';

    var f = dados.fontes;
    $('infoFontes').innerHTML = 'NF-e: Portal Nacional consultado às <b>' + hora(f.nfe.consultadoEm) + '</b>' +
      (f.nfe.ultimaVerificacaoPortal ? ' (verificação do portal: ' + esc(f.nfe.ultimaVerificacaoPortal) + ')' : '') +
      ' · relido a cada ' + f.nfe.intervaloSeg + ' s<br>NFC-e: servidores testados às <b>' + hora(f.nfce.consultadoEm) + '</b> · a cada ' + f.nfce.intervaloSeg + ' s';
    $('aviso').hidden = !f.nfe.erro;
    $('aviso').textContent = f.nfe.erro || '';

    // problemas
    var probl = ufs.filter(function (u) { return ruim(u.nfe.status) || ruim(u.nfce.status); });
    probl.sort(function (a, b) { return peso(b) - peso(a); });
    $('problemas').innerHTML = probl.length ? probl.map(function (u) {
      var pior = (u.nfe.status === 'fora' || u.nfce.status === 'fora') ? 'fora' : 'instavel';
      return '<div class="cartao ' + pior + '"><h3>' + u.uf + ' — ' + esc(u.nome) + '</h3>' +
        '<p>NF-e: ' + selo(u.nfe.status) + ' <small>' + esc(u.nfe.autorizador) + (u.nfe.problemas.length ? ' · ' + esc(u.nfe.problemas.join(', ')) : '') + '</small></p>' +
        '<p>NFC-e: ' + selo(u.nfce.status) + ' <small>' + esc(u.nfce.autorizador) + (ruim(u.nfce.status) && u.nfce.detalhe ? ' · ' + esc(u.nfce.detalhe) : '') + '</small></p></div>';
    }).join('') : '<p class="tudo-ok">🐝 Todos os 27 estados estão com NF-e e NFC-e funcionando.</p>';

    // mapa
    $('mapa').innerHTML = ufs.map(function (u) {
      var p = MAPA[u.uf];
      return '<div class="tile' + (u.nfe.status === 'fora' || u.nfce.status === 'fora' ? ' alerta' : '') + '" style="grid-row:' + (p[0] + 1) + ';grid-column:' + (p[1] + 1) + '" title="' +
        esc(u.nome) + '\nNF-e: ' + NOME[u.nfe.status] + ' (' + u.nfe.autorizador + ')\nNFC-e: ' + NOME[u.nfce.status] + ' (' + u.nfce.autorizador + ')">' +
        '<span class="' + u.nfe.status + '"></span><span class="' + u.nfce.status + '"></span><b>' + u.uf + '</b></div>';
    }).join('');

    desenharTabela();

    // autorizadores NF-e
    var cols = dados.colunasNFe || [], auts = dados.autorizadoresNFe || {};
    $('tabAut').innerHTML = Object.keys(auts).length ? '<thead><tr><th>Autorizador</th>' + cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      Object.keys(auts).map(function (a) {
        return '<tr><td>' + esc(a) + '</td>' + cols.map(function (c) {
          var v = auts[a][c];
          return '<td>' + (NOME[v] ? '<i class="bola ' + v + '" title="' + NOME[v] + '"></i>' : esc(v || '-')) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody>' : '<tbody><tr><td>Aguardando leitura do Portal Nacional…</td></tr></tbody>';

    // servidores NFC-e
    var nc = dados.autorizadoresNFCe || {};
    $('tabNfce').innerHTML = '<thead><tr><th>Autorizador</th><th>Situação</th><th>Tempo</th><th>Estados atendidos</th><th>Detalhe</th></tr></thead><tbody>' +
      Object.keys(nc).sort().map(function (a) {
        var atend = ufs.filter(function (u) { return u.nfce.autorizador === a; }).map(function (u) { return u.uf; }).join(', ');
        return '<tr><td>' + esc(a) + '</td><td>' + selo(nc[a].status) + '</td><td>' + (nc[a].ms / 1000).toFixed(1) + ' s</td><td>' + atend + '</td><td>' + esc(nc[a].detalhe) + '</td></tr>';
      }).join('') + '</tbody>';
  }

  function peso(u) { var p = { fora: 3, instavel: 1 }; return (p[u.nfe.status] || 0) + (p[u.nfce.status] || 0); }

  function desenharTabela() {
    if (!dados) return;
    var termo = $('busca').value.trim().toLowerCase();
    var so = $('soProblema').checked;
    var html = '';
    REGIOES.forEach(function (r) {
      var lista = dados.ufs.filter(function (u) {
        if (u.regiao !== r) return false;
        if (so && !(ruim(u.nfe.status) || ruim(u.nfce.status))) return false;
        return !termo || u.uf.toLowerCase() === termo || u.nome.toLowerCase().indexOf(termo) >= 0;
      });
      if (!lista.length) return;
      html += '<tr class="regiao"><td colspan="4">' + r + '</td></tr>';
      lista.forEach(function (u) {
        html += '<tr><td><b>' + u.uf + '</b></td><td>' + esc(u.nome) + '</td>' +
          '<td>' + selo(u.nfe.status) + '<small>Autorizador: ' + esc(u.nfe.autorizador) + (u.nfe.problemas.length ? ' · ' + esc(u.nfe.problemas.join(', ')) : '') + '</small></td>' +
          '<td>' + selo(u.nfce.status) + '<small>Autorizador: ' + esc(u.nfce.autorizador) + (u.nfce.ms != null ? ' · ' + (u.nfce.ms / 1000).toFixed(1) + ' s' : '') + '</small></td></tr>';
      });
    });
    $('linhas').innerHTML = html || '<tr><td colspan="4">Nenhum estado encontrado.</td></tr>';
  }

  function desenharHistorico() {
    $('historico').innerHTML = historico.length ? historico.slice(0, 200).map(function (h) {
      return '<li><time>' + dataHora(h.em) + '</time><b>' + h.uf + ' · ' + h.doc + '</b> ' + selo(h.de) + ' → ' + selo(h.para) +
        ' <small>' + esc(h.autorizador) + (h.detalhe ? ' · ' + esc(h.detalhe) : '') + '</small></li>';
    }).join('') : '<li class="vazio-h">Nenhuma mudança registrada ainda.</li>';
  }

  // ---------- alertas ----------
  function bipe(caiu) {
    if (!somLigado) return;
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      (caiu ? [880, 660, 880, 660] : [660, 990]).forEach(function (f, i) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f; o.type = 'square'; g.gain.value = 0.06;
        o.connect(g); g.connect(ctx.destination);
        o.start(ctx.currentTime + i * 0.18); o.stop(ctx.currentTime + i * 0.18 + 0.14);
      });
    } catch (e) { /* sem áudio */ }
  }
  function notificar(eventos) {
    var caidas = eventos.filter(function (e) { return e.para === 'fora'; });
    var voltas = eventos.filter(function (e) { return e.para === 'online'; });
    if (caidas.length) bipe(true); else if (voltas.length) bipe(false);
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    eventos.forEach(function (e) {
      if (e.para === 'instavel' && e.de === 'online') return; // só avisa queda confirmada e retorno
      var titulo = e.para === 'fora' ? '⚠ ' + e.doc + ' fora do ar em ' + e.uf : e.para === 'online' ? '✅ ' + e.doc + ' voltou em ' + e.uf : e.doc + ' instável em ' + e.uf;
      try { new Notification(titulo, { body: e.nome + ' · autorizador ' + e.autorizador + (e.detalhe ? '\n' + e.detalhe : ''), tag: e.uf + e.doc }); } catch (x) {}
    });
  }
  function atualizarBotaoAlertas() {
    var b = $('btnAlertas');
    if (!('Notification' in window)) { b.disabled = true; b.textContent = 'Alertas indisponíveis'; return; }
    if (Notification.permission === 'granted') { b.disabled = true; b.textContent = 'Alertas ativos ✓'; }
    else if (Notification.permission === 'denied') { b.disabled = true; b.textContent = 'Alertas bloqueados'; }
  }
  $('btnAlertas').onclick = function () { Notification.requestPermission().then(atualizarBotaoAlertas); };
  function atualizarBotaoSom() { $('btnSom').textContent = 'Som: ' + (somLigado ? 'ligado' : 'desligado'); $('btnSom').setAttribute('aria-pressed', somLigado); }
  $('btnSom').onclick = function () { somLigado = !somLigado; localStorage.setItem('somSefaz', somLigado ? '1' : '0'); atualizarBotaoSom(); if (somLigado) bipe(false); };
  $('btnAtualizar').onclick = function () {
    var b = this; b.disabled = true; b.textContent = 'Atualizando…';
    fetch('/api/atualizar', { method: 'POST' }).then(function (r) { return r.json(); }).then(function (j) {
      b.textContent = j.ok ? 'Pedido enviado ✓' : (j.mensagem || 'Aguarde');
    }).catch(function () { b.textContent = 'Monitor desligado'; })
      .then(function () { setTimeout(function () { b.disabled = false; b.textContent = 'Atualizar agora'; }, 4000); });
  };
  $('busca').oninput = desenharTabela;
  $('soProblema').onchange = desenharTabela;
  atualizarBotaoAlertas(); atualizarBotaoSom();

  // ---------- contador da próxima atualização (10 s) ----------
  var proxima = null, totalCiclo = 10, atualizando = false;
  function tique() {
    var rel = document.querySelector('.relogio');
    if (atualizando || !proxima) {
      rel.classList.add('atualizando');
      $('relogioTxt').innerHTML = 'Atualizando agora…';
      return;
    }
    var falta = Math.max(0, (proxima - Date.now()) / 1000);
    rel.classList.toggle('atualizando', falta <= 0);
    $('relogioTxt').innerHTML = falta > 0 ? 'Próxima atualização em <b id="contador">' + Math.ceil(falta) + '</b> s' : 'Atualizando agora…';
    $('relogioBarra').style.width = (falta / totalCiclo * 100) + '%';
  }
  setInterval(tique, 250);

  // ---------- subtela Tecnospeed ----------
  var docTecno = 'nfe';
  function urlTecno() { return 'https://monitor.tecnospeed.com.br/?filter-doc=' + docTecno; }
  $('btnTecno').onclick = function () {
    $('tecnoFrame').src = urlTecno();
    $('tecnoNovaAba').href = urlTecno();
    $('subtela').showModal();
  };
  $('fecharSubtela').onclick = function () { $('subtela').close(); };
  $('subtela').addEventListener('close', function () { $('tecnoFrame').src = 'about:blank'; });
  $('subtela').addEventListener('click', function (e) { if (e.target === this) this.close(); });
  Array.prototype.forEach.call(document.querySelectorAll('.aba'), function (b) {
    b.onclick = function () {
      Array.prototype.forEach.call(document.querySelectorAll('.aba'), function (x) { x.classList.toggle('ativa', x === b); });
      docTecno = b.getAttribute('data-doc');
      $('tecnoFrame').src = urlTecno();
      $('tecnoNovaAba').href = urlTecno();
    };
  });

  // link para a outra versão (na nuvem vem do servidor, já com a chave de acesso)
  fetch('/api/config').then(function (r) { return r.json(); }).then(function (cfg) {
    if (!cfg.outro) return;
    Array.prototype.forEach.call(document.querySelectorAll('a[href^="http://localhost:876"]'), function (l) { l.href = cfg.outro; });
  }).catch(function () {});

  // ---------- tempo real ----------
  function aoVivo(ligado, texto) {
    $('aoVivo').classList.toggle('off', !ligado);
    $('aoVivo').querySelector('b').textContent = texto;
  }
  function conectar() {
    var es = new EventSource('/eventos');
    es.onopen = function () { aoVivo(true, 'Ao vivo'); };
    es.addEventListener('status', function (ev) {
      dados = JSON.parse(ev.data); desenhar(); aoVivo(true, 'Ao vivo · ' + hora(dados.agora));
      atualizando = false;
      if (dados.proximaEm) { proxima = new Date(dados.proximaEm).getTime(); totalCiclo = dados.cicloSeg || 10; }
      tique();
    });
    es.addEventListener('ciclo', function () { atualizando = true; tique(); });
    es.addEventListener('historico', function (ev) { historico = JSON.parse(ev.data); desenharHistorico(); });
    es.addEventListener('eventos', function (ev) {
      var novos = JSON.parse(ev.data);
      historico = novos.concat(historico);
      desenharHistorico();
      if (!primeiraLeitura) notificar(novos);
    });
    es.onerror = function () { aoVivo(false, 'Sem conexão com o monitor — tentando de novo…'); };
    setTimeout(function () { primeiraLeitura = false; }, 3000);
  }
  if (location.protocol === 'file:') {
    aoVivo(false, 'Abra pelo atalho "MONITOR SEFAZ"');
    $('problemas').innerHTML = '<p class="tudo-ok" style="color:var(--fora)">Esta página precisa do monitor ligado. Use o atalho MONITOR SEFAZ na Área de Trabalho.</p>';
  } else conectar();
})();
