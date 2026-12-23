// Monitor SEFAZ — BeeFood · versão GitHub Pages (sem servidor)
// Substitui o "tempo real" do servidor: a cada 10 s busca os dados criptografados que o
// GitHub Actions grava a cada ~15 min, decifra com a chave do link e entrega à página
// no mesmo formato de antes (eventos status / historico / eventos / ciclo).
(function () {
  'use strict';
  var FONTE = document.currentScript.getAttribute('data-fonte') || 'oficial';
  var OUTRA = FONTE === 'oficial' ? './tecnospeed.html' : './oficial.html';
  var CICLO = 10;
  var VELHO_MIN = 40;

  // de onde vêm os dados: https://<dono>.github.io/<repo>/  ->  ramo "dados" do repositório
  var URL_DADOS;
  if (/\.github\.io$/i.test(location.hostname)) {
    var dono = location.hostname.split('.')[0];
    var seg = location.pathname.split('/')[1] || '';
    // site na raiz (<dono>.github.io): o primeiro trecho é um arquivo (oficial.html) ou vazio
    var repo = (!seg || /\./.test(seg)) ? (dono + '.github.io') : seg;
    URL_DADOS = 'https://raw.githubusercontent.com/' + dono + '/' + repo + '/dados/status.enc';
  } else {
    URL_DADOS = 'status.enc'; // teste local
  }

  // ---------- chave de acesso (vem no link: ...#chave=XXXX, depois fica guardada) ----------
  var m = /(?:^#|&)chave=([^&]+)/.exec(location.hash);
  if (m) {
    try { localStorage.setItem('chaveSefazBeefood', decodeURIComponent(m[1])); } catch (e) {}
    history.replaceState(null, '', location.pathname + location.search);
  }
  // link novo colado com a página já aberta: recarrega para usar a chave nova
  window.addEventListener('hashchange', function () { if (/chave=/.test(location.hash)) location.reload(); });
  var chave = '';
  try { chave = localStorage.getItem('chaveSefazBeefood') || ''; } catch (e) {}

  function bloquear(msg) {
    var mostrar = function () {
      var d = document.createElement('div');
      d.setAttribute('role', 'alert');
      d.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;' + (document.documentElement.getAttribute('data-tema') === 'escuro' ? 'background:#1e1a12;color:#ffd84d' : 'background:#f5b800;color:#1e1a12') + ';font-family:Segoe UI,Arial,sans-serif;text-align:center;padding:20px';
      d.innerHTML = '<div><h1 style="font-size:clamp(36px,9vw,72px);margin:0 0 12px;letter-spacing:.05em">BEEFOOD</h1><p style="font-size:18px;margin:0">' + msg + '</p></div>';
      document.body.appendChild(d);
      document.title = 'Acesso restrito';
    };
    if (document.body) mostrar(); else document.addEventListener('DOMContentLoaded', mostrar);
  }

  var chaveCripto = null;
  function obterChave() {
    if (chaveCripto) return Promise.resolve(chaveCripto);
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(chave)).then(function (h) {
      return crypto.subtle.importKey('raw', h, 'AES-GCM', false, ['decrypt']);
    }).then(function (k) { chaveCripto = k; return k; });
  }
  function b64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function decifrar(txt) {
    var j = JSON.parse(txt);
    return obterChave().then(function (k) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(j.iv) }, k, b64(j.dados));
    }).then(function (buf) { return JSON.parse(new TextDecoder().decode(buf)); });
  }

  // ---------- "EventSource" falso: a página continua igual ----------
  var es = null;
  function FalsoES() { this.ouvintes = {}; es = this; var s = this; setTimeout(function () { iniciar(s); }, 0); }
  FalsoES.prototype.addEventListener = function (t, f) { (this.ouvintes[t] = this.ouvintes[t] || []).push(f); };
  FalsoES.prototype.emitir = function (t, d) { (this.ouvintes[t] || []).forEach(function (f) { f({ data: JSON.stringify(d) }); }); };
  FalsoES.prototype.close = function () {};
  window.EventSource = FalsoES;

  var ultimoEvento = null, primeira = true, temporizador = null, parado = false;
  function iniciar(s) {
    if (!chave) { parado = true; bloquear('Acesso restrito.<br>Use o link que você recebeu do suporte BeeFood.'); return; }
    ler(s);
  }
  function ler(s) {
    clearTimeout(temporizador);
    if (parado) return;
    s.emitir('ciclo', { atualizando: true });
    fetch(URL_DADOS + '?t=' + Math.floor(Date.now() / 30000), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(decifrar)
      .then(function (tudo) {
        if (s.onopen) s.onopen();
        var dados, hist;
        if (FONTE === 'unificado') {
          // as duas fontes juntas; histórico misturado, marcado com a fonte
          dados = { agora: tudo.oficial.agora, oficial: tudo.oficial, tecnospeed: tudo.tecnospeed, fontes: { nfe: { erro: null } } };
          hist = (tudo.historicoOficial || []).map(function (h) { h.fonte = 'Oficial'; return h; })
            .concat((tudo.historicoTecno || []).map(function (h) { h.fonte = 'Tecnospeed'; return h; }))
            .sort(function (a, b) { return a.em < b.em ? 1 : a.em > b.em ? -1 : 0; });
        } else {
          dados = tudo[FONTE === 'oficial' ? 'oficial' : 'tecnospeed'];
          hist = tudo[FONTE === 'oficial' ? 'historicoOficial' : 'historicoTecno'] || [];
        }
        if (primeira) {
          s.emitir('historico', hist);
          ultimoEvento = hist.length ? hist[0].em : '';
          primeira = false;
        } else {
          var novos = hist.filter(function (h) { return h.em > ultimoEvento; });
          if (novos.length) { ultimoEvento = novos[0].em; s.emitir('eventos', novos); }
        }
        // aviso se a coleta atrasou
        var idadeMin = (Date.now() - new Date(dados.agora).getTime()) / 60000;
        if (idadeMin > VELHO_MIN) {
          dados.fontes.nfe.erro = 'A coleta é automática e pode atrasar, dependendo do servidor. Última atualização às ' +
            new Date(dados.agora).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '.';
        }
        dados.proximaEm = new Date(Date.now() + CICLO * 1000).toISOString();
        dados.cicloSeg = CICLO;
        s.emitir('status', dados);
      })
      .catch(function (e) {
        if (e && (e.name === 'OperationError' || e.name === 'DataError')) {
          parado = true;
          try { localStorage.removeItem('chaveSefazBeefood'); } catch (x) {}
          bloquear('Link inválido ou chave trocada.<br>Peça o link atualizado ao suporte BeeFood.');
          return;
        }
        if (s.onerror) s.onerror(e);
      })
      .then(function () { if (!parado) temporizador = setTimeout(function () { ler(s); }, CICLO * 1000); });
  }

  // ---------- endpoints que a página usava no servidor ----------
  var fetchOriginal = window.fetch.bind(window);
  function resposta(obj) { return Promise.resolve(new Response(JSON.stringify(obj), { headers: { 'Content-Type': 'application/json' } })); }
  window.fetch = function (u, o) {
    if (u === '/api/config') return resposta({ outro: OUTRA });
    if (u === '/api/atualizar') { if (es) setTimeout(function () { ler(es); }, 0); return resposta({ ok: true }); }
    return fetchOriginal(u, o);
  };
})();
