// Monitor SEFAZ — BeeFood · consulta de cliente por CNPJ (IE, situação e regime tributário), sem login
// CNPJ.ws: Inscrições Estaduais, situação e Simples/MEI (limite gratuito: 3 consultas por minuto).
// BrasilAPI (reserva: Minha Receita): regime por ano (Lucro Real/Presumido) e Simples/MEI da base da Receita.
(function () {
  'use strict';
  var form = document.getElementById('formCnpj'), campo = document.getElementById('cnpj');
  var botao = document.getElementById('btnCnpj'), saida = document.getElementById('resCnpj');
  if (!form) return;
  var guardados = {}, pedido = 0, campoUf = document.getElementById('ufCnpj');
  // consultas oficiais que abrem sem gov.br (testadas em 26/12/2026); os outros estados vão para o portal do Sintegra
  var OFICIAL = {
    AM: 'http://www.sefaz.am.gov.br/sintegra/sintegra0.asp',
    CE: 'https://servicos.sefaz.ce.gov.br/internet/Sintegra/Sintegra.Asp?estado=CE',
    DF: 'https://ww1.receita.fazenda.df.gov.br/icms/sintegra-consulta',
    GO: 'http://appasp.sefaz.go.gov.br/Sintegra/Consulta/default.asp',
    MS: 'https://servicos.efazenda.ms.gov.br/consultapublica/Home/Index',
    MT: 'https://www.sefaz.mt.gov.br/cadastro/emissaocartao/emissaocartaocontribuinteacessodireto',
    PB: 'https://www4.sefaz.pb.gov.br/sintegra',
    PR: 'https://sintegra.paas.pr.gov.br/',
    RO: 'http://www.sefin.ro.gov.br/sint_consul.asp',
    RR: 'https://portalapp.sefaz.rr.gov.br/siate/servlet/wp_siate_consultasintegra',
    RS: 'https://www.sefaz.rs.gov.br/consultas/contribuinte',
    SC: 'https://sat.sef.sc.gov.br/tax.NET/Sat.Cadastro.Web/ComprovanteIE/Consulta.aspx',
    TO: 'http://sintegra.sefaz.to.gov.br'
  };
  function linkOficial(uf) {
    return '<a class="link" href="' + (OFICIAL[uf] || 'http://www.sintegra.gov.br/') + '" target="_blank" rel="noopener">' + (OFICIAL[uf] ? 'Consulta oficial de ' + uf : 'Portal do Sintegra' + (uf ? ' (escolha ' + uf + ')' : '')) + '</a>';
  }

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

  function moeda(v) { var n = Number(v); return v == null || v === '' || isNaN(n) ? '' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  function fone(ddd, n) { n = String(n || ''); return n ? (ddd ? '(' + ddd + ') ' : '') + n.replace(/(\d{4})$/, '-$1') : ''; }
  function foneJunto(s) { s = String(s || ''); return s.length > 9 ? fone(s.slice(0, 2), s.slice(2)) : ''; }
  function junta(l, sep) { return l.filter(Boolean).join(sep); }
  function sn(v, dt, ws) { return v === true ? 'Sim' + (data(dt) ? ', desde ' + data(dt) : '') : v === false ? 'Não' : ws ? 'Sem registro' : 'Não confirmado agora'; }

  // junta as duas fontes em uma ficha só: cada item é [rótulo, texto, html opcional]
  function ficha(c, ws, rf, ufPedida) {
    var e = ws ? ws.estabelecimento : {}, r = rf || {}, s = ws && ws.simples || {}, reg = regime(ws, rf);
    var sit = e.situacao_cadastral || r.descricao_situacao_cadastral || 'Não informada', ativa = /^ativa$/i.test(sit);
    var ufCad = (e.estado || {}).sigla || r.uf, uf = ufPedida || ufCad, ies = (e.inscricoes_estaduais || []).slice();
    ies.sort(function (a, b) {
      var x = (a.estado || {}).sigla || '', y = (b.estado || {}).sigla || '';
      return (y === uf) - (x === uf) || (b.ativo === true) - (a.ativo === true) || x.localeCompare(y);
    });
    var doEstado = ies.filter(function (i) { return (i.estado || {}).sigla === uf; });
    var motivo = ativa ? '' : r.descricao_motivo_situacao_cadastral;
    var desde = data(e.data_situacao_cadastral || r.data_situacao_cadastral);
    var simples = simNao(s.simples), mei = simNao(s.mei);
    if (simples === null) simples = simNao(r.opcao_pelo_simples);
    if (mei === null) mei = simNao(r.opcao_pelo_mei);
    var p = e.atividade_principal, cnae = p ? p.subclasse + ' · ' + p.descricao : junta([r.cnae_fiscal, r.cnae_fiscal_descricao], ' · ');
    var rua = ws ? junta([e.tipo_logradouro, e.logradouro], ' ') : junta([r.descricao_tipo_de_logradouro, r.logradouro], ' ');
    var cep = String(e.cep || r.cep || '').replace(/^(\d{5})(\d{3})$/, '$1-$2');
    var semIe = !ws ? 'Não consultada agora' : ies.length ? 'Nenhuma em ' + uf + ' (veja os outros estados abaixo)' : 'Nenhuma nesta base';
    return {
      nome: ws ? ws.razao_social : r.razao_social, ies: ies, uf: uf, ufCad: ufCad, achouIe: doEstado.length > 0,
      principal: [
        ['CNPJ', formatar(c)],
        ['Razão social', ws ? ws.razao_social : r.razao_social],
        ['Nome fantasia', e.nome_fantasia || r.nome_fantasia || 'Não informado'],
        ['Situação do CNPJ', junta([sit, desde && 'desde ' + desde, motivo], ' · '), selo(ativa ? 'online' : 'fora', sit) + '<small>' + esc(junta([desde && 'Desde ' + desde, motivo], ' · ')) + '</small>'],
        ['Inscrição Estadual (IE)' + (uf ? ' · ' + uf : ''), doEstado.length ? doEstado.map(textoIe).join(', ') : semIe,
          (doEstado.length ? doEstado.map(function (i) { return '<b class="ie">' + esc(i.inscricao_estadual) + '</b> ' + seloIe(i); }).join('<br>') : esc(semIe)) + '<small>' + linkOficial(uf) + '</small>'],
        ['Inscrição Municipal (IM)', 'Não disponível em base pública', 'Não disponível em base pública<small>Só a prefeitura informa. Peça ao cliente ou veja no alvará ou em uma nota de serviço dele.</small>'],
        ['Regime de tributação', reg.nome + '. ' + reg.obs.join(' '), '<b>' + esc(reg.nome) + '</b>' + reg.obs.map(function (o) { return '<small>' + esc(o) + '</small>'; }).join('')],
        ['Simples Nacional', sn(simples, s.data_opcao_simples || r.data_opcao_pelo_simples, ws)],
        ['MEI', sn(mei, s.data_opcao_mei || r.data_opcao_pelo_mei, ws)]
      ],
      contato: [
        ['Endereço', junta([junta([rua, e.numero || r.numero], ', '), e.complemento || r.complemento, e.bairro || r.bairro], ' · ')],
        ['Cidade', junta([(e.cidade || {}).nome || r.municipio, ufCad], ' / ')],
        ['CEP', cep],
        ['Telefone', junta([fone(e.ddd1, e.telefone1) || foneJunto(r.ddd_telefone_1), fone(e.ddd2, e.telefone2) || foneJunto(r.ddd_telefone_2)], ' · ')],
        ['E-mail', e.email || r.email]
      ],
      empresa: [
        ['Tipo', e.tipo || ({ 1: 'Matriz', 2: 'Filial' })[r.identificador_matriz_filial]],
        ['Abertura', data(e.data_inicio_atividade || r.data_inicio_atividade)],
        ['Porte', ws && ws.porte ? ws.porte.descricao : r.porte],
        ['Natureza jurídica', ws && ws.natureza_juridica ? ws.natureza_juridica.descricao : r.natureza_juridica],
        ['Capital social', moeda(ws ? ws.capital_social : r.capital_social)],
        ['Atividade principal (CNAE)', cnae]
      ],
      secundarias: ws ? (e.atividades_secundarias || []).map(function (a) { return a.subclasse + ' · ' + a.descricao; })
        : (r.cnaes_secundarios || []).filter(function (a) { return a.codigo; }).map(function (a) { return a.codigo + ' · ' + a.descricao; }),
      socios: ws ? (ws.socios || []).map(function (x) { return junta([x.nome, ((x.qualificacao_socio || {}).descricao || '').trim()], ' · '); })
        : (r.qsa || []).map(function (x) { return junta([x.nome_socio, x.qualificacao_socio], ' · '); })
    };
  }
  function textoIe(i) { return i.inscricao_estadual + (i.ativo === true ? ' (ativa)' : i.ativo === false ? ' (inativa)' : ''); }
  function seloIe(i) { return i.ativo === true ? selo('online', 'Ativa') : i.ativo === false ? selo('fora', 'Inativa') : selo('desconhecido', 'Não informada'); }
  function bloco(l) { return '<dl class="ficha">' + l.map(function (i) { return i[1] ? '<div><dt>' + esc(i[0]) + '</dt><dd>' + (i[2] || esc(i[1])) + '</dd></div>' : ''; }).join('') + '</dl>'; }
  function lista(t, l) { return l.length ? '<details><summary>' + t + ' (' + l.length + ')</summary><ul>' + l.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></details>' : ''; }

  // ---------- pop-up ----------
  var janela = document.createElement('dialog'), copia = '';
  janela.className = 'subtela janela-cnpj'; janela.id = 'janelaCnpj'; janela.setAttribute('aria-labelledby', 'tituloCnpj');
  janela.innerHTML = '<div class="subtela-topo"><strong id="tituloCnpj"></strong><button type="button" class="btn claro" id="copiarCnpj">Copiar dados</button>' +
    '<button type="button" class="btn fechar" id="fecharCnpj" aria-label="Fechar">✕</button></div><div class="res-cnpj" id="fichaCnpj" tabindex="0"></div>';
  document.body.appendChild(janela);
  document.getElementById('fecharCnpj').onclick = function () { janela.close(); };
  janela.addEventListener('click', function (ev) { if (ev.target === janela) janela.close(); });
  document.getElementById('copiarCnpj').onclick = function () {
    var b = this, volta = function (t) { b.textContent = t; setTimeout(function () { b.textContent = 'Copiar dados'; }, 2000); };
    if (!navigator.clipboard) { volta('Não copiou'); return; }
    navigator.clipboard.writeText(copia).then(function () { volta('Copiado ✓'); }, function () { volta('Não copiou'); });
  };

  function mostrar(c, W, R, ufPedida) {
    var ws = W.ok ? W.d : null, rf = R.ok ? R.d : null;
    if (!ws && !rf) {
      var sumiu = W.erro === 'naoachou' || R.erro === 'naoachou';
      saida.innerHTML = '<p class="aviso">' + (sumiu ? 'CNPJ não encontrado na base da Receita. Confira o número; empresa aberta há poucas semanas pode ainda não aparecer.'
        : 'As consultas não responderam agora. Tente de novo em 1 minuto.') + '</p>';
      return;
    }
    var f = ficha(c, ws, rf, ufPedida), ies;
    if (!ws) {
      ies = '<p class="aviso">Não deu para consultar a Inscrição Estadual agora' + (W.erro === 'limite' ? ': o limite é de 3 consultas por minuto na mesma internet' : '') + '. Espere 1 minuto e consulte de novo.</p>';
    } else if (!f.ies.length) {
      ies = '<p class="nota">Nenhuma Inscrição Estadual nesta base. O cliente pode ser isento ou ter IE recente: confirme no Sintegra do estado.</p>';
    } else {
      ies = '<div class="rolar"><table><thead><tr><th>UF</th><th>Inscrição Estadual</th><th>Situação</th><th>Conferida em</th></tr></thead><tbody>' + f.ies.map(function (i) {
        return '<tr><td><b>' + esc((i.estado || {}).sigla) + '</b></td><td class="ie">' + esc(i.inscricao_estadual) + '</td><td>' + seloIe(i) + '</td><td>' + (data(i.atualizado_em) || '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    }
    copia = f.principal.concat(f.contato, f.empresa).filter(function (i) { return i[1]; }).map(function (i) { return i[0] + ': ' + i[1]; })
      .concat(f.ies.filter(function (i) { return (i.estado || {}).sigla !== f.uf; }).map(function (i) { return 'IE ' + (i.estado || {}).sigla + ': ' + textoIe(i); })).join('\n');
    document.getElementById('tituloCnpj').textContent = f.nome;
    var corpo = document.getElementById('fichaCnpj');
    corpo.innerHTML = (ws && ufPedida && !f.achouIe ? '<p class="aviso">Este CNPJ não tem Inscrição Estadual em ' + esc(ufPedida) + ' nesta base' +
      (f.ufCad && f.ufCad !== ufPedida ? ' (o cadastro dele é em ' + esc(f.ufCad) + '). Se a loja for uma filial, consulte pelo CNPJ da filial' : '') + '. Confirme aqui: ' + linkOficial(ufPedida) + '</p>' : '') + '<h3>Dados fiscais</h3>' + bloco(f.principal) + (ws && !rf ? '<p class="nota">A base com Lucro Real ou Presumido não respondeu; o regime acima usa só o cadastro do Simples.</p>' : '') +
      '<h3>Inscrição Estadual em cada estado</h3>' + ies + '<h3>Endereço e contato</h3>' + bloco(f.contato) + '<h3>Empresa</h3>' + bloco(f.empresa) +
      lista('Atividades secundárias', f.secundarias) + lista('Sócios e administradores', f.socios) +
      '<p class="nota">Bases públicas (CNPJ.ws e Receita Federal), que podem ter atraso.</p>';
    saida.innerHTML = '';
    if (!janela.open) janela.showModal();
    corpo.scrollTop = 0;
  }

  campo.addEventListener('blur', function () { var c = limpar(campo.value); if (c.length === 14) campo.value = formatar(c); });
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var c = limpar(campo.value), uf = campoUf ? campoUf.value : '', n = ++pedido;
    if (!valido(c)) { saida.innerHTML = '<p class="aviso">CNPJ inválido. Confira os 14 caracteres.</p>'; campo.focus(); return; }
    campo.value = formatar(c);
    if (guardados[c]) { mostrar(c, guardados[c][0], guardados[c][1], uf); return; }
    botao.disabled = true; botao.textContent = 'Consultando…';
    saida.innerHTML = '<p class="nota">Consultando…</p>';
    Promise.all([buscar('https://publica.cnpj.ws/cnpj/' + c), buscarReceita(c)]).then(function (r) {
      if (n !== pedido) return;
      if (r[0].ok && r[1].ok) guardados[c] = r;
      mostrar(c, r[0], r[1], uf);
    }).catch(function () {
      saida.innerHTML = '<p class="aviso">A resposta veio em um formato inesperado. Tente de novo em 1 minuto.</p>';
    }).then(function () { botao.disabled = false; botao.textContent = 'Consultar'; });
  });
})();
