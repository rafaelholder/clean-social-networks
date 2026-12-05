// LinkedIn content script (linkedin/content.js) in fake LinkedIn pages.
// Structures follow LinkedIn's markup as observed in late 2026; all names
// and texts are synthetic.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadContentScript, wait } = require('./helpers');

const SCRIPT = 'linkedin/content.js';
const CSS = 'linkedin/content.css';

const FEED = `
<header id="global-nav"><input id="navsearch" placeholder="Pesquisar"><nav><ul>
  <li id="nav-home"><a href="/feed/"><span>Início</span></a></li>
  <li id="nav-jobs"><a href="/jobs/"><span>Vagas</span></a></li>
  <li id="nav-business"><button><svg></svg><span>Para negócios</span></button></li>
  <li id="nav-prem"><a href="/premium/products/" id="navprem">Volte a experimentar o Premium</a></li>
</ul></nav></header>
<div class="scaffold">
 <aside class="left">
  <div class="artdeco-card" id="profile">
    <div><h3>Pessoa Exemplo</h3><p>Dev de exemplo</p><p>Cidade</p></div>
    <div class="wrapper-premium"><div id="premcard">
      <p>Faça cerca de 14 vezes mais conexões com Premium</p>
      <a href="/premium/products/?x=1"><span class="icon"></span><span>Volte a experimentar durante 1 mês por apenas R$&nbsp;0</span></a>
    </div></div>
    <div><a href="/mynetwork/">Conexões</a><span>Amplie sua rede</span></div>
    <div id="up2"><p id="up2-head">Destaque seu perfil para os recrutadores com vagas personalizadas para você</p><a href="/premium/products/?y=2" id="up2-cta">Volte a experimentar o Premium</a></div>
  </div>
 </aside>
 <main>
  <div data-id="urn:li:activity:1" id="post1"><h2>LinkedIn Notícias</h2><p>1.000 leitores</p><p>Experimente o Premium grátis por 1 mês</p></div>
  <div id="feedwrap"><div id="sponsored"><div><span>Promovido</span></div><p>Conheça nosso produto novo para equipes de engenharia</p><a href="/x">Saiba mais</a></div></div>
 </main>
 <aside class="right">
  <div><div><section id="newscard"><div><h2><span>LinkedIn Notícias</span></h2><button>i</button></div>
    <h3>Assuntos em alta</h3><ul><li><a>Manchete de exemplo</a><span>Há 9 h • 725 leitores</span></li></ul>
    <button>Exibir mais notícias</button></section></div></div>
  <div class="ad" id="plain-iframe"><iframe></iframe></div>
  <div id="gameswrap"><section id="gamescard"><h2>Jogos de hoje</h2>
    <ul><li><a>Zip 620</a><span>35 conexões jogaram</span></li><li><a>Tango 781</a></li></ul>
    <button>Exibir mais</button></section></div>
  <div id="adwrap"><div id="adcard"><div class="banner"><img src="x.png"><div><span>Promovido</span><button>...</button></div></div><p>Confira as vagas na <strong>Empresa Exemplo</strong> que combinam com suas competências</p><a href="/jobs/">Visualizar vagas</a></div></div>
  <section id="frame-ad"><iframe id="ifr" src="https://www.linkedin.com/tscp-serving/dtag?sz=300x250" title="Anúncio"></iframe></section>
  <div id="anuncio-card"><div><span>Anúncio</span><button>...</button></div><p>Aqui está um teste gratuito de 1 mês do LinkedIn Premium</p><p>Aumente suas chances de contratação</p><a href="/premium/products/?z=1">Experimente grátis</a></div>
  <footer id="foot">Sobre Acessibilidade Central de Ajuda</footer>
 </aside>
</div>`;

const badge = '<svg id="premium-badge-v2-xsmall" role="img" aria-label="Premium"><path d="M0 0"></path></svg>';
const carousel = (id, title, cards) =>
  `<div data-display-contents="true" id="${id}-wrap"><section id="${id}"><div><div>
    <div><div>${badge}<p>${title}</p></div><div><button aria-label="Voltar"></button><button aria-label="Avançar"></button><button aria-label="Fechar"></button></div></div>
    <ul>${cards}</ul></div></div></section></div>`;
const linkCard = (name, sub, action) =>
  `<li><div><img src="p.png"><div><span>${name}</span><span>${sub}</span></div></div><a href="/mynetwork/grow/">${action}</a></li>`;
const btnCard = (name, sub, action) =>
  `<li><div><img src="p.png"><div><span>${name}</span><span>${sub}</span></div></div><button>${action}</button></li>`;

const MYNETWORK = `
<header id="global-nav"><nav><ul><li><a href="/mynetwork/">Minha rede</a></li></ul></nav></header>
<main>
  <section id="invites"><h2>Convites</h2><ul>${btnCard('Pessoa A', 'Engenheira', 'Aceitar')}${btnCard('Pessoa B', 'Analista', 'Aceitar')}</ul><button>Ver tudo</button></section>
  <section id="games"><div><h2>Relaxe com um joguinho \u{1F60C}</h2><button></button><button></button></div>
    <ul><li><span>Zip</span> 624<span>34 conexões jogaram</span><button>Jogar</button></li>
        <li><span>Patches</span> 259<span>19 conexões jogaram</span><button>Jogar</button></li></ul></section>
  ${carousel('hiring', 'Pessoas que estão contratando para seu cargo',
    linkCard('Usuário do LinkedIn', 'Recrutamento', 'Ver perfil') + linkCard('Usuário do LinkedIn', 'Diretoria', 'Ver perfil') +
    '<li><p>Acesse tudo com Premium</p><a href="/premium/products/?x=1">Experimente Premium novamente por R$ 0</a></li>')}
  ${carousel('services', 'Pessoas interessadas em serviços como o seu',
    linkCard('Desenvolvimento web', 'Solicitação enviada há 2 d', 'Ver solicitação') + linkCard('Consultoria de TI', 'Solicitação enviada há 6 d', 'Ver solicitação'))}
  <section id="suggest"><h2>Pessoas que talvez você conheça</h2><ul>
    <li id="prem-person"><a href="/in/exemplo/"><span>Pessoa E<span role="img" aria-label="Premium"><svg id="inbug-fill-small" aria-hidden="true"></svg></span></span><span>Dev</span></a><button>Conectar</button></li>
    ${btnCard('Pessoa C', 'Dev', 'Conectar')}</ul></section>
</main>`;

const feed = (stored) => loadContentScript({ script: SCRIPT, css: CSS, url: 'https://www.linkedin.com/feed/', html: FEED, stored });
const mynetwork = (url = 'https://www.linkedin.com/mynetwork/grow/') =>
  loadContentScript({ script: SCRIPT, css: CSS, url, html: MYNETWORK });
const settle = () => wait(60);

// --- Feed -------------------------------------------------------------------

test('Feed: side modules are hidden (news, games, Premium card and headline, ads)', async () => {
  const p = feed();
  await settle();
  for (const sel of ['#newscard', '#gamescard', '#premcard', '#up2-head', '#up2-cta', '#adcard', '#ifr', '#anuncio-card']) {
    assert.equal(p.shown(sel), false, `${sel} still shown`);
  }
});

test('Feed: top bar Premium link and For Business menu are hidden, the rest stays', async () => {
  const p = feed();
  await settle();
  assert.equal(p.shown('#navprem'), false);
  assert.equal(p.shown('#nav-business'), false);
  for (const sel of ['#nav-home', '#nav-jobs', '#navsearch']) assert.equal(p.shown(sel), true, sel);
});

test('Feed: posts, sponsored feed posts, profile and footer are never touched', async () => {
  const p = feed();
  await settle();
  for (const sel of ['#post1', '#sponsored', '#profile > div:first-child', '#foot', '#plain-iframe']) {
    assert.equal(p.shown(sel), true, `${sel} was hidden`);
  }
  assert.equal(p.document.querySelector('main [data-csn-li]'), null);
});

test('Feed: each switch brings its block back', async () => {
  const p = feed();
  await settle();
  p.change({ li_news: false, li_games: false, li_navpremium: false });
  assert.equal(p.shown('#newscard'), true);
  assert.equal(p.shown('#gamescard'), true);
  assert.equal(p.shown('#navprem'), true);
  assert.equal(p.shown('#nav-business'), false, 'For Business switch is still on');
});

test('Feed: saved switches are respected on load', async () => {
  const p = feed({ li_ads: false });
  await settle();
  assert.equal(p.shown('#adcard'), true);
  assert.equal(p.shown('#newscard'), false);
});

test('Feed: the popup gets per-block counts', async () => {
  const p = feed();
  await settle();
  const r = await p.ask({ type: 'csn-li-status' });
  assert.equal(r.counts.news, 1);
  assert.equal(r.counts.games, 1);
  assert.equal(r.counts.navpremium, 1);
  assert.equal(r.counts.business, 1);
  assert.equal(r.counts.ads, 3);
});

test('Feed: a reused node with new content is unmarked', async () => {
  const p = feed();
  await settle();
  p.document.getElementById('gamescard').innerHTML = '<h2>Outro assunto</h2><p>texto qualquer</p>';
  p.hooks.scan();
  assert.equal(p.document.getElementById('gameswrap').hasAttribute('data-csn-li'), false);
});

test('Feed: a module rendered later (SPA) is caught', async () => {
  const p = feed();
  await settle();
  const div = p.document.createElement('div');
  div.innerHTML = '<div id="news2"><h2>LinkedIn News</h2><p>Top stories</p><span>2h ago • 400 readers</span><a>Show more</a></div>';
  p.document.querySelector('aside.right').prepend(div);
  await wait(400);
  assert.equal(p.shown('#news2'), false);
});

// --- My Network -------------------------------------------------------------

test('My Network: games carousel with an emoji in the title is hidden', async () => {
  const p = mynetwork();
  await settle();
  assert.equal(p.shown('#games'), false);
});

test('My Network: Premium carousels are found by their badge and hidden', async () => {
  const p = mynetwork();
  await settle();
  assert.equal(p.shown('#hiring'), false);
  assert.equal(p.shown('#services'), false);
  assert.equal(p.document.getElementById('hiring-wrap').getAttribute('data-csn-li'), 'mnpremium');
});

test('My Network: invitations, suggestions and people with a Premium seal stay', async () => {
  const p = mynetwork();
  await settle();
  for (const sel of ['#invites', '#suggest', '#prem-person', '#global-nav']) assert.equal(p.shown(sel), true, sel);
});

test('My Network: the badge rule does not act outside My Network', async () => {
  const p = mynetwork('https://www.linkedin.com/in/exemplo/');
  await settle();
  assert.equal(p.shown('#services'), true);
});
