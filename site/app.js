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
const firstMonth = documents.map(d => d.date).sort()[0].slice(0, 7);
const types = [...new Set(documents.map(d => d.type))].sort();

// What the page shows. The address holds the same things, so a link or the Back button can restore them.
let agency = "", subcommittee = "", type = "";
let everyWord = false;  // show pages that have every word, not just the exact phrase
let since = "";         // files saved on or after this date
let drawn = "";         // the address that is on the screen

function shortDate(date) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function readAddress() {
  const asked = new URLSearchParams(location.search);
  q.value = asked.get("q") || "";
  agency = asked.get("agency") || "";
  subcommittee = asked.get("subcommittee") || "";
  type = asked.get("type") || "";
  everyWord = asked.get("words") === "every";
  since = asked.get("since") || "";
}

// Typing makes one step for the Back button, however many keys it takes.
let lastAction = "";
function writeAddress(action) {
  const parts = { q: q.value.trim(), agency, subcommittee, type, since, words: everyWord ? "every" : "" };
  const address = new URLSearchParams(Object.entries(parts).filter(([, value]) => value)).toString();
  if (address !== location.search.slice(1)) {
    history[action === "typing" && lastAction === "typing" ? "replaceState" : "pushState"](null, "", address ? `?${address}` : location.pathname);
  }
  lastAction = action;
  drawn = location.search;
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
  const button = element("button", "", { type: "button", "data-name": name, class: number ? "filter" : "filter none", "aria-pressed": pressed });
  button.append(element("span", name), element("span", number.toLocaleString(), { class: "number" }));
  if (widest && number) button.append(element("span", "", { class: "bar", style: `width:${Math.max(1, 100 * number / widest)}%` }));
  button.addEventListener("click", () => { choose(pressed ? "" : name); act(); });
  return button;
}

// Does a document pass the filters? Each list of filters counts what the others let through, so skip names its own.
function passes(doc, skip) {
  return (skip === "agency" || !agency || doc.agency === agency)
    && (skip === "subcommittee" || !subcommittee || doc.subcommittee === subcommittee)
    && (skip === "type" || !type || doc.type === type)
    && (skip === "date" || doc.date >= since);
}

// The dollar tables are for whole agencies, so they show only where the filters keep all of an agency.
function whole(name) {
  return !type && !since && documents.every(d => d.agency !== name || passes(d, "agency"));
}

// A click on a filter: back to the top, and on a phone the filters fold away to show the result.
function act() {
  if (narrow.matches) filters.open = false;
  window.scrollTo(0, 0);
  writeAddress("filter");
  update();
}

// One button for each filter in use, to take it off.
function drawActive() {
  const inUse = [
    agency && [agency, () => { agency = ""; }],
    subcommittee && [`${subcommittee} subcommittee`, () => { subcommittee = ""; }],
    since && [`Since ${shortDate(since)}`, () => { since = ""; }],
    type && [type, () => { type = ""; }],
  ].filter(Boolean);
  const button = (text, label, clear) => {
    const chip = element("button", text, { type: "button", "aria-label": label });
    chip.addEventListener("click", () => { clear(); act(); count.focus({ preventScroll: true }); });
    return chip;
  };
  const buttons = inUse.map(([text, clear]) => button(`${text} \u00d7`, `Remove ${text}`, clear));
  if (inUse.length > 1) buttons.push(button("Clear all", "Clear all filters", () => inUse.forEach(([, clear]) => clear())));
  document.getElementById("active").replaceChildren(...buttons);
}

// docs has one entry for each document when browsing and one for each matching page in a search.
// Bars only for a search: the number of documents an agency splits its justification into means little.
function drawFilters(docs, bars) {
  const focused = document.activeElement.dataset.name;  // the lists are redrawn, so the keyboard would lose its place
  const list = document.activeElement.parentElement?.id;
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
  if (focused) [...document.getElementById(list).children].find(b => b.dataset.name === focused).focus({ preventScroll: true });
  drawActive();
}

// A bar for each month up to this one. Click a month to see what was saved from then on.
const MONTHS_SHOWN = 13;
function drawMonths(docs) {
  const perMonth = tally(docs.map(d => d.date.slice(0, 7)));
  const most = Math.max(1, ...Object.values(perMonth));
  const now = new Date();
  const months = Array.from({ length: MONTHS_SHOWN }, (_, i) => new Date(Date.UTC(now.getFullYear(), now.getMonth() - MONTHS_SHOWN + 1 + i, 1)).toISOString().slice(0, 7))
    .filter(month => month >= firstMonth);
  document.getElementById("months").replaceChildren(...months.map(month => {
    const start = `${month}-01`;
    const number = perMonth[month] || 0;
    const name = new Date(`${start}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
    const button = element("button", "", { type: "button", "data-name": month, "aria-pressed": since === start, "aria-label": `Since ${name}. ${number} saved that month`, title: `${name}: ${number.toLocaleString()}`, class: start >= since ? "in" : "" });
    button.append(element("span", "", { style: `height:${number ? Math.max(8, 100 * number / most) : 0}%` }), name.slice(0, 1));
    button.addEventListener("click", () => { since = since === start ? "" : start; act(); });
    return button;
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
    named.append(element("a", cuts.filter(c => c.agency === r.agency).length, { href: `?${new URLSearchParams({ agency: r.agency })}#cuts`, "aria-label": `Cuts and changes named for ${r.agency}` }));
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

// A row with a name, linked where there is a page for it, and amounts. The agency goes under the name in a search.
function nameRow(name, under, ...amounts) {
  const row = element("tr", "");
  const first = element("th", "", { scope: "row" });
  first.append(name);
  if (under) first.append(element("small", under));
  row.append(first, ...amounts.map(a => element("td", a)));
  return row;
}
function cutRow(r, under) {
  return nameRow(element("a", r.name, { href: `https://www.whitehouse.gov/wp-content/uploads/2026/04/budget_fy2027.pdf#page=${r.page}` }), under, r.amount || "no total given");
}
function eliminationRow(r, under) {
  const amount = r.enacted_2026_millions ? `$${Number(r.enacted_2026_millions).toLocaleString("en-US", { maximumFractionDigits: 3 })}` : "not given";
  return nameRow(pageLink(r.program, r.document, r.page), under, amount);
}
function accountRow(r, under) {
  return nameRow(r.page ? pageLink(r.account, r.document, r.page) : r.account, under, millions(r.enacted_2026), millions(r.request_2027));
}

// What the President's budget names for this agency.
function cutSection(name) {
  const box = element("section", "", { id: "cuts" });
  box.append(element("h2", name === "Department of Veterans Affairs" ? "Cuts, restructuring and eliminations in the President\u2019s budget" : "Cuts and eliminations in the President\u2019s budget"));
  const table = element("table", "", { class: "programs" });
  table.append(headRow(["Named in the budget", "Cut"]));
  for (const r of cuts.filter(c => c.agency === name)) {
    table.append(cutRow(r));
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
      table.append(eliminationRow(r));
    }
    list.append(summary, table);
    box.append(list);
  }
  return rows.length ? [box] : [];
}

function millions(number) {
  return `${number < 0 ? "\u2212" : ""}$${Math.abs(number).toLocaleString("en-US")}`;
}

const ACCOUNT_NOTE = "Millions. Includes emergency, disaster and infrastructure law money, so FY 2026 can be far above an agency\u2019s regular funding. Some accounts at $0 move to other accounts.";

function accountSection(name) {
  const box = element("section", "", { id: "accounts" });
  box.append(element("h2", "Budget accounts"));
  const table = element("table", "", { class: "accounts" });
  const caption = element("caption", ACCOUNT_NOTE);
  table.append(caption, headRow(["Account", "FY 2026", "FY 2027 request"]));
  let bureau = "";
  for (const r of accounts.filter(a => a.agency === name)) {
    if (r.bureau !== bureau) {
      bureau = r.bureau;
      const row = element("tr", "", { class: "group" });
      row.append(element("th", bureau, { scope: "colgroup", colspan: "3" }));
      table.append(row);
    }
    table.append(accountRow(r));
  }
  box.append(table);
  return box;
}

function documentList(docs, withAgency) {
  const list = element("ul", "", { class: "names" });
  for (const doc of docs) {
    const item = element("li", "");
    item.append(element("a", doc.title, { href: doc.url }), " ", element("span", `${shortDate(doc.date)} \u00b7 ${doc.pages.toLocaleString()} ${doc.pages === 1 ? "p." : "pp."}`, { class: "number" }));
    if (withAgency) item.append(element("small", doc.agency));
    list.append(item);
  }
  return list;
}

const newestFirst = (a, b) => b.date.localeCompare(a.date);

function browse() {
  const chosen = documents.filter(d => passes(d));
  drawFilters(documents, false);
  count.textContent = plural(chosen.length, "document");
  document.getElementById("tables").replaceChildren();
  more.hidden = true;
  const names = agencies.filter(name => chosen.some(d => d.agency === name));
  const section = (title, list, id) => {
    const box = element("section", "", { id });
    const heading = element("h2", "");
    heading.append(title);
    box.append(heading, list);
    return box;
  };
  if (since) {
    results.replaceChildren(...(chosen.length ? [section("Newest first", documentList(chosen.sort(newestFirst), !agency), "documents")] : []));
  } else if (agency && whole(agency)) {
    const own = eliminationSection(agency);
    const jump = element("p", "", { class: "jump" });
    for (const [text, id] of [["Cuts named in the budget", "cuts"], ...(own.length ? [["Programs proposed for elimination", "eliminations"]] : []), ["Documents", "documents"], ["Budget accounts", "accounts"]])
      jump.append(element("a", text, { href: `#${id}` }));
    results.replaceChildren(requestTable([agency]), jump, cutSection(agency), ...own, section("Documents", documentList(chosen), "documents"), accountSection(agency));
  } else {
    const funded = names.filter(whole);
    const sections = names.map(name => section(element("a", name, { href: `?${new URLSearchParams({ agency: name })}` }), documentList(chosen.filter(d => d.agency === name)), ""));
    const newest = subcommittee || type || agency ? [] : [section("Newest files", documentList([...documents].sort(newestFirst).slice(0, 6), true), "newest")];
    results.replaceChildren(...(funded.length ? [requestTable(funded)] : []), ...newest, ...sections);
  }
}

// Lower-case words without a plural s, so "grant" and "Grants" agree.
function wordsOf(text) {
  return (text.toLowerCase().replace(/[\u2019']/g, "").match(/[a-z0-9&]+/g) || []).map(w => w.length > 3 ? w.replace(/s$/, "") : w);
}
const has = (name, words) => words.every(w => wordsOf(name).includes(w));

// "Low Income Home Energy Assistance Program (LIHEAP)" makes each form find the other.
const shortNames = [...cuts.map(c => c.name), ...eliminations.map(e => e.program), ...documents.map(d => d.title)]
  .map(name => name.match(/^(.+?)(?: Programs?)? \(([A-Z][A-Za-z]*[A-Z])\)/)).filter(Boolean).map(([, long, short]) => [wordsOf(long), wordsOf(short)]);

function findNames(query) {
  const words = wordsOf(query);
  const ways = [words];
  for (const [long, short] of shortNames) {
    if (words.join(" ") === short.join(" ")) ways.push(long);
    if (words.length > 1 && long.every(w => words.includes(w))) ways.push(short);
  }
  return name => words.length > 0 && ways.some(way => has(name, way));
}

// Cuts, programs and accounts whose names match the search.
const ROWS_SHOWN = 5;
function drawTables(query) {
  const matches = findNames(query);
  const shown = name => (!agency || name === agency) && whole(name);
  const agencyOf = r => r.agency || byId[r.document].agency;
  const tables = [
    [cuts, r => r.name, cutRow, ["President\u2019s budget, cuts and changes", "Cut"]],
    [eliminations, r => r.program, eliminationRow, ["Listed by the agency as proposed for elimination", "FY 2026 enacted, millions"]],
    [accounts, r => r.account, accountRow, ["Budget accounts", "FY 2026", "FY 2027 request"], ACCOUNT_NOTE],
  ].flatMap(([list, nameOf, draw, head, note]) => {
    const rows = list.filter(r => matches(nameOf(r)) && shown(agencyOf(r))).map(r => draw(r, agencyOf(r)));
    if (!rows.length) return [];
    const table = element("table", "", { class: "programs" });
    if (note) table.append(element("caption", note));
    table.append(headRow(head), ...rows.slice(0, ROWS_SHOWN));
    if (rows.length <= ROWS_SHOWN) return [table];
    const rest = element("button", `${rows.length - ROWS_SHOWN} more`, { type: "button", class: "rest" });
    rest.addEventListener("click", () => { table.append(...rows.slice(ROWS_SHOWN)); rest.remove(); });
    return [table, rest];
  });
  document.getElementById("tables").replaceChildren(...tables);
}

// Pagefind also matches longer words that start the same way, so WIC finds Wichita, and a word found nowhere still
// returns something. A quoted search does not, so each word or phrase is searched in quotes and a page must have them all.
async function exactly(term) {
  const found = (await pagefind.search(`"${term}"`)).results;
  return found.length || !term.includes("-") ? found : (await pagefind.search(`"${term.replaceAll("-", " ")}"`)).results;
}
async function pagesWithEvery(query) {
  const terms = (query.match(/"[^"]+"|[^\s"]+/g) || []).map(term => term.replaceAll('"', ""));
  const sets = await Promise.all(terms.map(exactly));
  if (terms.length === 1) return sets[0];
  const ranked = (await pagefind.search(query.replaceAll('"', ""))).results;
  const ids = sets.map(set => new Set(set.map(hit => hit.id)));
  return ranked.filter(hit => ids.every(set => set.has(hit.id)));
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
    const rest = element("button", `${hits.length - PAGES_PER_DOCUMENT} more ${hits.length - PAGES_PER_DOCUMENT === 1 ? "page" : "pages"}`, { type: "button", class: "rest" });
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

// Documents with the words in their title first, then the ones with the most pages.
function rank(query) {
  const words = wordsOf(query);
  return (a, b) => has(b.doc.title, words) - has(a.doc.title, words) || b.hits.length - a.hits.length;
}

async function update() {
  const mine = ++turn;
  const query = q.value.trim();
  if (!query) return browse();
  // Several words without quotes: pages with the exact phrase, and the rest one click away.
  const several = !query.includes('"') && /\s/.test(query);
  const [phrase, every] = await Promise.all([several ? exactly(query) : [], pagesWithEvery(query)]);
  if (mine !== turn) return;
  const exact = phrase.length > 0 && !everyWord;
  const withDoc = hits => hits.map(hit => ({ hit, doc: byId[labels[hit.id][0]] }));
  const found = withDoc(exact ? phrase : every);
  const chosen = found.filter(({ doc }) => passes(doc));
  const perDocument = new Map();
  for (const { hit, doc } of chosen) perDocument.set(doc, [...(perDocument.get(doc) || []), hit]);
  groups = [...perDocument].map(([doc, hits]) => ({ doc, hits })).sort(rank(query));
  drawFilters(found.map(({ doc }) => doc), true);
  count.textContent = `${plural(chosen.length, "page")} in ${plural(groups.length, "document")}${several && !exact ? " with every word" : ""}`;
  const others = withDoc(every).filter(({ doc }) => passes(doc)).length - chosen.length;
  const button = (text, go) => {
    const b = element("button", text, { type: "button" });
    b.addEventListener("click", () => { go(); act(); });
    document.getElementById("active").append(b);
  };
  if (exact && others > 0) button(`${others.toLocaleString()} more without the exact phrase`, () => { everyWord = true; });
  if (phrase.length && everyWord) button("Exact phrase only", () => { everyWord = false; });
  if (!chosen.length && found.length) count.textContent = `0 pages with these filters, ${found.length.toLocaleString()} without`;
  drawTables(query);
  results.replaceChildren();
  more.hidden = true;
  await showMore();
}

const filters = document.getElementById("filters");
const narrow = matchMedia("(max-width: 800px)");
filters.open = !narrow.matches;
narrow.addEventListener("change", () => { filters.open = !narrow.matches; });

await pagefind.options({ excerptLength: 34 });
let typing;
q.addEventListener("input", () => { clearTimeout(typing); everyWord = false; typing = setTimeout(() => { writeAddress("typing"); update(); }, 250); });
// Enter or leaving the box ends a step.
q.addEventListener("change", () => { lastAction = ""; });
document.getElementById("form").addEventListener("submit", event => { event.preventDefault(); clearTimeout(typing); writeAddress("typing"); lastAction = ""; update(); });
more.addEventListener("click", showMore);

async function show() {
  drawn = location.search;
  readAddress();
  await update();
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
// Links to a part of the page fire this too, and need no redraw.
window.addEventListener("popstate", () => { lastAction = ""; if (location.search !== drawn) show(); });
await show();
