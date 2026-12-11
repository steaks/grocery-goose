/** One line of the "What it's doing" log. */
export interface Step {
  time: string;
  kind: "action" | "thought" | "problem";
  text: string;
  /** The page this step is about. */
  url?: string;
}

type Data = Record<string, unknown>;
type NewStep = Omit<Step, "time">;

/**
 * Turns Browser Use events into plain-language steps. The contents of these
 * events aren't documented, so nothing about their shape is taken for granted.
 * Create one per run: it remembers the plan and which tab shows which site.
 */
export function createStepReader() {
  const tabs = new Map<string, string>();
  const plan = new Map<string, string>();
  const seenCalls = new Set<string>();

  function read(type: string, data: Data): NewStep[] {
    if (type === "browser.ready") return [action("Browser opened")];
    if (type === "browser.reattached") return [action("Browser reconnected")];
    if (type === "browser.released") return [action("Browser finished")];
    if (type !== "core.event") {
      return /fail|error/i.test(type)
        ? [problem(text(data.message) || text(data.error) || type.replace(/[._]/g, " "))]
        : [];
    }

    const part = object(data.part);
    if (data.type === "reasoning") {
      const thought = plain(text(part.text));
      return thought ? [{ kind: "thought", text: shorten(thought, 600) }] : [];
    }
    if (data.type === "text") {
      const words = plain(text(part.text));
      return words ? [action(`Wrote: ${shorten(words, 200)}`)] : [];
    }
    if (data.type === "tool_use") return readTool(part);
    if (data.type === "error") {
      return [problem(text(data.message) || text(data.error) || "Something went wrong")];
    }
    return [];
  }

  /** Each tool call is reported when it starts and again when it ends. */
  function readTool(part: Data): NewStep[] {
    const state = object(part.state);
    const input = object(state.input);
    const steps: NewStep[] = [];

    const callId = text(part.callID);
    if (!callId || !seenCalls.has(callId)) {
      seenCalls.add(callId);
      if (part.tool === "todowrite") steps.push(...readPlan(input.todos));
      else if (part.tool === "bash") steps.push(readCommand(text(input.command)));
      else if (part.tool === "browser_execute") steps.push(...readBrowsing(text(input.code)));
      else steps.push(action(`Using a tool: ${text(part.tool) || "unknown"}`));
    }

    const output = text(state.output);
    if (state.status === "error" || state.status === "failed") {
      // Commands can hold credentials, so only browser errors are quoted.
      const details = part.tool === "browser_execute" ? text(state.error) || output : "";
      // The rest is a list of places in Browser Use's own code.
      const reason = details.split(/\s+at\s.*[(:]/)[0]!;
      steps.push(problem(reason ? `That didn't work: ${shorten(reason, 200)}` : "That didn't work"));
    } else if (state.status === "completed") {
      if (part.tool === "bash") steps.push(...readSearchResults(output));
      if (part.tool === "browser_execute") steps.push(...readPage(output));
    }
    return steps;
  }

  function readPlan(todos: unknown): NewStep[] {
    const items = (Array.isArray(todos) ? todos : [])
      .map(object)
      .map((todo) => ({ content: text(todo.content), status: text(todo.status) }))
      .filter((todo) => todo.content);
    const isFirst = plan.size === 0;
    const steps: NewStep[] = [];
    if (isFirst && items.length > 0) {
      const list = items.map((todo, index) => `${index + 1}. ${todo.content}`);
      steps.push(action(`Plan: ${list.join(" ")}`));
    }
    for (const { content, status } of items) {
      if (!isFirst && plan.get(content) !== status) {
        if (status === "completed") steps.push(action(`Finished: ${content}`));
        if (status === "in_progress") steps.push(action(`Next: ${content}`));
      }
      plan.set(content, status);
    }
    return steps;
  }

  function readBrowsing(code: string): NewStep[] {
    const steps: NewStep[] = [];
    const opening = /(?:(\w+)\s*=\s*)?(?:await\s+)?(\w+)\.(open|goto|navigate)\(\s*(['"`])(https?:\/\/.+?)\4/g;
    for (const [, variable, target, method, , url] of code.matchAll(opening)) {
      const site = siteOf(url);
      if (!site) continue;
      const tab = method === "open" ? variable : target;
      if (tab) tabs.set(tab, site);
      steps.push({ ...action(`Opening ${site}`), url });
    }

    const sites = new Set(
      [...tabs].filter(([tab]) => new RegExp(`\\b${tab}\\b`).test(code)).map(([, site]) => site),
    );
    const where = [...sites].join(" and ") || "the page";
    if (/click\w*\(/i.test(code)) steps.push(action(`Clicking on ${where}`));
    if (/\b(type|fill|insertText)\w*\(/i.test(code)) steps.push(action(`Typing on ${where}`));
    return steps.length > 0 ? steps : [action(`Reading ${where}`)];
  }

  return read;
}

function readCommand(command: string): NewStep {
  if (/\/search\b/.test(command)) {
    const query = /"query"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(command)?.[1];
    const words = query && text(parse(query));
    return action(words ? `Searching the web for “${shorten(words, 200)}”` : "Searching the web");
  }
  return action("Running a command on its own computer");
}

function readSearchResults(output: string): NewStep[] {
  const results = text(object(parse(output)).results);
  const titles = [
    ...new Set([...results.matchAll(/^Title: (.+)$/gm)].map(([, title]) => shorten(title!, 80))),
  ];
  if (titles.length === 0) return [];
  const shown = titles.slice(0, 3).join("; ");
  const rest = titles.length - 3;
  return [action(`Search results: ${shown}${rest > 0 ? `; and ${rest} more` : ""}`)];
}

function readPage(output: string): NewStep[] {
  const steps: NewStep[] = [];
  const pages = /\burl: (['"`])(https?:\/\/.+?)\1,\s*title: (['"`])(.*?)\3\s*\n?\s*}/g;
  for (const [, , url, , title] of output.matchAll(pages)) {
    if (title && siteOf(url)) steps.push({ ...action(`Page loaded: ${shorten(title, 150)}`), url });
  }
  const prices = [...new Set(output.match(/\$\d[\d,]*\.\d\d\b/g))];
  if (prices.length > 0) {
    const rest = prices.length - 8;
    steps.push(
      action(`Prices seen: ${prices.slice(0, 8).join(", ")}${rest > 0 ? ` and ${rest} more` : ""}`),
    );
  }
  return steps;
}

const action = (words: string): NewStep => ({ kind: "action", text: words });
const problem = (words: string): NewStep => ({ kind: "problem", text: shorten(words, 300) });

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

const object = (value: unknown): Data =>
  value !== null && typeof value === "object" ? (value as Data) : {};

function parse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function siteOf(url: string | undefined): string | null {
  return url && URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : null;
}

function shorten(words: string, length: number): string {
  const line = words.replace(/\s+/g, " ").trim();
  return line.length > length ? `${line.slice(0, length).trimEnd()}…` : line;
}

/** Drops the Markdown that the AI writes in. */
function plain(markdown: string): string {
  return markdown
    .replace(/^\*\*(.+?)\*\*\s*\n/, "$1: ")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
}
