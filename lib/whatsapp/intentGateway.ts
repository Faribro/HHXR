export const ACTIVE_STATE_CODES = [
  "GA",
  "GJ",
  "JK",
  "MP",
  "MH",
  "MN",
  "MZ",
  "UK",
] as const;

export type ActiveStateCode = (typeof ACTIVE_STATE_CODES)[number];

const ACTIVE_STATE_ALIASES: Array<{ code: ActiveStateCode; pattern: RegExp }> = [
  { code: "GA", pattern: /\b(goa)\b|\bGA\b/i },
  { code: "GJ", pattern: /\b(gujarat|ahmedabad|rajkot|surat|vadodara)\b|\bGJ\b/i },
  { code: "JK", pattern: /\b(j&k|j and k|jammu|kashmir|srinagar|kathua|udhampur)\b|\bJK\b/i },
  { code: "MP", pattern: /\b(madhya pradesh|bhopal|indore|gwalior|ujjain|jabalpur)\b|\bMP\b/i },
  { code: "MH", pattern: /\b(maharashtra|mumbai|pune|nagpur|nashik|yerawada|thane|aurangabad)\b|\bMH\b/i },
  { code: "MN", pattern: /\b(manipur|imphal)\b|\bMN\b/i },
  { code: "MZ", pattern: /\b(mizoram|aizawl|lunglei)\b|\bMZ\b/i },
  { code: "UK", pattern: /\b(uttarakhand|dehradun|haldwani|haridwar)\b|\bUK\b/i },
];

const INACTIVE_STATE_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  { name: "West Bengal", pattern: /\bwest\s+bengal\b|\bkolkata\b|\bcalcutta\b/i },
  { name: "West Bengal", pattern: /\bWB\b/ },
  { name: "Delhi", pattern: /\b(new\s+)?delhi\b|\btihar\b|\bncr\b/i },
  { name: "Uttar Pradesh", pattern: /\buttar\s+pradesh\b|\blucknow\b|\bnoida\b|\bkanpur\b|\bvaranasi\b/i },
  { name: "Uttar Pradesh", pattern: /\bstate\s+UP\b/i },
  { name: "Bihar", pattern: /\bbihar\b|\bpatna\b/i },
  { name: "Kerala", pattern: /\bkerala\b|\bkochi\b|\btrivandrum\b/i },
  { name: "Tamil Nadu", pattern: /\btamil\s+nadu\b|\bchennai\b/i },
  { name: "Tamil Nadu", pattern: /\bTN\b/ },
  { name: "Karnataka", pattern: /\bkarnataka\b|\bbengaluru\b|\bbangalore\b/i },
  { name: "Rajasthan", pattern: /\brajasthan\b|\bjaipur\b/i },
  { name: "Punjab", pattern: /\bpunjab\b|\bamritsar\b|\bludhiana\b/i },
  { name: "Assam", pattern: /\bassam\b|\bguwahati\b/i },
  { name: "Odisha", pattern: /\bodisha\b|\borissa\b|\bbhubaneswar\b/i },
  { name: "Telangana", pattern: /\btelangana\b|\bhyderabad\b/i },
  { name: "Andhra Pradesh", pattern: /\bandhra(\s+pradesh)?\b|\bvisakhapatnam\b|\bvijayawada\b/i },
  { name: "Jharkhand", pattern: /\bjharkhand\b|\branchi\b/i },
  { name: "Chhattisgarh", pattern: /\bchhattisgarh\b|\braipur\b/i },
  { name: "Haryana", pattern: /\bharyana\b|\bgurugram\b|\bgurgaon\b/i },
  { name: "Himachal Pradesh", pattern: /\bhimachal(\s+pradesh)?\b|\bshimla\b/i },
  { name: "Tripura", pattern: /\btripura\b|\bagartala\b/i },
  { name: "Meghalaya", pattern: /\bmeghalaya\b|\bshillong\b/i },
  { name: "Nagaland", pattern: /\bnagaland\b|\bkohima\b/i },
  { name: "Arunachal Pradesh", pattern: /\barunachal(\s+pradesh)?\b/i },
  { name: "Sikkim", pattern: /\bsikkim\b|\bgangtok\b/i },
  { name: "Ladakh", pattern: /\bladakh\b|\bleh\b/i },
];

export function extractMentionedActiveStates(text: string): ActiveStateCode[] {
  const s = String(text || "");
  const out: ActiveStateCode[] = [];
  for (const entry of ACTIVE_STATE_ALIASES) {
    if (entry.pattern.test(s) && !out.includes(entry.code)) {
      out.push(entry.code);
    }
  }
  return out;
}

export function detectInactiveStateMention(text: string): string | null {
  const s = String(text || "");
  for (const entry of INACTIVE_STATE_PATTERNS) {
    if (entry.pattern.test(s)) {
      return entry.name;
    }
  }
  return null;
}

export function buildInactiveStateReply(inactiveStateName: string): string {
  return [
    `SAMADHAAN HHXR does not run screening in ${inactiveStateName}.`,
    "The program covers exactly 8 active states: GA, GJ, JK, MP, MH, MN, MZ, and UK.",
    "Ask about any of those 8 states (or national totals / missing DICOM-PDF files) and I will pull live figures from P&OCS_HHXR_P2.",
  ].join("\n\n");
}

export type TurnIntent =
  | "INACTIVE_STATE"
  | "POLICY_OR_SOP_QUERY"
  | "WRITE_REQUEST"
  | "DATA_QUERY"
  | "GREETING_OR_META";

const POLICY_SOP_RE =
  /\b(how\s+is\s+.{0,25}(calculat|defin|track|count)\w*|which\s+sheet|what\s+sheet|difference\s+between|why\s+does\s+.{0,30}differ\w*|missing\s*date|unparsed\s*date|what\s+(are|is)\s+the\s+(sla|threshold|rule|policy|rbac|permission|taxonom|sop|command)\w*|how\s+do\s+i\s+(logout|unlink|reset|update|start)|who\s+can\s+(write|edit|update)|dry[- ]?run|confirm\s*&?\s*save|read[- ]?only|cache\s+(ttl|work|refresh)|what\s+is\s+(akross|davo|p&ocs|hhxr|sheet\s*[ab])|can\s+pm\s+(edit|write|update)|remarks?\s+(bucket|categor|taxonom)\w*)/i;

const WRITE_INTENT_RE =
  /\b(update|mark|log|save|set|record|change|edit|initiated|completed|kar\s*do|bhej\s*do|update\s*kar)\b/i;
const CASE_ID_RE = /\b[A-Z]{2}-[A-Z]{2}-[A-Z0-9-]{3,}\b|\b(MP|MH|GJ|JK|GA|MN|MZ|UK)[-\s]?\d{2,5}\b/i;

const DATA_QUERY_RE =
  /\b(count|counts|total|totals|summary|sum|compare|comparison|rank|ranking|breakdown|pending|overdue|backlog|refer|referred|referral|sputum|cbnaat|truenat|test|result|diagnos|tb\b|hiv\b|att\b|art\b|treatment|link|linkage|screen|screened|screening|suspect|suspected|presumptive|jail|prison|facility|facilities|district|camp|reason|reasons|remark|remarks|why|missing|dicom|pdf|vision|akross|davo|files|how\s+many|kitna|kitne|highest|lowest|top|worst|best|how\s+about|what\s+about|and\s+(goa|gujarat|j&k|jammu|mp|mh|mn|mz|uk|manipur|mizoram|maharashtra|madhya|uttarakhand))\b/i;

const GREETING_META_RE =
  /^\s*(hi+|hello+|hey+|namaste|thanks|thank\s+you|ok+|okay|sure|got\s+it|who\s+are\s+you|what\s+can\s+you\s+do|are\s+you\s+secure|is\s+this\s+secure|what\s+happened\??)\s*[!.?]*\s*$/i;

export function classifyTurnIntent(
  text: string,
  mediaKind?: "audio" | "image"
): {
  intent: TurnIntent;
  activeStates: ActiveStateCode[];
  inactiveState: string | null;
} {
  if (mediaKind === "audio" || mediaKind === "image") {
    return {
      intent: "WRITE_REQUEST",
      activeStates: extractMentionedActiveStates(text),
      inactiveState: null,
    };
  }

  const trimmed = String(text || "").trim();
  const activeStates = extractMentionedActiveStates(trimmed);
  const inactiveState = detectInactiveStateMention(trimmed);

  if (inactiveState && activeStates.length === 0) {
    return { intent: "INACTIVE_STATE", activeStates, inactiveState };
  }

  if (GREETING_META_RE.test(trimmed)) {
    return { intent: "GREETING_OR_META", activeStates, inactiveState };
  }

  if (POLICY_SOP_RE.test(trimmed)) {
    return { intent: "POLICY_OR_SOP_QUERY", activeStates, inactiveState };
  }

  if (
    WRITE_INTENT_RE.test(trimmed) &&
    (CASE_ID_RE.test(trimmed) || /\b(case|inmate|patient)\b/i.test(trimmed))
  ) {
    return { intent: "WRITE_REQUEST", activeStates, inactiveState };
  }

  if (activeStates.length > 0 || DATA_QUERY_RE.test(trimmed)) {
    return { intent: "DATA_QUERY", activeStates, inactiveState };
  }

  return { intent: "GREETING_OR_META", activeStates, inactiveState };
}

export const LLM_DAILY_MAX_TURNS = 120;
export const LLM_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
