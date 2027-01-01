import * as pagefind from "./pagefind/pagefind.js";

const DOCUMENTS_PER_LOAD = 15;
const PAGES_PER_DOCUMENT = 3;
const q = document.getElementById("q");
const count = document.getElementById("count");
const results = document.getElementById("results");
const more = document.getElementById("more");

const [documents, labels, requests] = await Promise.all(["documents.json", "pages.json", "requests.json"].map(async name => {
  const response = await fetch(name);
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  return response.json();
}));
const byId = Object.fromEntries(documents.map(d => [d.id, d]));
const agencies = [...new Set(documents.map(d => d.agency))];
const subcommittees = [...new Set(documents.map(d => d.subcommittee))].sort();
const types = [...new Set(documents.map(d => d.type))].sort();

const asked = new URLSearchParams(location.search);
q.value = asked.get("q") || "";
let agency = asked.get("agency") || "";
let subcommittee = asked.get("subcommittee") || "";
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

// Does a document pass the filters? Each list of filters counts what the other two let through, so skip names its own.
function passes(doc, skip) {
  return (skip === "agency" || !agency || doc.agency === agency)
    && (skip === "subcommittee" || !subcommittee || doc.subcommittee === subcommittee)
    && (skip === "type" || !type || doc.type === type);
}

// docs has one entry for each document when browsing and one for each matching page in a search.
// Bars only for a search: the number of documents an agency splits its justification into means little.
function drawFilters(docs, bars) {
  const counts = name => tally(docs.filter(d => passes(d, name)).map(d => d[name]));
  const inAgency = counts("agency");
  const widest = bars ? Math.max(0, ...Object.values(inAgency)) : 0;
  const order = bars ? [...agencies].sort((a, b) => (inAgency[b] || 0) - (inAgency[a] || 0)) : agencies;
  document.getElementById("agencies").replaceChildren(
    ...order.map(name => filterButton(name, inAgency[name] || 0, widest, name === agency, value => { agency = value; })));
  const inSubcommittee = counts("subcommittee");
  document.getElementById("subcommittees").replaceChildren(
    ...subcommittees.map(name => filterButton(name, inSubcommittee[name] || 0, 0, name === subcommittee, value => { subcommittee = value; })));
  const ofType = counts("type");
  document.getElementById("types").replaceChildren(
    ...types.map(name => filterButton(name, ofType[name] || 0, 0, name === type, value => { type = value; })));
}

function signed(number, text) {
  return `${number < 0 ? "\u2212" : "+"}${text}`;
}

// Base discretionary funding for each agency shown: FY 2026, the FY 2027 request and the change.
function requestTable(names) {
  const rows = requests.filter(r => names.includes(r.agency)).sort((a, b) => a.percent - b.percent);
  const widest = Math.max(...requests.map(r => Math.abs(r.percent)));
  const table = element("table", "");
  const caption = element("caption", "Base discretionary funding, billions · ");
  caption.append(element("a", "Table S\u20133", { href: "https://www.whitehouse.gov/wp-content/uploads/2026/04/budget_fy2027.pdf#page=83" }));
  const head = element("tr", "");
  for (const name of ["Agency", "FY 2026 enacted", "FY 2027 request", "Change"]) head.append(element("th", name, { scope: "col" }));
  table.append(caption, head);
  for (const r of rows) {
    const row = element("tr", "");
    const name = element("th", r.agency, { scope: "row" });
    if (r.note) name.append(element("small", r.note));
    const change = element("td", "", { class: "change" });
    const track = element("span", "", { class: "track" });
    const wide = 50 * Math.abs(r.percent) / widest;
    track.append(element("span", "", { class: "bar", style: `width:${wide}%;left:${r.percent < 0 ? 50 - wide : 50}%` }));
    change.append(element("span", `${signed(r.dollar, `$${Math.abs(r.dollar).toFixed(1)}`)} (${signed(r.percent, `${Math.abs(r.percent).toFixed(1)}%`)})`), track);
    row.append(name, element("td", `$${r.enacted_2026.toFixed(1)}`), element("td", `$${r.request_2027.toFixed(1)}`), change);
    table.append(row);
  }
  return table;
}

function browse() {
  const chosen = documents.filter(d => passes(d));
  drawFilters(documents, false);
  const names = agencies.filter(name => chosen.some(d => d.agency === name));
  const sections = names.map(name => {
    const box = element("section", "");
    const list = element("ul", "", { class: "names" });
    for (const doc of chosen.filter(d => d.agency === name)) {
      const item = element("li", "");
      item.append(element("a", doc.title, { href: doc.url }), element("span", ` ${doc.pages.toLocaleString()}\u00a0${doc.pages === 1 ? "p." : "pp."}`, { class: "number" }));
      list.append(item);
    }
    box.append(element("h2", name), list);
    return box;
  });
  count.textContent = plural(chosen.length, "document");
  // The table is for whole agencies, so a subcommittee or type that takes only part of one hides it.
  results.replaceChildren(...(subcommittee || type || !names.length ? [] : [requestTable(names)]), ...sections);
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
  const address = new URLSearchParams(Object.entries({ q: query, agency, subcommittee, type }).filter(([, value]) => value)).toString();
  history.replaceState(null, "", address ? `?${address}` : location.pathname);
  if (!query) return browse();
  const found = (await pagesWithEvery(query)).map(hit => ({ hit, doc: byId[labels[hit.id][0]] }));
  if (mine !== turn) return;
  const chosen = found.filter(({ doc }) => passes(doc));
  const perDocument = new Map();
  for (const { hit, doc } of chosen) perDocument.set(doc, [...(perDocument.get(doc) || []), hit]);
  groups = [...perDocument].map(([doc, hits]) => ({ doc, hits })).sort((a, b) => b.hits.length - a.hits.length);
  drawFilters(found.map(({ doc }) => doc), true);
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
