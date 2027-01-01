import * as pagefind from "./pagefind/pagefind.js";

const DOCUMENTS_PER_LOAD = 15;
const PAGES_PER_DOCUMENT = 3;
const q = document.getElementById("q");
const count = document.getElementById("count");
const results = document.getElementById("results");
const more = document.getElementById("more");

const [documents, labels, requests, accounts, eliminations, cuts] = await Promise.all(["documents.json", "pages.json", "requests.json", "accounts.json", "eliminations.json", "cuts.json"].map(async name => {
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
// The slider counts days from the oldest file to today. All the way left means every file.
const DAY = 86400000;
const firstDate = documents.map(d => d.date).sort()[0];
const firstDay = Date.parse(firstDate);
const slider = document.getElementById("since");
slider.max = Math.floor((Date.now() - firstDay) / DAY);
slider.value = asked.get("since") ? Math.round((Date.parse(asked.get("since")) - firstDay) / DAY) : 0;
document.getElementById("firstDate").textContent = shortDate(firstDate);
function since() {
  return Number(slider.value) ? new Date(firstDay + slider.value * DAY).toISOString().slice(0, 10) : "";
}
function showSince() {
  const text = since() ? shortDate(since()) : "Any date";
  document.getElementById("sinceText").textContent = text;
  slider.setAttribute("aria-valuetext", text);
  slider.style.setProperty("--at", `${100 * slider.value / slider.max}%`);
}
function shortDate(date) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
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
  button.addEventListener("click", () => { choose(pressed ? "" : name); window.scrollTo(0, 0); update(); });
  return button;
}

// Does a document pass the filters? Each list of filters counts what the others let through, so skip names its own.
function passes(doc, skip) {
  return (skip === "agency" || !agency || doc.agency === agency)
    && (skip === "subcommittee" || !subcommittee || doc.subcommittee === subcommittee)
    && (skip === "type" || !type || doc.type === type)
    && (skip === "date" || doc.date >= since());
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
  drawMonths(docs.filter(d => passes(d, "date")));
  const ofType = counts("type");
  document.getElementById("types").replaceChildren(
    ...types.map(name => filterButton(name, ofType[name] || 0, 0, name === type, value => { type = value; })));
}

// One bar a month, placed along the slider, for what the other filters let through.
function drawMonths(docs) {
  const perMonth = tally(docs.map(d => d.date.slice(0, 7)));
  const most = Math.max(...Object.values(perMonth));
  document.getElementById("months").replaceChildren(...Object.entries(perMonth).map(([month, number]) => {
    const start = Math.max(0, (Date.parse(`${month}-01`) - firstDay) / DAY);
    return element("span", "", { class: `${month}-31` >= since() ? "in" : "", style: `left:${100 * start / slider.max}%;width:${100 * 26 / slider.max}%;height:${Math.max(6, 100 * number / most)}%` });
  }));
}

function signed(number, text) {
  return `${number < 0 ? "\u2212" : "+"}${text}`;
}

// Base discretionary funding for each agency shown: FY 2026, the FY 2027 request and the change.
function requestTable(names) {
  const rows = requests.filter(r => names.includes(r.agency)).sort((a, b) => a.percent - b.percent);
  const widest = Math.max(...requests.map(r => Math.abs(r.percent)));
  const table = element("table", "");
  const caption = element("caption", "Regular annual funding, in billions. Leaves out mandatory programs such as Medicare and SNAP, emergency and disaster money, and infrastructure law money.");
  const head = element("tr", "");
  for (const name of ["Agency", "FY 2026 enacted", "FY 2027 request", "Change", ...(agency ? [] : ["Cuts and changes named"])]) head.append(element("th", name, { scope: "col" }));
  table.append(caption, head);
  for (const r of rows) {
    const row = element("tr", "");
    const name = element("th", "", { scope: "row" });
    name.append(agency ? r.agency : element("a", r.agency, { href: `?${new URLSearchParams({ agency: r.agency })}` }));
    if (r.note) name.append(element("small", r.note));
    const change = element("td", "", { class: "change" });
    const track = element("span", "", { class: "track" });
    const wide = 50 * Math.abs(r.percent) / widest;
    track.append(element("span", "", { class: "bar", style: `width:${wide}%;left:${r.percent < 0 ? 50 - wide : 50}%` }));
    change.append(element("span", `${signed(r.dollar, `$${Math.abs(r.dollar).toFixed(1)}`)} (${signed(r.percent, `${Math.abs(r.percent).toFixed(1)}%`)})`), track);
    const named = element("td", "");
    named.append(element("a", cuts.filter(c => c.agency === r.agency).length, { href: `?${new URLSearchParams({ agency: r.agency })}#cuts` }));
    row.append(name, element("td", `$${r.enacted_2026.toFixed(1)}`), element("td", `$${r.request_2027.toFixed(1)}`), change, ...(agency ? [] : [named]));
    table.append(row);
  }
  return table;
}

function pageLink(text, documentId, page) {
  return element("a", text, { href: `${documents.find(d => d.id === documentId).url}#page=${page}` });
}

function headRow(names) {
  const row = element("tr", "");
  for (const name of names) row.append(element("th", name, { scope: "col" }));
  return row;
}

// What the President's budget names for this agency.
function cutSection(name) {
  const box = element("section", "", { id: "cuts" });
  box.append(element("h2", name === "Department of Veterans Affairs" ? "Cuts, restructuring and eliminations in the President\u2019s budget" : "Cuts and eliminations in the President\u2019s budget"));
  const table = element("table", "", { class: "programs" });
  table.append(headRow(["Named in the budget", "Cut"]));
  for (const r of cuts.filter(c => c.agency === name)) {
    const row = element("tr", "");
    const item = element("th", "", { scope: "row" });
    item.append(element("a", r.name, { href: `https://www.whitehouse.gov/wp-content/uploads/2026/04/budget_fy2027.pdf#page=${r.page}` }));
    row.append(item, element("td", r.amount || "no total given"));
    table.append(row);
  }
  box.append(table);
  return box;
}

// Programs in the agency's own lists. Amounts are printed in millions except where the agency gives none.
function eliminationSection(name) {
  const rows = eliminations.filter(r => documents.find(d => d.id === r.document).agency === name);
  const box = element("section", "", { id: "eliminations" });
  box.append(element("h2", "Programs the agency lists as proposed for elimination"));
  for (const id of [...new Set(rows.map(r => r.document))]) {
    const inList = rows.filter(r => r.document === id);
    const list = element("details", "");
    const summary = element("summary", documents.find(d => d.id === id).title);
    summary.append(element("span", ` ${plural(inList.length, "program")}`, { class: "number" }));
    const table = element("table", "", { class: "programs" });
    table.append(headRow(["Program", "FY 2026 enacted, millions"]));
    let group = "";
    for (const r of inList) {
      if (r.group !== group) {
        group = r.group;
        const row = element("tr", "", { class: "group" });
        row.append(element("th", group, { scope: "colgroup", colspan: "2" }));
        table.append(row);
      }
      const row = element("tr", "");
      const program = element("th", "", { scope: "row" });
      program.append(pageLink(r.program, r.document, r.page));
      row.append(program, element("td", r.enacted_2026_millions ? `$${Number(r.enacted_2026_millions).toLocaleString("en-US", { maximumFractionDigits: 3 })}` : "not given"));
      table.append(row);
    }
    list.append(summary, table);
    box.append(list);
  }
  return rows.length ? [box] : [];
}

function millions(number) {
  return `${number < 0 ? "\u2212" : ""}$${Math.abs(number).toLocaleString("en-US")}`;
}

function accountSection(name) {
  const box = element("section", "", { id: "accounts" });
  box.append(element("h2", "Budget accounts"));
  const table = element("table", "", { class: "accounts" });
  const caption = element("caption", "Millions. Includes emergency, disaster and infrastructure law money, so FY 2026 can be far above an agency\u2019s regular funding. Some accounts at $0 move to other accounts.");
  table.append(caption, headRow(["Account", "FY 2026", "FY 2027 request"]));
  let bureau = "";
  for (const r of accounts.filter(a => a.agency === name)) {
    if (r.bureau !== bureau) {
      bureau = r.bureau;
      const row = element("tr", "", { class: "group" });
      row.append(element("th", bureau, { scope: "colgroup", colspan: "3" }));
      table.append(row);
    }
    const row = element("tr", "");
    const account = element("th", r.page ? "" : r.account, { scope: "row" });
    if (r.page) account.append(pageLink(r.account, r.document, r.page));
    row.append(account, element("td", millions(r.enacted_2026)), element("td", millions(r.request_2027)));
    table.append(row);
  }
  box.append(table);
  return box;
}

function documentList(docs) {
  const list = element("ul", "", { class: "names" });
  for (const doc of docs) {
    const item = element("li", "");
    item.append(element("a", doc.title, { href: doc.url }), element("span", ` ${shortDate(doc.date)} \u00b7 ${doc.pages.toLocaleString()}\u00a0${doc.pages === 1 ? "p." : "pp."}`, { class: "number" }));
    list.append(item);
  }
  return list;
}

const newestFirst = (a, b) => b.date.localeCompare(a.date);

function browse() {
  const chosen = documents.filter(d => passes(d));
  drawFilters(documents, false);
  const names = agencies.filter(name => chosen.some(d => d.agency === name));
  const sections = names.map(name => {
    const box = element("section", "", { id: agency ? "documents" : "" });
    const docs = chosen.filter(d => d.agency === name);
    box.append(element("h2", agency ? "Documents" : name), documentList(since() ? docs.sort(newestFirst) : docs));
    return box;
  });
  count.textContent = plural(chosen.length, "document");
  // The tables are for whole agencies, so a filter that takes only part of one hides them.
  if (subcommittee || type || since() || !names.length) results.replaceChildren(...sections);
  else if (agency) {
    const own = eliminationSection(agency);
    const jump = element("p", "", { class: "jump" });
    for (const [text, id] of [["Cuts", "cuts"], ...(own.length ? [["Programs proposed for elimination", "eliminations"]] : []), ["Documents", "documents"], ["Budget accounts", "accounts"]])
      jump.append(element("a", text, { href: `#${id}` }));
    results.replaceChildren(requestTable(names), jump, cutSection(agency), ...own, ...sections, accountSection(agency));
  } else {
    const newest = element("section", "", { id: "newest" });
    newest.append(element("h2", "Newest files"), documentList([...documents].sort(newestFirst).slice(0, 6)));
    results.replaceChildren(requestTable(names), newest, ...sections);
  }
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
  where.append(`${shortDate(doc.date)} \u00b7 `);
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
  more.hidden = true; // A second click while these load would add them twice.
  const cards = await Promise.all(groups.slice(shown, shown + DOCUMENTS_PER_LOAD).map(card));
  if (mine !== turn) return;
  results.append(...cards);
  more.hidden = results.childElementCount >= groups.length;
}

async function update() {
  const mine = ++turn;
  const query = q.value.trim();
  const address = new URLSearchParams(Object.entries({ q: query, agency, subcommittee, type, since: since() }).filter(([, value]) => value)).toString();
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
slider.addEventListener("input", () => { showSince(); clearTimeout(typing); typing = setTimeout(update, 120); });
showSince();
document.getElementById("form").addEventListener("submit", event => { event.preventDefault(); clearTimeout(typing); update(); });
const jumpTo = location.hash.slice(1);
await update();
if (jumpTo) document.getElementById(jumpTo)?.scrollIntoView();
