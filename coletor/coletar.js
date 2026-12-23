// Monitor SEFAZ — BeeFood · coletor para o GitHub Actions (roda a cada ~5 min)
// Faz UMA leitura das duas fontes, junta com o estado anterior (histórico, falhas seguidas)
// e grava tudo CRIPTOGRAFADO (AES-256-GCM) em saida/status.enc. A chave fica só no segredo
// CHAVE_ACESSO do repositório e no link enviado ao time.
// Uso: CHAVE_ACESSO=... node coletor/coletar.js [arquivo-anterior.enc]
'use strict';
const https = require('https');
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const discord = require('./discord.js');

const CHAVE = process.env.CHAVE_ACESSO || '';
if (CHAVE.length < 16) { console.error('Defina o segredo CHAVE_ACESSO (mínimo 16 caracteres).'); process.exit(1); }
const ANTERIOR = process.argv[2] || '';
const SAIDA = path.join(__dirname, '..', 'saida');
const INTERVALO_SEG = 300;
const TEMPO_LIMITE = 20000, LENTO_MS = 10000;

// confiança TLS: raízes do Node + raiz ISRG Root YR (Portal da NF-e)
const CA = [...tls.rootCertificates];
try {
  const p = path.join(__dirname, 'certificados');
  for (const a of fs.readdirSync(p)) if (a.endsWith('.pem')) CA.push(...(fs.readFileSync(path.join(p, a), 'utf8').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || []));
} catch { /* sem extras */ }

// ---------------- criptografia ----------------
const chaveBytes = crypto.createHash('sha256').update(CHAVE, 'utf8').digest();
function cifrar(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', chaveBytes, iv);
  const corpo = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final(), c.getAuthTag()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), dados: corpo.toString('base64') });
}
function decifrar(txt) {
  const j = JSON.parse(txt);
  const iv = Buffer.from(j.iv, 'base64'), b = Buffer.from(j.dados, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', chaveBytes, iv);
  d.setAuthTag(b.subarray(b.length - 16));
  return JSON.parse(Buffer.concat([d.update(b.subarray(0, b.length - 16)), d.final()]).toString('utf8'));
}

// ---------------- estados ----------------
const ESTADOS = [
  ['AC', 'Acre', 'Norte', 'SVRS', 'SVRS'], ['AL', 'Alagoas', 'Nordeste', 'SVRS', 'SVRS'], ['AP', 'Amapá', 'Norte', 'SVRS', 'SVRS'],
  ['AM', 'Amazonas', 'Norte', 'AM', 'AM'], ['BA', 'Bahia', 'Nordeste', 'BA', 'SVRS'], ['CE', 'Ceará', 'Nordeste', 'SVRS', 'SVRS'],
  ['DF', 'Distrito Federal', 'Centro-Oeste', 'SVRS', 'SVRS'], ['ES', 'Espírito Santo', 'Sudeste', 'SVRS', 'SVRS'],
  ['GO', 'Goiás', 'Centro-Oeste', 'GO', 'GO'], ['MA', 'Maranhão', 'Nordeste', 'SVAN', 'SVRS'], ['MT', 'Mato Grosso', 'Centro-Oeste', 'MT', 'MT'],
  ['MS', 'Mato Grosso do Sul', 'Centro-Oeste', 'MS', 'MS'], ['MG', 'Minas Gerais', 'Sudeste', 'MG', 'MG'], ['PA', 'Pará', 'Norte', 'SVRS', 'SVRS'],
  ['PB', 'Paraíba', 'Nordeste', 'SVRS', 'SVRS'], ['PR', 'Paraná', 'Sul', 'PR', 'PR'], ['PE', 'Pernambuco', 'Nordeste', 'PE', 'SVRS'],
  ['PI', 'Piauí', 'Nordeste', 'SVRS', 'SVRS'], ['RJ', 'Rio de Janeiro', 'Sudeste', 'SVRS', 'SVRS'], ['RN', 'Rio Grande do Norte', 'Nordeste', 'SVRS', 'SVRS'],
  ['RS', 'Rio Grande do Sul', 'Sul', 'RS', 'RS'], ['RO', 'Rondônia', 'Norte', 'SVRS', 'SVRS'], ['RR', 'Roraima', 'Norte', 'SVRS', 'SVRS'],
  ['SC', 'Santa Catarina', 'Sul', 'SVRS', 'SVRS'], ['SP', 'São Paulo', 'Sudeste', 'SP', 'SP'], ['SE', 'Sergipe', 'Nordeste', 'SVRS', 'SVRS'],
  ['TO', 'Tocantins', 'Norte', 'SVRS', 'SVRS'],
].map(([uf, nome, regiao, autNFe, autNFCe]) => ({ uf, nome, regiao, autNFe, autNFCe }));

const NFCE = {
  AM: 'https://nfce.sefaz.am.gov.br/nfce-services/services/NfeStatusServico4',
  GO: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeStatusServico4',
  MG: 'https://nfce.fazenda.mg.gov.br/nfce/services/NFeStatusServico4',
  MS: 'https://nfce.sefaz.ms.gov.br/ws/NFeStatusServico4',
  MT: 'https://nfce.sefaz.mt.gov.br/nfcews/services/NfeStatusServico4',
  PR: 'https://nfce.sefa.pr.gov.br/nfce/NFeStatusServico4',
  RS: 'https://nfce.sefazrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
  SP: 'https://nfce.fazenda.sp.gov.br/ws/NFeStatusServico4.asmx',
  SVRS: 'https://nfce.svrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
};
const NIVEL_TS = {
  1: { status: 'online', texto: 'Normal (até 2 s)' }, 2: { status: 'instavel', texto: 'Lento (até 5 s)' },
  3: { status: 'instavel', texto: 'Muito lento (até 30 s)' }, 4: { status: 'fora', texto: 'Timeout (mais de 30 s)' },
  5: { status: 'fora', texto: 'Erro no retorno' },
};

// ---------------- HTTP ----------------
function baixar(url, cookies = {}, saltos = 0) {
  return new Promise((ok, falha) => {
    const ck = Object.entries(cookies).map(([k, v]) => k + '=' + v).join('; ');
    const req = https.get(url, { ca: CA, timeout: TEMPO_LIMITE, headers: { 'User-Agent': 'Mozilla/5.0 (MonitorSefaz)', ...(ck ? { Cookie: ck } : {}) } }, res => {
      for (const c of res.headers['set-cookie'] || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); cookies[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); }
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && saltos < 5) { res.resume(); return ok(baixar(new URL(res.headers.location, url).href, cookies, saltos + 1)); }
      if (res.statusCode !== 200) { res.resume(); return falha(new Error('HTTP ' + res.statusCode)); }
      const partes = []; res.on('data', d => partes.push(d)); res.on('end', () => ok(Buffer.concat(partes).toString('utf8')));
    });
    req.on('timeout', () => req.destroy(new Error('tempo esgotado')));
    req.on('error', falha);
  });
}

function testarConexao(url) {
  return new Promise(ok => {
    const t0 = Date.now(); let fim = false, tcp = false;
    const terminar = (respondeu, detalhe) => { if (fim) return; fim = true; ok({ respondeu, ms: Date.now() - t0, detalhe }); };
    const req = https.get(url, { rejectUnauthorized: false, timeout: TEMPO_LIMITE, headers: { 'User-Agent': 'MonitorSefaz/1.0' }, agent: false }, res => {
      res.resume();
      if ([502, 503, 504].includes(res.statusCode)) terminar(false, 'HTTP ' + res.statusCode + ' (servidor indisponível)'); else terminar(true, 'HTTP ' + res.statusCode);
      req.destroy();
    });
    req.on('socket', s => s.once('connect', () => { tcp = true; }));
    req.on('timeout', () => { req.destroy(); terminar(false, 'sem resposta em ' + TEMPO_LIMITE / 1000 + ' s'); });
    req.on('error', e => {
      const msg = String(e.message || '');
      if (e.code === 'EPROTO' || /alert|ssl|tls|certif|handshake/i.test(msg) || String(e.code).startsWith('ERR_SSL')) terminar(true, 'respondeu (pede certificado)');
      else if (e.code === 'ECONNRESET' && tcp) terminar(true, 'respondeu (recusou sem certificado)');
      else terminar(false, ({ ENOTFOUND: 'endereço não encontrado (DNS)', ECONNREFUSED: 'conexão recusada', ETIMEDOUT: 'tempo esgotado', EHOSTUNREACH: 'servidor inalcançável', ECONNRESET: 'conexão derrubada' })[e.code] || (e.code || msg));
    });
  });
}

// ---------------- leituras ----------------
function limpar(s) { return s.replace(/<[^>]+>/g, '').replace(/&#233;/g, 'é').replace(/&nbsp;/g, ' ').trim(); }
async function lerPortal() {
  const html = await baixar('https://www.nfe.fazenda.gov.br/portal/disponibilidade.aspx');
  const ini = html.indexOf('gdvDisponibilidade2');
  if (ini < 0) throw new Error('tabela de disponibilidade não encontrada no portal');
  const tabela = html.slice(ini, html.indexOf('</table>', ini));
  const verif = /Última Verificação:\s*([\d\/]+\s+[\d:]+)/.exec(tabela);
  const colunas = [...tabela.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map(m => limpar(m[1]).replace(/4$/, ''));
  const linhas = {};
  for (const m of tabela.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cel = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(x => x[1]);
    if (cel.length < 2) continue;
    const servicos = {};
    cel.slice(1).forEach((c, i) => { const b = /bola_(verde|amarela|vermelho)/.exec(c); servicos[colunas[i + 1]] = b ? { verde: 'online', amarela: 'instavel', vermelho: 'fora' }[b[1]] : (limpar(c) || '-'); });
    linhas[limpar(cel[0])] = servicos;
  }
  if (!Object.keys(linhas).length) throw new Error('nenhum autorizador lido do portal');
  return { verificacao: verif ? verif[1] : null, colunas: colunas.slice(1), linhas };
}
function resumoNFe(servicos) {
  if (!servicos) return { status: 'desconhecido', problemas: [] };
  const problemas = []; let status = 'online';
  for (const [nome, v] of Object.entries(servicos)) {
    if (v === 'fora' || v === 'instavel') problemas.push(nome + (v === 'fora' ? ' (fora)' : ' (instável)'));
    if (v === 'fora' && /^(Autorização|Retorno Autorização)$/.test(nome)) status = 'fora';
    else if ((v === 'fora' || v === 'instavel') && status !== 'fora') status = 'instavel';
  }
  return { status, problemas };
}
async function baixarJSON(url) { return JSON.parse(await baixar(url)); }
const ufDoWorker = id => String(id || '').split('_').pop().toUpperCase();
const TS = 'https://monitor.tecnospeed.com.br/monitores?';

// ---------------- eventos / histórico ----------------
function registrar(montado, anterior, historico, autorDe) {
  const novos = [];
  for (const u of montado.ufs) for (const doc of ['nfe', 'nfce']) {
    const chave = u.uf + '|' + doc, atual = u[doc].status;
    if (atual === 'desconhecido') continue;
    const antes = anterior[chave]; anterior[chave] = atual;
    if (antes === undefined || antes === atual) continue;
    novos.push({ em: montado.agora, uf: u.uf, nome: u.nome, doc: doc === 'nfe' ? 'NF-e' : 'NFC-e', de: antes, para: atual, autorizador: autorDe(u, doc), detalhe: doc === 'nfe' ? (u.nfe.problemas || []).join(', ') || u.nfe.texto || '' : u.nfce.detalhe || '' });
  }
  return { novos, historico: novos.concat(historico).slice(0, 500) };
}

(async () => {
  let ant = {};
  if (ANTERIOR && fs.existsSync(ANTERIOR)) { try { ant = decifrar(fs.readFileSync(ANTERIOR, 'utf8')); console.log('Estado anterior carregado.'); } catch (e) { console.log('Estado anterior ilegível (chave mudou?) — começando do zero.'); } }
  const interno = ant.interno || { falhas: {}, anteriorOficial: {}, anteriorTecno: {} };
  const agora = new Date().toISOString();

  // ----- oficial -----
  let portal = null, erroPortal = null;
  try { portal = await lerPortal(); } catch (e) { erroPortal = 'Não foi possível ler o Portal Nacional da NF-e: ' + e.message; }
  const autNFCe = {};
  await Promise.all(Object.entries(NFCE).map(async ([aut, url]) => {
    const r = await testarConexao(url);
    interno.falhas[aut] = r.respondeu ? 0 : (interno.falhas[aut] || 0) + 1;
    const f = interno.falhas[aut];
    const status = !r.respondeu ? (f >= 2 ? 'fora' : 'instavel') : (r.ms > LENTO_MS ? 'instavel' : 'online');
    const detalhe = !r.respondeu && f < 2 ? r.detalhe + ' — confirmando…' : (r.respondeu && r.ms > LENTO_MS ? 'lento: ' + (r.ms / 1000).toFixed(1) + ' s' : r.detalhe);
    autNFCe[aut] = { status, ms: r.ms, detalhe, url, em: new Date().toISOString() };
  }));
  const autNFe = portal ? portal.linhas : ((ant.oficial && ant.oficial.autorizadoresNFe) || {});
  const oficial = {
    agora, cicloSeg: 10, ufs: ESTADOS.map(e => {
      const rn = resumoNFe(autNFe[e.autNFe]); const nc = autNFCe[e.autNFCe] || { status: 'desconhecido' };
      return { uf: e.uf, nome: e.nome, regiao: e.regiao,
        nfe: { status: erroPortal && !portal ? 'desconhecido' : rn.status, autorizador: e.autNFe, problemas: rn.problemas },
        nfce: { status: nc.status, autorizador: e.autNFCe, ms: nc.ms, detalhe: nc.detalhe } };
    }),
    autorizadoresNFe: autNFe, colunasNFe: portal ? portal.colunas : ((ant.oficial && ant.oficial.colunasNFe) || []), autorizadoresNFCe: autNFCe,
    fontes: { nfe: { consultadoEm: agora, ultimaVerificacaoPortal: portal ? portal.verificacao : null, erro: erroPortal, intervaloSeg: INTERVALO_SEG },
              nfce: { consultadoEm: agora, intervaloSeg: INTERVALO_SEG } },
  };
  const rOf = registrar(oficial, interno.anteriorOficial, ant.historicoOficial || [], (u, d) => u[d].autorizador);

  // ----- Tecnospeed -----
  const leitura = { nfe: {}, nfce: {} }; const erros = {};
  for (const doc of ['nfe', 'nfce']) {
    try {
      const lista = await baixarJSON(TS + 'stateStatus=true&doc=' + doc + '&worker_id=sefaz_' + doc + '_envio_SP');
      leitura[doc].niveis = Object.fromEntries(lista.map(it => [ufDoWorker(it.id_worker), parseFloat(it.status)]));
    } catch (e) { erros[doc] = 'Não foi possível ler a Tecnospeed (' + doc.toUpperCase() + '): ' + e.message; leitura[doc].niveis = {}; }
    try { leitura[doc].erros24 = (await baixarJSON(TS + 'erros24=true&doc=' + doc + '&worker_id=sefaz_' + doc + '_envio_SP')).map(x => ufDoWorker(x.id_worker)); } catch { leitura[doc].erros24 = []; }
    try { leitura[doc].contingencia = (await baixarJSON(TS + 'borderContingencia=true&doc=' + doc)).map(x => String(x.uf || '').toUpperCase()).filter(Boolean); } catch { leitura[doc].contingencia = []; }
  }
  const avaliar = (doc, uf) => {
    const media = leitura[doc].niveis[uf];
    if (media == null || isNaN(media)) return { status: 'desconhecido', nivel: null, media: null, texto: 'Sem leitura' };
    const nivel = Math.min(5, Math.max(1, Math.floor(media)));
    return { status: NIVEL_TS[nivel].status, nivel, media, texto: NIVEL_TS[nivel].texto };
  };
  const tecno = {
    agora, cicloSeg: 10, fonte: 'tecnospeed', ufs: ESTADOS.map(e => {
      const a = avaliar('nfe', e.uf), b = avaliar('nfce', e.uf);
      const extra = doc => [leitura[doc].contingencia.includes(e.uf) ? 'em contingência' : '', leitura[doc].erros24.includes(e.uf) ? 'teve erro nas últimas 24 h' : ''].filter(Boolean);
      return { uf: e.uf, nome: e.nome, regiao: e.regiao,
        nfe: { status: a.status, autorizador: 'Tecnospeed', nivel: a.nivel, media: a.media, texto: a.texto, problemas: (a.status === 'online' || a.status === 'desconhecido' ? [] : [a.texto]).concat(extra('nfe')), extras: extra('nfe') },
        nfce: { status: b.status, autorizador: 'Tecnospeed', nivel: b.nivel, media: b.media, texto: b.texto, detalhe: [b.texto].concat(extra('nfce')).join(' · '), extras: extra('nfce') } };
    }),
    fontes: { nfe: { consultadoEm: agora, erro: erros.nfe || null, intervaloSeg: INTERVALO_SEG }, nfce: { consultadoEm: agora, erro: erros.nfce || null, intervaloSeg: INTERVALO_SEG } },
  };
  const rTs = registrar(tecno, interno.anteriorTecno, ant.historicoTecno || [], () => 'Tecnospeed');

  // ----- avisos no Discord -----
  interno.discord = await discord.avisar({
    webhook: process.env.DISCORD_WEBHOOK, teste: process.env.TESTE_DISCORD === 'true', oficial, tecno, memoria: interno.discord, agora,
    // servidores NFC-e com a primeira falha: espera 20 s e testa de novo; devolve os que voltaram a responder
    retestar: async () => {
      const suspeitos = Object.keys(autNFCe).filter(a => autNFCe[a].status === 'instavel');
      if (!suspeitos.length) return new Set();
      await new Promise(ok => setTimeout(ok, 20000));
      const r = await Promise.all(suspeitos.map(async a => [a, await testarConexao(NFCE[a])]));
      return new Set(r.filter(([, t]) => t.respondeu && t.ms <= LENTO_MS).map(([a]) => a));
    },
  });

  fs.mkdirSync(SAIDA, { recursive: true });
  fs.writeFileSync(path.join(SAIDA, 'status.enc'), cifrar({ oficial, tecnospeed: tecno, historicoOficial: rOf.historico, historicoTecno: rTs.historico, interno }));

  // resumo no log do GitHub (sem dados sensíveis)
  const ruins = (s, d) => s.ufs.filter(u => u[d].status !== 'online').map(u => u.uf + '=' + u[d].status).join(' ') || 'todos online';
  console.log('Portal NF-e: ' + (erroPortal || 'ok (' + (portal.verificacao || '?') + ')'));
  console.log('NFC-e: ' + Object.entries(autNFCe).map(([a, r]) => a + '=' + r.status + '(' + r.detalhe + ')').join(' | '));
  console.log('Oficial  NF-e: ' + ruins(oficial, 'nfe') + ' · NFC-e: ' + ruins(oficial, 'nfce'));
  console.log('Tecnospeed NF-e: ' + (erros.nfe || ruins(tecno, 'nfe')) + ' · NFC-e: ' + (erros.nfce || ruins(tecno, 'nfce')));
  console.log('Eventos novos: ' + (rOf.novos.length + rTs.novos.length));
})().catch(e => { console.error(e); process.exit(1); });
