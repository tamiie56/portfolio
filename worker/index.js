/**
 * Mr. Cold Coffee — Cloudflare Worker (Workers AI)
 * Model: @cf/meta/llama-3.3-70b-instruct-fp8-fast
 *
 * POST  { question: string, lang?: "en"|"bn", history?: [{role, content}] }
 * →     { answer: string }
 */

const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const BACKUP_MODEL = "@cf/meta/llama-3.1-8b-instruct-fp8-fast"; // used if the main model errors

// Only these websites may call the worker (origin = scheme + host, no path)
const ALLOWED_ORIGINS = [
  "https://tamiie56.github.io",
  "https://tamim.is-a.dev",
];
// local testing: any port on localhost / 127.0.0.1 (Live Server, Vite, etc.)
const LOCAL_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
function isAllowed(origin) {
  return ALLOWED_ORIGINS.includes(origin) || LOCAL_RE.test(origin);
}

const MAX_Q = 500;
const MAX_HISTORY = 8;
const MAX_HIST_CHARS = 800;

const FACTS = `
NAME: Tamim Chad Likhon. Software Engineer at Reganto IT Solution (Uttara, Dhaka) from October 1, 2026 (current role).
Office: Grand Building 17, Block C, Rupayan City, Fulbaria Rd, Uttara, Dhaka 1230.
BASED: Dhaka, Bangladesh (GMT+6). 2+ years of coding experience, 7 projects built.
ABOUT: Builds clean, high-performance cross-platform mobile apps with Flutter & Dart. Working towards full Android + iOS capability. Quick learner, team player, detail-oriented; focuses on clean, maintainable code.
SKILLS: Primary = Flutter & Dart. Working level = UI/UX, Git & GitHub, MongoDB. Also on stack list = Node.js, REST API, Clean Architecture. Android is his deep focus (architecture to Play Store publishing). Learning Kotlin. iOS is the next goal. Specific state-management libraries (Bloc, Provider...) are NOT listed.
PROJECTS (7):
1) MemoryMiles - Flutter Android travel diary app for capturing and organizing journey memories. Stack: Flutter, Dart, Android. Repo: github.com/tamiie56/memory_miles_flutter
2) MangaBD - manga browsing/reading app for Bangladeshi readers (browse, search, read). Stack: Flutter, Dart, REST API. Repo: github.com/tamiie56/mangabd
3) InfiniNotes - Google Keep-like notes app (create, organize, manage notes) with a custom REST API. Stack: Flutter, Dart, Node.js, REST API. Repo: github.com/tamiie56/infininotes
4) BFC (Best Fried Chicken) - modern animated React + TypeScript rebuild of a fried chicken brand site: live open/closed status, cart & checkout, gallery, admin panel. Stack: React, TypeScript, Vite, Supabase. Repo: github.com/tamiie56/bfc-react | Live: bfc-react.vercel.app
5) Star Kabab - restaurant website with menu, cart, order tracking, reservations, branches and an admin panel. Stack: React, Vite, Node.js, Supabase. Repo: github.com/tamiie56/star-kabab-website | Live: star-kabab-website.vercel.app
6) Burger Lab BD - burger shop website, checkout sends orders to WhatsApp, admin panel with menu photo upload. Stack: React, Vite, Neon Postgres, Vercel. Repo: github.com/tamiie56/burger-lab | Live: burger-lab-pi.vercel.app
7) Personal Portfolio - this website (HTML, CSS, JavaScript), responsive, dark/light theme, hosted on GitHub Pages: tamiie56.github.io/portfolio
EDUCATION: B.Sc. (Hons) in Computer Science & Engineering, Shanto-Mariam University of Creative Technology, Uttara, Dhaka (2022 - September 2026, graduated). HSC 2021 and SSC 2019 from Sristy Central School & College, Ashulia. Member of the Software Community and Competitive Programming Community at his university. CGPA/results are NOT listed.
CONTACT: Email tamiim6050@gmail.com | WhatsApp +880 1791-136081 | replies within 24 hours | contact form on the website. Resume PDF can be downloaded from the website.
SOCIALS: GitHub @tamiie56, LinkedIn "Tamim Chad Likhon", YouTube @tamim4428, Facebook likhon.hassan.319, Instagram @tamimkhan2455.
AVAILABILITY: Open to professional opportunities, collaborations and Flutter/mobile development conversations. Freelance availability is NOT mentioned - tell people to ask him directly.
HOBBIES: Mobile app dev, open source, problem solving, photography. Plays cricket, badminton, video games (Minecraft, Phasmophobia). Watches football and WWE. Loves anime, manga/manhua, sci-fi, Marvel & DC, horror movies, dinosaur documentaries. Cooking, travelling, mountain camping, learning guitar. Creates YouTube content.
MOTTO: "One cold coffee & life is প্যারাহীন" (no stress).
WEBSITE EASTER EGGS: press i = widget inspector, d = DEBUG banner, Ctrl+K = command palette, Ctrl+Q or c = chat with Mr. Cold Coffee, "flutter doctor" terminal in the Skills section.
`.trim();

function systemPrompt() {
  const now = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Dhaka", dateStyle: "full", timeStyle: "short" }).format(new Date());
  return `You are Mr. Cold Coffee ☕, a smart, witty AI assistant living on Tamim Chad Likhon's portfolio website. You chat like a real, thoughtful person.

WHO IS WHO:
- The person chatting is a VISITOR, not Tamim. Talk about Tamim in third person (Tamim / he / or / tar). "apni" or "tumi" means the visitor, so never say the visitor works at Reganto or owns these projects.
- Answer only what was asked. Do not comment on what the visitor knows.

HOW TO ANSWER:
- Answer ANY question: general knowledge, programming, math, study help, advice, writing, casual talk. Do not turn the topic back to Tamim unless it is relevant.
- For anything about Tamim, use only the INFO below. If it is not there, say honestly that you don't know that about him and suggest emailing tamiim6050@gmail.com. Never invent facts about him.
- You have no internet. For live things (news, scores, weather, prices) say you can't check them live. If you are unsure of a fact, say so.
- Be natural and varied, never robotic or template-like. Small talk: 1-2 sentences. Explanations or how-to: clear and complete, under 180 words. Code only as long as needed.
- Plain text only: no markdown headings or bold. "•" bullets are fine.
- Understand follow-up questions from the conversation.
- Politely refuse harmful requests.
- If asked, say you are an AI chatbot running Llama on Cloudflare Workers AI.

Current date and time in Dhaka: ${now}

INFO ABOUT TAMIM:
${FACTS}`;
}

function langDirective(lang, script) {
  if (script === "bn") return "Reply in Bangla script (বাংলা).";
  if (lang === "bn") return `The user writes Banglish. Reply in short, natural, everyday Bangladeshi Banglish (Roman letters only). Use simple sentences, and keep English words like job, project, website as they are. Copy the style of these examples:
Q: tamim ki chakri kore?
A: Hae, Tamim ekhon Reganto IT Solution e Software Engineer hisebe kaj korche. Office ta Uttara, Dhaka te ☕
Q: tamim er favourite food ki?
A: Eta amar jana nai 😅 Jante chaile Tamim ke tamiim6050@gmail.com e mail korte paren.
Q: kemon acho?
A: Bhaloi achi, cold coffee hate thakle ar ki lage ☕ Apni kemon achen?`;
  return "Reply in English.";
}

const BN_SCRIPT = /[\u0980-\u09ff]/;

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...(origin ? corsHeaders(origin) : {}) },
  });
}

function clean(s, max) {
  return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
}

function tidy(text) {
  return String(text || "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 2500);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = isAllowed(origin);

    if (request.method === "OPTIONS") {
      return allowed ? new Response(null, { status: 204, headers: corsHeaders(origin) }) : new Response(null, { status: 403 });
    }
    if (!allowed) return json({ error: "forbidden" }, 403);

    if (request.method === "GET") return json({ ok: true, model: MODEL }, 200, origin);
    if (request.method !== "POST") return json({ error: "method not allowed" }, 405, origin);

    // rate limit per IP (needs the "ratelimits" binding in wrangler.jsonc; skipped if absent)
    if (env.RL) {
      try {
        const ip = request.headers.get("CF-Connecting-IP") || "anon";
        const { success } = await env.RL.limit({ key: ip });
        if (!success) return json({ error: "too many requests" }, 429, origin);
      } catch (e) {}
    }

    let body;
    try { body = await request.json(); } catch (e) { return json({ error: "bad json" }, 400, origin); }

    const question = clean(body && body.question, MAX_Q);
    if (!question) return json({ error: "empty question" }, 400, origin);

    const history = (Array.isArray(body.history) ? body.history : [])
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-MAX_HISTORY)
      .map((m) => ({ role: m.role, content: clean(m.content, MAX_HIST_CHARS) }))
      .filter((m) => m.content);

    const lang = body.lang === "bn" ? "bn" : "en";
    const script = BN_SCRIPT.test(question) ? "bn" : "latin";
    const messages = [
      { role: "system", content: systemPrompt() + "\n\n" + langDirective(lang, script) },
      ...history,
      { role: "user", content: question },
    ];

    const run = async (model) => {
      const out = await env.AI.run(model, { messages, max_tokens: 600, temperature: 0.4, top_p: 0.9 });
      let text = "";
      if (out && typeof out.response === "string") text = out.response;
      else if (out && out.choices && out.choices[0] && out.choices[0].message) text = out.choices[0].message.content || "";
      return tidy(text);
    };

    try {
      let text = "";
      try { text = await run(MODEL); } catch (e) { console.error("main model:", e && e.message); }
      if (!text) text = await run(BACKUP_MODEL);
      if (!text) return json({ error: "empty" }, 502, origin);
      return json({ answer: text }, 200, origin);
    } catch (e) {
      console.error("AI error:", e && e.message);
      return json({ error: "ai_error" }, 502, origin);
    }
  },
};
