// Monitor SEFAZ — BeeFood · avisos de instabilidade no Discord (canal -sefaz-)
// O endereço do webhook fica SÓ no segredo DISCORD_WEBHOOK do repositório (nunca no código nem no log).
// Regras para não encher o canal:
//  - uma mensagem por coleta, com os estados agrupados;
//  - NFC-e que falhou uma vez é testada de novo na hora; só avisa se falhar outra vez;
//  - lentidão leve na Tecnospeed (nível 2, até 5 s) não gera aviso;
//  - o mesmo estado/documento só é avisado de novo se piorar, ou se cair outra vez depois do aviso de volta;
//  - se o mesmo servidor continuar com problema em 2 coletas seguidas, marca @here (uma vez por queda);
//  - "voltou ao normal" só sai depois de 2 coletas normais seguidas (~15 min), para não anunciar volta falsa.
// Bolinhas: 🟡 lentidão/instável · 🔴 caiu (fora do ar) · 🟢 tudo certo
'use strict';
const SITE = 'https://sefazbeefood.github.io/';
const VALIDADE_MS = 120 * 60000;
const NORMAIS = 2;
const SEGUIDAS_HERE = 2;
const PESO = { instavel: 1, fora: 2 };

// junta as duas fontes: 'SP|nfe' -> { status, motivo, fontes } com problema, ou { normal: true, fontes lidas };
// sem leitura ou com lentidão leve = não entra (nem problema, nem volta ao normal)
function situacao(oficial, tecno, naoConfirmados) {
  const r = {};
  const ts = Object.fromEntries(tecno.ufs.map(u => [u.uf, u]));
  for (const u of oficial.ufs) for (const doc of ['nfe', 'nfce']) {
    const o = u[doc], t = ts[u.uf][doc], achados = [], lidas = [];
    if (o.status === 'online' || (doc === 'nfce' && naoConfirmados.has(o.autorizador))) lidas.push('oficial');
    else if (PESO[o.status]) {
      const det = doc === 'nfe' ? (o.problemas || []).join(', ') : String(o.detalhe || '').replace(' — confirmando…', '');
      achados.push({ fonte: 'oficial', status: o.status, motivo: 'Servidor ' + o.autorizador + (det ? ': ' + det : '') });
    }
    if (t.status === 'online') lidas.push('tecnospeed');
    else if (PESO[t.status] && t.nivel >= 3) achados.push({ fonte: 'tecnospeed', status: t.status, motivo: 'Tecnospeed: ' + t.texto });
    const lentoLeve = PESO[t.status] && t.nivel < 3;
    if (achados.length) {
      const status = achados.some(a => a.status === 'fora') ? 'fora' : 'instavel';
      r[u.uf + '|' + doc] = { uf: u.uf, doc, status, motivo: achados.map(a => a.motivo).join(' · '), fontes: achados.map(a => a.fonte) };
    } else if (lidas.length && !lentoLeve) r[u.uf + '|' + doc] = { uf: u.uf, doc, normal: true, fontes: lidas };
  }
  return r;
}

// compara com o que já foi avisado; devolve os avisos novos, os que voltaram ao normal e a memória atualizada
function decidir(atual, memoria, agoraMs) {
  const mem = { ...memoria }, novos = [], voltaram = [], persistem = [];
  for (const [chave, p] of Object.entries(atual)) {
    const antes = mem[chave];
    if (p.normal) {
      // só conta como normal se a fonte que acusou o problema foi lida de novo
      if (!antes || !(antes.fontes || []).every(f => p.fontes.includes(f))) continue;
      const normais = (antes.normais || 0) + 1;
      if (normais >= NORMAIS) { voltaram.push(p); delete mem[chave]; } else mem[chave] = { ...antes, normais, seguidas: 0 };
      continue;
    }
    const vale = antes && agoraMs - antes.visto < VALIDADE_MS; // sem leituras por muito tempo: avisa de novo
    const fontes = [...new Set([...((antes && antes.fontes) || []), ...p.fontes])];
    const avisa = !vale || PESO[p.status] > PESO[antes.status];
    const seguidas = vale ? (antes.seguidas ?? 1) + 1 : 1;
    let chamou = !!(vale && antes.chamou);
    if (seguidas >= SEGUIDAS_HERE && !chamou) { persistem.push(p); chamou = true; } // continua instável: chama a equipe
    else if (avisa) novos.push(p);
    mem[chave] = { status: avisa ? p.status : antes.status, visto: agoraMs, fontes, seguidas, chamou };
  }
  return { novos, voltaram, persistem, memoria: mem };
}

function mensagem(novos, agora, continua) {
  const grupos = new Map();
  for (const p of novos) {
    const k = [p.status, p.doc, p.motivo].join('|');
    if (!grupos.has(k)) grupos.set(k, { ...p, ufs: [] });
    grupos.get(k).ufs.push(p.uf);
  }
  const fora = novos.some(p => p.status === 'fora');
  let linhas = [...grupos.values()].sort((a, b) => PESO[b.status] - PESO[a.status]).map(g =>
    (g.status === 'fora' ? '🔴 ' : '🟡 ') + '**' + (g.doc === 'nfe' ? 'NF-e' : 'NFC-e') + (g.status === 'fora' ? ' fora do ar' : ' lenta/instável') +
    ':** ' + g.ufs.join(', ') + '\n' + g.motivo).join('\n\n');
  if (linhas.length > 3500) linhas = linhas.slice(0, 3500) + '…';
  const titulo = continua ? (fora ? '🔴 SEFAZ continua fora do ar' : '🟡 SEFAZ continua lenta/instável') : (fora ? '🔴 SEFAZ fora do ar' : '🟡 SEFAZ lenta/instável');
  return corpo(titulo, linhas, fora ? 0xd62828 : 0xffc107, agora);
}
function mensagemVolta(voltaram, agora) {
  const linhas = [['nfe', 'NF-e'], ['nfce', 'NFC-e']].map(([doc, nome]) => {
    const ufs = voltaram.filter(p => p.doc === doc).map(p => p.uf);
    return ufs.length ? '🟢 **' + nome + ' funcionando:** ' + ufs.join(', ') : '';
  }).filter(Boolean).join('\n');
  return corpo('🟢 SEFAZ voltou ao normal', linhas, 0x2e9e4f, agora);
}
function corpo(titulo, texto, cor, agora) {
  return {
    username: 'SEFAZ BEEFOOD', allowed_mentions: { parse: [] },
    embeds: [{ title: titulo, url: SITE, color: cor, timestamp: agora,
      description: texto + '\n\n🔗 **[Abrir o Monitor SEFAZ](' + SITE + ')**\n' + SITE }],
  };
}

async function enviar(webhook, msg) {
  if (!/^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/.test(webhook)) throw new Error('o segredo DISCORD_WEBHOOK não é um endereço de webhook do Discord');
  for (let i = 0; i < 2; i++) {
    let r;
    try {
      r = await fetch(webhook + '?wait=true', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(msg), signal: AbortSignal.timeout(15000) });
    } catch { throw new Error('sem conexão com o Discord'); } // sem detalhes: o erro poderia conter o endereço
    if (r.ok) return;
    if (r.status !== 429 || i) throw new Error('o Discord respondeu HTTP ' + r.status);
    const espera = Number(r.headers.get('retry-after')) || 5;
    await new Promise(ok => setTimeout(ok, Math.min(espera, 30) * 1000));
  }
}

// Nunca derruba a coleta. Se o envio falhar, a memória não muda e a próxima coleta tenta de novo.
async function avisar({ webhook, teste, oficial, tecno, memoria, retestar, agora, envio = enviar }) {
  webhook = String(webhook || '').trim(); memoria = memoria || {};
  if (!webhook) { console.log('Discord: segredo DISCORD_WEBHOOK não configurado, nenhum aviso enviado.'); return memoria; }
  try {
    if (teste) {
      await envio(webhook, corpo('🟢 Teste do aviso SEFAZ', 'Os avisos de instabilidade da SEFAZ vão chegar neste canal.', 0x2e9e4f, agora));
      console.log('Discord: mensagem de teste enviada.');
    }
    const naoConfirmados = await retestar();
    const { novos, voltaram, persistem, memoria: nova } = decidir(situacao(oficial, tecno, naoConfirmados), memoria, Date.parse(agora));
    const partes = [];
    if (persistem.length) {
      const m = mensagem(persistem, agora, true);
      partes.push({ ...m, content: '@here ' + m.embeds[0].title, allowed_mentions: { parse: ['everyone'] } }); // "everyone" é o que libera o @here na API
    }
    if (novos.length) partes.push(mensagem(novos, agora));
    if (voltaram.length) partes.push(mensagemVolta(voltaram, agora));
    // tudo em uma única mensagem: ou vai inteiro, ou a próxima coleta tenta de novo
    if (partes.length) await envio(webhook, { ...partes[0], embeds: partes.flatMap(m => m.embeds) });
    if (persistem.length) console.log('Discord: @here enviado, continua com problema (' + persistem.map(p => p.uf + ' ' + p.doc).join(', ') + ').');
    if (voltaram.length) console.log('Discord: aviso de volta ao normal enviado (' + voltaram.map(p => p.uf + ' ' + p.doc).join(', ') + ').');
    console.log('Discord: ' + (novos.length ? 'aviso enviado (' + novos.map(p => p.uf + ' ' + p.doc).join(', ') + ').' : 'nada novo para avisar.'));
    return nova;
  } catch (e) { console.log('Discord: aviso NÃO enviado: ' + e.message); return memoria; }
}
module.exports = { avisar, situacao, decidir, mensagem, enviar };
