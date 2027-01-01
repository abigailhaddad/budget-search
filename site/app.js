import * as pagefind from "./pagefind/pagefind.js";

const DOCUMENTS_PER_LOAD = 15;
const PAGES_PER_DOCUMENT = 3;
const q = document.getElementById("q");
const count = document.getElementById("count");
const results = document.getElementById("results");
const more = document.getElementById("more");

const [documents, labels] = await Promise.all(["documents.json", "pages.json"].map(async name => {
  const response = await fetch(name);
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  return response.json();
}));
const byId = Object.fromEntries(documents.map(d => [d.id, d]));
const agencies = [...new Set(documents.map(d => d.agency))];
const types = [...new Set(documents.map(d => d.type))].sort();

const asked = new URLSearchParams(location.search);
q.value = asked.get("q") || "";
let agency = asked.get("agency") || "";
let type = asked.get("type") || "";
let groups = [];  // the current search: one { doc, hits } for each document, most pages first
let turn = 0;     // a slow earlier search must not overwrite a later one

function element(tag, text, attributes = {}) {
  const node = document.createElement(tag);
  node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function plural(number, word) {
  return `${number.toLocaleString()} ${word}${number === 1 ? "" : "s"}`;
}

function tally(names) {
  const counts = {};
  for (const name of names) counts[name] = (counts[name] || 0) + 1;
  return counts;
}

function filterButton(name, number, widest, pressed, choose) {
  const button = element("button", "", { type: "button", class: number ? "filter" : "filter none", "aria-pressed": pressed });
  button.append(element("span", name), element("span", number.toLocaleString(), { class: "number" }));
  if (widest && number) button.append(element("span", "", { class: "bar", style: `width:${Math.max(1, 100 * number / widest)}%` }));
  button.addEventListener("click", () => { choose(pressed ? "" : name); update(); });
  return button;
}

// Bars only for a search: the number of documents an agency splits its justification into means little.
function drawFilters(agencyCounts, typeCounts, bars) {
  const widest = bars ? Math.max(0, ...Object.values(agencyCounts)) : 0;
  const order = bars ? [...agencies].sort((a, b) => (agencyCounts[b] || 0) - (agencyCounts[a] || 0)) : agencies;
  document.getElementById("agencies").replaceChildren(
    ...order.map(name => filterButton(name, agencyCounts[name] || 0, widest, name === agency, value => { agency = value; })));
  document.getElementById("types").replaceChildren(
    ...types.map(name => filterButton(name, typeCounts[name] || 0, 0, name === type, value => { type = value; })));
}

function browse() {
  const inAgency = documents.filter(d => !agency || d.agency === agency);
  const ofType = documents.filter(d => !type || d.type === type);
  const chosen = inAgency.filter(d => !type || d.type === type);
  drawFilters(tally(ofType.map(d => d.agency)), tally(inAgency.map(d => d.type)), false);
  count.textContent = plural(chosen.length, "document");
  results.replaceChildren(...agencies.filter(name => chosen.some(d => d.agency === name)).map(name => {
    const box = element("section", "");
    const list = element("ul", "", { class: "names" });
    for (const doc of chosen.filter(d => d.agency === name)) {
      const item = element("li", "");
      item.append(element("a", doc.title, { href: doc.url }), element("span", ` ${doc.pages.toLocaleString()}\u00a0${doc.pages === 1 ? "p." : "pp."}`, { class: "number" }));
      list.append(item);
    }
    box.append(element("h2", name), list);
    return box;
  }));
  more.hidden = true;
}

// Pagefind also matches longer words that start the same way, so WIC finds Wichita, and a word found nowhere still
// returns something. A quoted search does not, so each word or phrase is searched in quotes and a page must have them all.
async function pagesWithEvery(query) {
  const terms = query.match(/"[^"]+"|[^\s"]+/g) || [];
  const sets = await Promise.all(terms.map(term => pagefind.search(`"${term.replaceAll('"', "")}"`)));
  const ranked = terms.length === 1 ? sets[0] : await pagefind.search(query.replaceAll('"', ""));
  const ids = sets.map(set => new Set(set.results.map(hit => hit.id)));
  return ranked.results.filter(hit => ids.every(set => set.has(hit.id)));
}

async function addPages(box, doc, hits) {
  const pages = await Promise.all(hits.map(hit => hit.data()));
  for (const { meta, excerpt } of pages) {
    const row = element("div", "", { class: "hit" });
    const words = element("span", "");
    words.innerHTML = excerpt;  // Pagefind escapes the page's text and adds only <mark>
    row.append(element("a", `p. ${meta.page}`, { href: `${doc.url}#page=${meta.page}` }), words);
    box.append(row);
  }
}

async function card({ doc, hits }) {
  const box = element("article", "");
  const heading = element("h2", "");
  heading.append(element("a", doc.title, { href: doc.url }), element("span", plural(hits.length, "page"), { class: "number" }));
  const where = element("p", `${doc.agency} · `, { class: "where" });
  where.append(element("a", "saved copy", { href: doc.saved, "aria-label": `Saved copy of ${doc.title}` }));
  const rows = element("div", "");
  box.append(heading, where, rows);
  await addPages(rows, doc, hits.slice(0, PAGES_PER_DOCUMENT));
  if (hits.length > PAGES_PER_DOCUMENT) {
    const rest = element("button", `${hits.length - PAGES_PER_DOCUMENT} more`, { type: "button", class: "rest" });
    rest.addEventListener("click", async () => { rest.disabled = true; await addPages(rows, doc, hits.slice(PAGES_PER_DOCUMENT)); rest.remove(); });
    box.append(rest);
  }
  return box;
}

async function showMore() {
  const mine = turn;
  const shown = results.childElementCount;
  const cards = await Promise.all(groups.slice(shown, shown + DOCUMENTS_PER_LOAD).map(card));
  if (mine !== turn) return;
  results.append(...cards);
  more.hidden = results.childElementCount >= groups.length;
}

async function update() {
  const mine = ++turn;
  const query = q.value.trim();
  const address = new URLSearchParams(Object.entries({ q: query, agency, type }).filter(([, value]) => value)).toString();
  history.replaceState(null, "", address ? `?${address}` : location.pathname);
  if (!query) return browse();
  const found = (await pagesWithEvery(query)).map(hit => ({ hit, doc: byId[labels[hit.id][0]] }));
  if (mine !== turn) return;
  const inAgency = found.filter(({ doc }) => !agency || doc.agency === agency);
  const ofType = found.filter(({ doc }) => !type || doc.type === type);
  const chosen = inAgency.filter(({ doc }) => !type || doc.type === type);
  const perDocument = new Map();
  for (const { hit, doc } of chosen) perDocument.set(doc, [...(perDocument.get(doc) || []), hit]);
  groups = [...perDocument].map(([doc, hits]) => ({ doc, hits })).sort((a, b) => b.hits.length - a.hits.length);
  drawFilters(tally(ofType.map(({ doc }) => doc.agency)), tally(inAgency.map(({ doc }) => doc.type)), true);
  count.textContent = `${plural(chosen.length, "page")} in ${plural(groups.length, "document")}`;
  results.replaceChildren();
  more.hidden = true;
  await showMore();
}

await pagefind.options({ excerptLength: 34 });
let typing;
q.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(update, 250); });
more.addEventListener("click", showMore);
document.getElementById("form").addEventListener("submit", event => { event.preventDefault(); clearTimeout(typing); update(); });
await update();
