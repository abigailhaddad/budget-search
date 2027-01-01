import * as pagefind from "./pagefind/pagefind.js";

const PER_LOAD = 20;
const q = document.getElementById("q");
const agency = document.getElementById("agency");
const type = document.getElementById("type");
const count = document.getElementById("count");
const results = document.getElementById("results");
const more = document.getElementById("more");

const response = await fetch("documents.json");
if (!response.ok) throw new Error(`documents.json answered ${response.status}`);
const documents = await response.json();
const byId = Object.fromEntries(documents.map(d => [d.id, d]));
let hits = [];   // the current search's pages, best first
let shown = 0;
let labels;      // read at the first search
let turn = 0;    // a slow earlier search must not overwrite a later one

function element(tag, text, attributes = {}) {
  const node = document.createElement(tag);
  node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function fill(select, all, names, counts) {
  const chosen = select.value;
  const options = names.map(n => element("option", counts ? `${n} (${(counts[n] || 0).toLocaleString()})` : n, { value: n }));
  select.replaceChildren(element("option", all, { value: "" }), ...options);
  select.value = chosen;
}

function links(line, doc, page) {
  const at = page ? `#page=${page}` : "";
  line.append(" · ", element("a", "saved copy", { href: doc.saved + at, "aria-label": `Saved copy of ${doc.title}` }));
}

function browse() {
  const chosen = documents.filter(d => (!agency.value || d.agency === agency.value) && (!type.value || d.type === type.value));
  const groups = [...new Set(chosen.map(d => d.agency))].map(name => {
    const own = chosen.filter(d => d.agency === name);
    const box = element("details", "");
    box.open = name === agency.value;
    const list = element("ul", "");
    for (const doc of own) {
      const item = element("li", "");
      item.append(element("a", doc.title, { href: doc.url }), element("span", ` ${doc.pages.toLocaleString()} pages`, { class: "where" }));
      links(item, doc);
      list.append(item);
    }
    box.append(element("summary", `${name} (${own.length})`), list);
    return box;
  });
  count.textContent = `${chosen.length.toLocaleString()} documents`;
  results.replaceChildren(...groups);
  more.hidden = true;
}

function card({ meta, excerpt }) {
  const doc = byId[meta.doc];
  const box = element("article", "");
  const heading = element("h2", "");
  heading.append(element("a", `${doc.title}, page ${meta.page}`, { href: `${doc.url}#page=${meta.page}` }));
  const where = element("p", doc.agency, { class: "where" });
  links(where, doc, meta.page);
  const words = element("p", "");
  words.innerHTML = excerpt;  // Pagefind escapes the page's text and adds only <mark>
  box.append(heading, where, words);
  return box;
}

async function showMore() {
  const mine = turn;
  const next = await Promise.all(hits.slice(shown, shown + PER_LOAD).map(hit => hit.data()));
  if (mine !== turn) return;
  results.append(...next.map(card));
  shown += next.length;
  more.hidden = shown >= hits.length;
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

// Which agency and type each indexed page belongs to.
async function readLabels() {
  const labels = {};
  for (const [name, values] of [["agency", agencies], ["type", types]]) {
    for (const value of values) {
      const found = await pagefind.search(null, { filters: { [name]: value } });
      for (const hit of found.results) (labels[hit.id] ||= {})[name] = value;
    }
  }
  return labels;
}

function tally(pages, name) {
  const counts = {};
  for (const hit of pages) counts[labels[hit.id][name]] = (counts[labels[hit.id][name]] || 0) + 1;
  return counts;
}

async function update() {
  const mine = ++turn;
  const query = q.value.trim();
  const settings = { q: query, agency: agency.value, type: type.value };
  const address = new URLSearchParams(Object.entries(settings).filter(([, value]) => value)).toString();
  history.replaceState(null, "", address ? `?${address}` : location.pathname);
  if (!query) {
    fill(agency, "All agencies", agencies);
    fill(type, "All types", types);
    browse();
    return;
  }
  const found = await pagesWithEvery(query);
  labels ||= await readLabels();
  if (mine !== turn) return;
  const inAgency = found.filter(hit => !agency.value || labels[hit.id].agency === agency.value);
  const ofType = found.filter(hit => !type.value || labels[hit.id].type === type.value);
  hits = inAgency.filter(hit => !type.value || labels[hit.id].type === type.value);
  shown = 0;
  fill(agency, "All agencies", agencies, tally(ofType, "agency"));
  fill(type, "All types", types, tally(inAgency, "type"));
  count.textContent = hits.length === 1 ? "1 page" : `${hits.length.toLocaleString()} pages`;
  results.replaceChildren();
  more.hidden = true;
  await showMore();
}

const agencies = [...new Set(documents.map(d => d.agency))];
const types = [...new Set(documents.map(d => d.type))].sort();
fill(agency, "All agencies", agencies);
fill(type, "All types", types);
const asked = new URLSearchParams(location.search);
q.value = asked.get("q") || "";
agency.value = asked.get("agency") || "";
type.value = asked.get("type") || "";
await pagefind.options({ excerptLength: 40 });

let typing;
q.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(update, 250); });
agency.addEventListener("change", update);
type.addEventListener("change", update);
more.addEventListener("click", showMore);
document.getElementById("form").addEventListener("submit", event => { event.preventDefault(); clearTimeout(typing); update(); });
await update();
