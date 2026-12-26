// Monitor SEFAZ — BeeFood · consulta de cliente por CNPJ (IE, situação e regime tributário), sem login
// CNPJ.ws: Inscrições Estaduais, situação e Simples/MEI (limite gratuito: 3 consultas por minuto).
// BrasilAPI (reserva: Minha Receita): regime por ano (Lucro Real/Presumido) e Simples/MEI da base da Receita.
(function () {
  'use strict';
  var form = document.getElementById('formCnpj'), campo = document.getElementById('cnpj');
  var botao = document.getElementById('btnCnpj'), saida = document.getElementById('resCnpj');
  if (!form) return;
  var guardados = {}, pedido = 0;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function selo(st, txt) { return '<span class="selo ' + st + '">' + esc(txt) + '</span>'; }
  function data(s) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
  function limpar(s) { return s.toUpperCase().replace(/[^0-9A-Z]/g, ''); }
  function formatar(c) { return c.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5'); }

  // aceita também o CNPJ alfanumérico (letras valem o código do caractere menos 48)
  function valido(c) {
    if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(.)\1{13}$/.test(c)) return false;
    function dv(n) {
      var soma = 0, peso = 2;
      for (var i = n - 1; i >= 0; i--) { soma += (c.charCodeAt(i) - 48) * peso; peso = peso === 9 ? 2 : peso + 1; }
      return soma % 11 < 2 ? 0 : 11 - soma % 11;
    }
    return dv(12) === +c[12] && dv(13) === +c[13];
  }

  // devolve sempre { ok, d } ou { erro: 'limite' | 'naoachou' | 'falha' }
  function buscar(url) {
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 15000);
    return fetch(url, { signal: ctl.signal }).then(function (r) {
      if (r.ok) return r.json().then(function (d) { return { ok: true, d: d }; });
      return { erro: r.status === 429 ? 'limite' : r.status === 404 ? 'naoachou' : 'falha' };
    }).catch(function () { return { erro: 'falha' }; }).then(function (x) { clearTimeout(t); return x; });
  }
  function buscarReceita(c) {
    return buscar('https://brasilapi.com.br/api/cnpj/v1/' + c).then(function (x) {
      return x.ok ? x : buscar('https://minhareceita.org/' + c);
    });
  }

  function simNao(v) { return v === true || v === 'Sim' ? true : v === false || v === 'Não' ? false : null; }
  function regime(ws, rf) {
    var a = ws && ws.simples ? { mei: simNao(ws.simples.mei), sn: simNao(ws.simples.simples) } : { mei: null, sn: null };
    var b = rf ? { mei: simNao(rf.opcao_pelo_mei), sn: simNao(rf.opcao_pelo_simples) } : { mei: null, sn: null };
    function nome(x) { return x.mei ? 'MEI (Simples Nacional)' : x.sn ? 'Simples Nacional' : x.sn === false ? 'Não optante' : null; }
    var na = nome(a), nb = nome(b), r = { nome: na || nb, obs: [] };
    if (na && nb && na !== nb) r.obs.push('As fontes divergem: CNPJ.ws diz "' + na + '" e a base da Receita diz "' + nb + '". Confirme na consulta oficial do Simples.');
    var anos = (rf && rf.regime_tributario || []).filter(function (x) { return x && x.ano && x.forma_de_tributacao; }).sort(function (x, y) { return y.ano - x.ano; });
    var u = anos[0];
    if (!r.nome || r.nome === 'Não optante') {
      var fora = r.nome ? 'Não optante do Simples' : ws ? 'Sem registro no Simples' : 'Simples não confirmado agora';
      if (u) {
        r.nome = u.forma_de_tributacao.toLowerCase().replace(/(^|\s)\S/g, function (l) { return l.toUpperCase(); });
        r.obs.unshift(fora + '. Último regime publicado pela Receita: ano de ' + u.ano + '.');
      } else {
        r.nome = fora;
        r.obs.unshift('A Receita não publicou se é Lucro Real ou Presumido.');
      }
    }
    return r;
  }

  function linha(rot, html) { return html ? '<div><dt>' + rot + '</dt><dd>' + html + '</dd></div>' : ''; }
  function mostrar(c, W, R) {
    var ws = W.ok ? W.d : null, rf = R.ok ? R.d : null;
    if (!ws && !rf) {
      var sumiu = W.erro === 'naoachou' || R.erro === 'naoachou';
      saida.innerHTML = '<p class="aviso">' + (sumiu ? 'CNPJ não encontrado na base da Receita. Confira o número; empresa aberta há poucas semanas pode ainda não aparecer.'
        : 'As consultas não responderam agora. Tente de novo em 1 minuto.') + '</p>';
      return;
    }
    var e = ws ? ws.estabelecimento : {};
    var sit = ws ? e.situacao_cadastral : rf.descricao_situacao_cadastral, ativa = /^ativa$/i.test(sit || '');
    var uf = ws ? (e.estado || {}).sigla : rf.uf, cidade = ws ? (e.cidade || {}).nome : rf.municipio;
    var motivo = rf && !ativa ? rf.descricao_motivo_situacao_cadastral : '';
    var ativ = ws ? (e.atividade_principal || {}).descricao : rf.cnae_fiscal_descricao;
    var reg = regime(ws, rf), ies;
    if (ws) {
      var lista = (e.inscricoes_estaduais || []).slice().sort(function (a, b) {
        var x = (a.estado || {}).sigla || '', y = (b.estado || {}).sigla || '';
        return (y === uf) - (x === uf) || (b.ativo === true) - (a.ativo === true) || (x < y ? -1 : 1);
      });
      ies = lista.length ? '<div class="rolar"><table><thead><tr><th>UF</th><th>Inscrição Estadual</th><th>Situação</th><th>Conferida em</th></tr></thead><tbody>' +
        lista.map(function (i) {
          return '<tr><td><b>' + esc((i.estado || {}).sigla) + '</b></td><td class="ie">' + esc(i.inscricao_estadual) + '</td><td>' +
            (i.ativo === true ? selo('online', 'Ativa') : i.ativo === false ? selo('fora', 'Inativa') : selo('desconhecido', 'Não informada')) + '</td><td>' + (data(i.atualizado_em) || '—') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<p class="nota">Nenhuma Inscrição Estadual nesta base. O cliente pode ser isento ou ter IE recente: confirme no Sintegra do estado.</p>';
    } else {
      ies = '<p class="aviso">Não deu para consultar a Inscrição Estadual agora' + (W.erro === 'limite' ? ': o limite é de 3 consultas por minuto na mesma internet' : '') + '. Espere 1 minuto e consulte de novo.</p>';
    }
    saida.innerHTML = '<h3>' + esc(ws ? ws.razao_social : rf.razao_social) + '</h3><dl class="ficha">' +
      linha('CNPJ', formatar(c)) +
      linha('Nome fantasia', esc(ws ? e.nome_fantasia : rf.nome_fantasia)) +
      linha('Situação do CNPJ', selo(ativa ? 'online' : 'fora', sit || 'Não informada') + (motivo ? ' <small>' + esc(motivo) + '</small>' : '')) +
      linha('Regime tributário', '<b>' + esc(reg.nome) + '</b>' + reg.obs.map(function (o) { return '<small>' + esc(o) + '</small>'; }).join('')) +
      linha('Cidade', esc([cidade, uf].filter(Boolean).join(' / '))) +
      linha('Atividade principal', esc(ativ)) + '</dl><h3>Inscrição Estadual</h3>' + ies +
      (ws && !rf ? '<p class="nota">A base com Lucro Real ou Presumido não respondeu; o regime acima usa só o cadastro do Simples.</p>' : '');
  }

  campo.addEventListener('blur', function () { var c = limpar(campo.value); if (c.length === 14) campo.value = formatar(c); });
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var c = limpar(campo.value), n = ++pedido;
    if (!valido(c)) { saida.innerHTML = '<p class="aviso">CNPJ inválido. Confira os 14 caracteres.</p>'; campo.focus(); return; }
    campo.value = formatar(c);
    if (guardados[c]) { mostrar(c, guardados[c][0], guardados[c][1]); return; }
    botao.disabled = true; botao.textContent = 'Consultando…';
    saida.innerHTML = '<p class="nota">Consultando…</p>';
    Promise.all([buscar('https://publica.cnpj.ws/cnpj/' + c), buscarReceita(c)]).then(function (r) {
      if (n !== pedido) return;
      if (r[0].ok && r[1].ok) guardados[c] = r;
      mostrar(c, r[0], r[1]);
    }).catch(function () {
      saida.innerHTML = '<p class="aviso">A resposta veio em um formato inesperado. Tente de novo em 1 minuto.</p>';
    }).then(function () { botao.disabled = false; botao.textContent = 'Consultar'; });
  });
})();
