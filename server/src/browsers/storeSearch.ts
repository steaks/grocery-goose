import { storeSearchRules } from "./prompt.js";

/**
 * How to read a store's search results. Browsers worked this out by themselves
 * on every visit, which took longer than the searches. If a site changes, they
 * get no products from this and go back to finding their own way.
 */
interface StoreSearch {
  site: string;
  /** What comes before and after the search words in the address. */
  address: [before: string, after: string];
  /** Matches one product in the results. */
  product: string;
  link: string;
}

const STORE_SEARCHES: StoreSearch[] = [
  {
    site: "safeway.com",
    address: ["https://www.safeway.com/shop/search-results.html?q=", "&tab=products"],
    product: ".pc",
    link: 'a[data-qa="prd-itm-pttl"]',
  },
  {
    site: "kingsoopers.com",
    address: ["https://www.kingsoopers.com/search?query=", "&searchType=default_search"],
    product: '[data-testid^="default-product-card"]',
    link: 'a[href*="/p/"]',
  },
];

/**
 * Waits until the results stop changing and show package sizes, which can come
 * seconds after the prices. One step can't print more than 12,000 characters.
 */
const script = ({ address: [before, after], product, link }: StoreSearch) =>
  `var searches = ["FIRST PRODUCT", "SECOND PRODUCT"], found = [];
for (const words of searches) {
  await page.goto(${JSON.stringify(before)} + encodeURIComponent(words) + ${JSON.stringify(after)});
  let lines = [];
  for (let i = 0; i < 14; i++) {
    const earlier = lines.join();
    lines = await page.evaluate(() => [...document.querySelectorAll(${JSON.stringify(product)})].slice(0, 20).map((p) => p.innerText.replace(/\\s+/g, " ").replace(/Sign in to add|SNAP EBT|snap SNAP|Sponsored|Rated .*|price per \\w+ \\S+/gi, "").trim().slice(0, 170) + " " + (p.querySelector(${JSON.stringify(link)})?.pathname ?? "")));
    const sized = lines.filter((line) => /\\d ?(oz|ct|count|lb|gal|pk|ea|each|ounce)\\b/i.test(line)).length;
    if (lines.length > 3 && lines.join() === earlier && (sized >= lines.length / 2 || i > 9)) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  found.push("## " + words + "\\n" + lines.join("\\n").slice(0, 11000 / searches.length));
}
console.log("Store:", await page.evaluate(() => [...document.querySelectorAll("button, [aria-label]")].map((e) => e.ariaLabel || e.innerText.replace(/\\s+/g, " ")).find((t) => /(in-?store|pickup|delivery) (at|to) /i.test(t))), "\\n" + found.join("\\n"));`;

/** A script for each store the task names, if its site is known. */
export function describeStoreSearch(task: string): string {
  return STORE_SEARCHES.filter(({ site }) => task.toLowerCase().includes(site))
    .map((store) => `\n\n${storeSearchRules(store.site, script(store))}`)
    .join("");
}
