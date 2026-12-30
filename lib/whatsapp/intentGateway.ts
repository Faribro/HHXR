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
  | "PURE_GREETING"
  | "SMALL_TALK_OR_SUPPORT"
  | "EXPORT_REQUEST"
  | "DRAFT_MESSAGE"
  | "POLICY_OR_SOP_QUERY"
  | "WRITE_REQUEST"
  | "DATA_QUERY"
  | "GREETING_OR_META";

const FINANCE_CLAIM_RE =
  /\b(create|make|start|prepare|submit|generate|file)\s+(my\s+|the\s+)?(meeting|travel|ta|da|hotel|stationery|finance|expense)\s*(bills?|allowance|claim|voucher|reimbursement)s?\b|\btravel\s+allowance\s+claim\b|\bstationery\s+bills?\b|\bfinance\s+voucher\b|\bexpense\s+claim\b/i;

export function isFinanceClaimIntent(text: string): boolean {
  return FINANCE_CLAIM_RE.test(String(text || ""));
}

const EXPORT_REQUEST_RE =
  /\b(excel|xlsx|spreadsheet|workbook|ppt|pptx|powerpoint|slides?|presentation|review\s+deck|deck|export\s+(the\s+)?(sheet|data|report|xlsx|excel|p&ocs|ppt|pptx|deck|slides?)|send\s+me\s+(the\s+)?.*\b(excel|xlsx|sheet|file|report|workbook|ppt|pptx|deck|slides?|presentation)|make\s+(a\s+|the\s+)?.*\b(ppt|pptx|deck|slides?|presentation|excel|xlsx)|create\s+(a\s+|an\s+|the\s+)?.*\b(ppt|pptx|deck|slides?|presentation|excel|xlsx)|generate\s+(a\s+|the\s+)?.*\b(ppt|pptx|deck|slides?|presentation|excel|xlsx)|compile\s+.*\b(data|sheet|excel|xlsx|p&ocs|jan|dec)|5[- ]tab|email\s+(the\s+)?(compiled\s+|national\s+)?(excel|xlsx|sheet|report|ppt|pptx|deck|presentation)|download\s+(the\s+)?(excel|xlsx|sheet|report|ppt|pptx|deck))\b/i;

const DRAFT_MESSAGE_RE =
  /\b(write|draft|compose|prepare|frame)\s+(a\s+|an\s+|me\s+a\s+)?(short\s+|brief\s+|quick\s+|urgent\s+|crisp\s+|polite\s+|firm\s+)?(message|msg|note|whatsapp|email|mail|text|reply|reminder)\b|\bmessage\s+for\s+[a-z]+|\bemail\s+to\s+[a-z]+/i;

const POLICY_SOP_RE =
  /\b(how\s+is\s+.{0,25}(calculat|defin|track|count)\w*|which\s+sheet|what\s+sheet|difference\s+between|why\s+does\s+.{0,30}differ\w*|missing\s*date|unparsed\s*date|what\s+(are|is)\s+the\s+(sla|threshold|rule|policy|rbac|permission|taxonom|sop|command)\w*|how\s+do\s+i\s+(logout|unlink|reset|update|start)|who\s+can\s+(write|edit|update)|dry[- ]?run|confirm\s*&?\s*save|read[- ]?only|cache\s+(ttl|work|refresh)|what\s+is\s+(akross|davo|p&ocs|hhxr|sheet\s*[ab])|can\s+pm\s+(edit|write|update)|remarks?\s+(bucket|categor|taxonom)\w*)/i;

const WRITE_INTENT_RE =
  /\b(update|mark|log|save|set|record|change|edit|initiated|completed|kar\s*do|bhej\s*do|update\s*kar)\b/i;
const CASE_ID_RE = /\b[A-Z]{2}-[A-Z]{2}-[A-Z0-9-]{3,}\b|\b(MP|MH|GJ|JK|GA|MN|MZ|UK)[-\s]?\d{2,5}\b/i;

const DATA_QUERY_RE =
  /\b(count|counts|total|totals|summary|sum|compare|comparison|rank|ranking|breakdown|pending|overdue|backlog|refer|referred|referral|sputum|cbnaat|truenat|test|result|diagnos|tb\b|hiv\b|att\b|art\b|treatment|link|linkage|screen|screened|screening|suspect|suspected|presumptive|jail|prison|facility|facilities|district|camp|reason|reasons|remark|remarks|why|missing|dicom|pdf|vision|akross|davo|files|how\s+many|kitna|kitne|highest|lowest|top|worst|best|how\s+about|what\s+about|reconcil\w*|week['’]?s?\s+update|this\s+week|friday\s+recap|monday\s+gap|pc\s+vs\s+spm|screening\s+date|not\s+in\s+spm|spm\s+tracker|and\s+(goa|gujarat|j&k|jammu|mp|mh|mn|mz|uk|manipur|mizoram|maharashtra|madhya|uttarakhand))\b/i;

const FOLLOWUP_PROBE_RE =
  /\b(probe|walk\s+me\s+through|walk\s+through|step\s+by\s+step|clear\s+(my\s+)?(pending|missing|overdue|backlog)|go\s+through\s+(my\s+)?(pending|missing|cases))\b/i;

export function isFollowUpProbeIntent(text: string): boolean {
  return FOLLOWUP_PROBE_RE.test(String(text || ""));
}

const PURE_GREETING_RE =
  /^\s*(?:(?:hi+|hey+|hello+|helo+|hii+|namaste|gm|good\s+(?:morning|afternoon|evening|day)|yo|sup)(?:\s+(?:there|fraddy|bhai|ji|team|all|everyone|good\s+(?:morning|afternoon|evening)|morning|afternoon|evening))?|kya\s+haal(?:\s+hai)?|kaise\s+ho)(?:[\s,!?.]+(?:there|fraddy|bhai|ji|good\s+(?:morning|afternoon|evening)|how\s+are\s+you|how's\s+it\s+going))*[\s!?.😊👋🙏✨]*$/i;

const SMALL_TALK_SUPPORT_RE =
  /^\s*(how\s+are\s+you|how['’]?s\s+it\s+going|hows\s+it\s+going|thanks?(?:\s+(?:a\s+lot|so\s+much|fraddy|bhai))?|thank\s+you(?:\s+(?:so\s+much|fraddy))?|thx|ty|ok+|okay|cool|great|nice|awesome|got\s+it|sure|sounds\s+good|understood|what\s+can\s+you\s+do|what\s+else\s+can\s+you\s+do|how\s+can\s+you\s+help(?:\s+me)?|what\s+are\s+your\s+capabilities|what\s+features\s+do\s+you\s+have|who\s+are\s+you|i['’]?m\s+stuck|stuck|how\s+do\s+i\s+use\s+this|are\s+you\s+secure|is\s+this\s+secure|what\s+happened)\s*[!.?🙏👍😊]*\s*$/i;

export type AuthCommandKind = "LOGOUT_NOW" | "ROLE_SWITCH_GUIDE" | "NONE";

const DIRECT_LOGOUT_RE =
  /^\s*(logout|log\s+out|signout|sign\s+out|unlink|exit\s+account|sign\s+me\s+out|log\s+me\s+out)\s*[!.?]*\s*$/i;

const ROLE_SWITCH_OR_REAUTH_RE =
  /\b(switch\s+(?:my\s+)?account|change\s+(?:my\s+)?role|sign\s*in\s+again|signin\s+again|log\s*in\s+again|login\s+again|switch\s+to\s+(?:spm|pm|m&e|me)\b|log\s*in\s+as\s+(?:spm|pm|m&e|me)\b|login\s+as\s+(?:spm|pm|m&e|me)\b|sign\s*in\s+(?:back\s+)?as\s+(?:spm|pm|m&e|me)\b|signin\s+(?:back\s+)?as\s+(?:spm|pm|m&e|me)\b|how\s+(?:can|do)\s+i\s+(?:sign\s*out|signout|log\s*out|logout|switch\s+(?:account|role)))\b/i;

export function classifyAuthCommand(text: string): AuthCommandKind {
  const s = String(text || "").trim();
  if (!s) return "NONE";
  if (DIRECT_LOGOUT_RE.test(s)) return "LOGOUT_NOW";
  if (ROLE_SWITCH_OR_REAUTH_RE.test(s)) return "ROLE_SWITCH_GUIDE";
  return "NONE";
}

export type IdentityQueryResult =
  | { kind: "ASK_IDENTITY" }
  | { kind: "SELF_INTRO"; statedName: string }
  | { kind: "NONE" };

const ASK_IDENTITY_RE =
  /^\s*(what['’]?s\s+my\s+name|what\s+is\s+my\s+name|who\s+am\s+i(?:\s+signed\s+in\s+as)?|which\s+account\s+am\s+i(?:\s+using|\s+signed\s+in\s+as)?|what\s+is\s+my\s+role|my\s+role|my\s+account)\s*[?.!]*\s*$/i;

const SELF_INTRO_RE =
  /^\s*(?:hi+|hey+|hello+|namaste)?[,!\s]*(?:my\s+name\s+is|i\s+am|i['’]m)\s+([a-zA-Z][a-zA-Z\s.'-]{1,48})\s*[!.?🙏😊]*\s*$/i;

export function classifyIdentityMessage(text: string): IdentityQueryResult {
  const s = String(text || "").trim();
  if (!s) return { kind: "NONE" };
  if (ASK_IDENTITY_RE.test(s)) return { kind: "ASK_IDENTITY" };
  const intro = SELF_INTRO_RE.exec(s);
  if (intro && intro[1]) {
    const candidate = intro[1].replace(/\s+/g, " ").trim();
    // Avoid catching task sentences like "I am looking for MP pending" or "I am stuck"
    if (
      !/\b(stuck|looking|checking|asking|trying|testing|unable|from|not|here|done|ready|going|working|waiting|spm|pm|me)\b/i.test(
        candidate
      ) &&
      candidate.split(" ").length <= 4
    ) {
      return { kind: "SELF_INTRO", statedName: candidate };
    }
  }
  return { kind: "NONE" };
}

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

  if (PURE_GREETING_RE.test(trimmed) && activeStates.length === 0 && !DATA_QUERY_RE.test(trimmed)) {
    return { intent: "PURE_GREETING", activeStates, inactiveState };
  }

  if (SMALL_TALK_SUPPORT_RE.test(trimmed) && activeStates.length === 0) {
    return { intent: "SMALL_TALK_OR_SUPPORT", activeStates, inactiveState };
  }

  if (POLICY_SOP_RE.test(trimmed)) {
    return { intent: "POLICY_OR_SOP_QUERY", activeStates, inactiveState };
  }

  if (EXPORT_REQUEST_RE.test(trimmed)) {
    return { intent: "EXPORT_REQUEST", activeStates, inactiveState };
  }

  if (DRAFT_MESSAGE_RE.test(trimmed)) {
    return { intent: "DRAFT_MESSAGE", activeStates, inactiveState };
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

export const GREETING_FRESH_GAP_MS = 4 * 60 * 60 * 1000; // 4 hours

export function getIstPartOfDay(nowMs: number): "morning" | "afternoon" | "evening" {
  const ist = new Date(nowMs + 5.5 * 60 * 60 * 1000);
  const hour = ist.getUTCHours();
  if (hour >= 4 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  return "evening";
}

export function buildHumanGreetingText(
  userText: string,
  nowMs: number,
  isFreshSession: boolean
): string {
  const lower = String(userText || "").toLowerCase();
  const isNamaste = /\bnamaste\b/.test(lower);
  const isHinglish = /\b(kya\s+haal|kaise\s+ho|bhai)\b/.test(lower);
  const tod = getIstPartOfDay(nowMs);

  if (!isFreshSession) {
    if (isHinglish) return "Haan, bilkul yahin hoon — batao aage kya dekhna hai?";
    if (isNamaste) return "Namaste! Still here — what would you like to check next?";
    return "Hey! Still here — what do you want to look into next?";
  }

  if (isHinglish) {
    return "Hey! Main Fraddy hoon. Badhiya hoon — batao aaj kaunse state ya pending cases check karne hain? Seedha likh do ya neeche se pick kar lo.";
  }
  if (isNamaste) {
    return "Namaste! I'm Fraddy. Hope your day's going smoothly — what would you like to check or work on today? Ask me directly or tap a quick option below.";
  }
  return `Good ${tod}! I'm Fraddy. Hope your day's off to a smooth start — what would you like to check or work on today? You can ask me anything directly or tap a quick option below.`;
}

export function buildSmallTalkOrSupportText(
  userText: string,
  role: "PM" | "SPM" | "ME",
  states: readonly string[]
): string {
  const lower = String(userText || "").toLowerCase();
  if (/\b(thanks?|thank\s+you|thx|ty)\b/.test(lower)) {
    return "Anytime! Ping me whenever you need another pull.";
  }
  if (/\b(ok+|okay|cool|great|nice|awesome|got\s+it|sure|sounds\s+good|understood)\b/.test(lower)) {
    return "Sounds good — just drop a message whenever you're ready for the next check.";
  }
  if (/\b(how\s+are\s+you|how['’]?s\s+it\s+going|hows\s+it\s+going)\b/.test(lower)) {
    const scope = role === "PM" ? "all 8 states" : states.join(", ") || "your state";
    return `Doing well, thanks! Ready whenever you want to look at ${scope}. What's on your mind?`;
  }
  if (/\b(are\s+you\s+secure|is\s+this\s+secure)\b/.test(lower)) {
    return "Yes — access is verified against your Google Sheet permissions via Email OTP, locked to your assigned role and state, and replies never include patient names alongside TB or HIV status.";
  }
  if (/\b(what\s+happened)\b/.test(lower)) {
    return "Looks like we paused a moment — nothing was changed on any sheet. What would you like me to check?";
  }
  const canEdit = role !== "PM";
  const scope = role === "PM" ? "all 8 states (read-only)" : `${states.join(", ")}`;
  return [
    `I'm Fraddy, your SAMADHAAN HHXR teammate for ${scope}. Here's everything I can help with:`,
    "• Live 8-state & facility TB/HIV insights (cascade, pending, overdue, remarks & Vision DICOM/PDF audit)",
    canEdit
      ? "• PC-vs-SPM weekly reconciliation & guided follow-up updates with Confirm & Save safety"
      : "• PC-vs-SPM weekly reconciliation & screening-date gap checks across all 8 states",
    "• On-demand TB-only multi-setting Excel workbooks & 6-slide PPT decks (straight in chat or confirmed email)",
    "• Guided post-meeting Finance TA & stationery vouchers (just say 'Create meeting bills')",
    "Ask in plain English or Hinglish anytime, or send menu for quick shortcuts.",
  ].join("\n");
}

export const LLM_DAILY_MAX_TURNS = 120;
export const LLM_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
