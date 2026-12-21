# Monitor SEFAZ · BeeFood

Painel interno do suporte BeeFood: mostra quais estados estão com NF-e e NFC-e da SEFAZ fora do ar
ou instáveis.

- `coletor/coletar.js`: roda no GitHub Actions a cada ~15 min. Lê a página pública de disponibilidade
  do Portal Nacional da NF-e, testa a conexão com os servidores de NFC-e e lê o monitor público da Tecnospeed.
- Os dados são gravados **criptografados** (AES-256-GCM) no ramo `dados`. Sem a chave de acesso, o site
  mostra apenas "Acesso restrito".
- `site/`: página publicada no GitHub Pages.
