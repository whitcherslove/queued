// Queued · ask — chat with Gemini about one item in the user's library
// Secrets: GEMINI_API_KEY, optional GEMINI_MODEL (default gemini-2.5-flash), optional GEMINI_FALLBACK_MODEL
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

/** Gemini call with a readable error. If web search (grounding) is refused — free tier on newer models, daily limit — retry without it. */
async function gemini(model: string, body: any): Promise<string> {
  const key = Deno.env.get('GEMINI_API_KEY') ?? '';
  if (!key) throw new Error('GEMINI_API_KEY is not set in this Supabase project (Edge Functions → Secrets).');
  const call = async (b: any) => {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b)
    });
    const raw = await r.text();
    if (!r.ok) {
      let msg = raw.slice(0, 300);
      try { msg = JSON.parse(raw)?.error?.message ?? msg; } catch { /* plain text */ }
      const e = new Error(`Gemini ${model} ${r.status}: ${msg}`) as Error & { status?: number }; e.status = r.status; throw e;
    }
    const j = JSON.parse(raw);
    const text = (j.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('').trim();
    if (!text) throw new Error(`Gemini ${model}: empty answer (${j.candidates?.[0]?.finishReason ?? 'no candidates'})`);
    return text;
  };
  try { return await call(body); }
  catch (e) {
    const status = (e as { status?: number }).status;
    // search not available / quota for grounding → answer from the model's own knowledge instead of failing
    if (body?.tools && (status === 400 || status === 403 || status === 429)) { const { tools: _t, ...rest } = body; return await call(rest); }
    throw e;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const { libraryId, question, mode, text, lang } = await req.json();
    // mode "deck": how a game runs on Steam Deck — which of 60 / 40 / 30 FPS holds steady and the settings for it.
    // Kept on the game per Deck model (any / LCD / OLED), so it's asked once for everybody; "again" asks anew.
    if (mode === 'deck') {
      const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
      const { data: lib } = await user.from('library').select('id, section, steam_appid, title:titles(id, title, year, data)').eq('id', libraryId).maybeSingle();
      const t = (lib as any)?.title;
      if (!lib || !t || !['console', 'pc', 'retro'].includes((lib as any).section)) return Response.json({ error: 'Not one of your games' }, { status: 400, headers: CORS });
      const opt = (text ?? {}) as { again?: boolean; model?: string };
      const model = opt.model === 'lcd' || opt.model === 'oled' ? opt.model : 'any';
      const kept = t.data?.deck_ai?.[model];
      if (kept && !opt.again) return Response.json({ deck: kept }, { headers: CORS });
      const { data: okAi } = await user.rpc('ai_take', { kind: 'deck' });
      if (okAi === false) return Response.json({ error: 'You’ve used today’s AI picks — try again tomorrow.' }, { status: 429, headers: CORS });
      // official Deck status (Valve) and ProtonDB tier, when we know the Steam app — given to the AI and shown in the card
      const appid = Number((lib as any).steam_appid) || null;
      let verified: string | null = null, proton: string | null = null;
      if (appid) {
        try {
          const v = await (await fetch(`https://store.steampowered.com/saleaction/ajaxgetdeckappcompatibilityreport?nAppID=${appid}&l=english`, { signal: AbortSignal.timeout(6000) })).json();
          verified = ({ 1: 'Unsupported', 2: 'Playable', 3: 'Verified' } as Record<number, string>)[v?.results?.resolved_category] ?? null;
        } catch { /* no status */ }
        try {
          const pd = await (await fetch(`https://www.protondb.com/api/v1/reports/summaries/${appid}.json`, { signal: AbortSignal.timeout(6000) })).json();
          proton = pd?.tier && pd.tier !== 'pending' ? String(pd.tier) : null;
        } catch { /* no tier */ }
      }
      // the frame rates to weigh: OLED's 90 Hz screen makes 90 and 45 the natural steps; LCD (60 Hz) has 60 / 40 (at 40 Hz) / 30
      const RATES = model === 'oled' ? ['90', '60', '45', '30'] : ['60', '40', '30'];
      const which = model === 'oled' ? 'Steam Deck OLED (90 Hz screen, a bit better battery)' : model === 'lcd' ? 'Steam Deck LCD (60 Hz screen)' : 'Steam Deck (LCD; say if OLED differs)';
      const sys = `You help people set up PC games on the ${which}. Game: "${t.title}"${t.year ? ' (' + t.year + ')' : ''}.${verified ? ' Valve rates it ' + verified + ' on Deck.' : ''}${proton ? ' ProtonDB tier: ' + proton + '.' : ''}
Look up real Deck reports (ShareDeck, ProtonDB, Steam Deck forums, Deck reviewers) for the latest version of the game. If you don't really know how it runs, say "unknown".
The frame rates to judge: ${RATES.join(', ')}.
Return only JSON: {"fps": {${RATES.map((r) => '"' + r + '": "yes" | "no" | "maybe"').join(', ')}}, "best": ${RATES.join(' | ')} | 0,
 "sets": {${RATES.map((r) => '"' + r + '": {"game": [{"name": string, "value": string}], "deck": [{"name": string, "value": string}], "battery": string}').join(', ')}}, "note": string, "sure": "high" | "medium" | "low"}
- fps: can it hold that frame rate steadily (not average) with sensible settings. best: the one to choose (0 = it doesn't run well).
- sets: settings for EACH frame rate that isn't "no" (leave out the "no" ones):
  game: up to 6 in-game settings for that frame rate (preset, upscaling and its mode, the heaviest options to lower or turn off);
  deck: up to 4 Steam Deck quick-menu settings (frame limit, refresh rate, TDP limit, half-rate shading, scaling filter) — only ones that matter;
  battery: rough play time with those settings, like "about 2.5 h".
- note: one short sentence on what to watch out for (a heavy area, a known issue, a fix). Plain words.`;
      const body = { systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: 'user', parts: [{ text: 'How should I set it up?' }] }], tools: [{ google_search: {} }] };
      const m1 = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash', m2 = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-3.5-flash-lite';
      let out: string; try { out = await gemini(m1, body); } catch { out = await gemini(m2, body); }
      let j: any = null;
      try { const m = out.match(/\{[\s\S]*\}/); j = m ? JSON.parse(m[0]) : null; } catch { j = null; }
      if (!j) return Response.json({ error: 'The AI didn’t answer properly — try again.' }, { headers: CORS });
      const yn = (v: unknown) => (['yes', 'no', 'maybe'].includes(String(v)) ? String(v) : 'maybe');
      const pairs = (v: unknown, n: number) => (Array.isArray(v) ? v : []).map((x: any) => ({ name: String(x?.name ?? '').slice(0, 40), value: String(x?.value ?? '').slice(0, 60) })).filter((x) => x.name && x.value).slice(0, n);
      const best = [...RATES.map(Number), 0].includes(Number(j.best)) ? Number(j.best) : 0;
      const fps = Object.fromEntries(RATES.map((r) => [r, yn(j.fps?.[r])])) as Record<string, string>;
      const sets: Record<string, { game: { name: string; value: string }[]; deck: { name: string; value: string }[]; battery: string }> = {};
      RATES.forEach((f) => {
        const x = j.sets?.[f] ?? (Number(f) === best ? j : null);   // (an answer in the old shape: the settings are for the best pick)
        if (x && fps[f] !== 'no') sets[f] = { game: pairs(x.game, 6), deck: pairs(x.deck, 4), battery: String(x.battery ?? '').slice(0, 40) };
      });
      const deck = {
        rates: RATES, fps, best, sets, note: String(j.note ?? '').slice(0, 300),
        sure: ['high', 'medium', 'low'].includes(String(j.sure)) ? String(j.sure) : 'low', verified, proton, model, at: new Date().toISOString()
      };
      const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
      const { data: cur } = await admin.from('titles').select('data').eq('id', t.id).maybeSingle();
      const data = ((cur as any)?.data ?? {}) as Record<string, any>;
      await admin.from('titles').update({ data: { ...data, deck_ai: { ...(data.deck_ai ?? {}), [model]: deck } } }).eq('id', t.id);
      return Response.json({ deck }, { headers: CORS });
    }
    // mode "content": what's in a book — sex scenes (none / mild / explicit) and other content warnings.
    // Kept on the book itself, so it's asked once for everybody; "again" asks anew.
    if (mode === 'content') {
      const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
      const { data: lib } = await user.from('library').select('id, section, title:titles(id, title, year, directors, data)').eq('id', libraryId).maybeSingle();
      const t = (lib as any)?.title;
      if (!lib || !t || (lib as any).section !== 'books') return Response.json({ error: 'Not one of your books' }, { status: 400, headers: CORS });
      if (t.data?.content_ai && !(text as { again?: boolean } | undefined)?.again) return Response.json({ content: t.data.content_ai }, { headers: CORS });
      const { data: okAi } = await user.rpc('ai_take', { kind: 'content' });
      if (okAi === false) return Response.json({ error: 'You’ve used today’s AI picks — try again tomorrow.' }, { status: 429, headers: CORS });
      const who = (t.directors ?? []).slice(0, 2).join(', ');
      const series = t.data?.series ? ` It is part of the series "${t.data.series.name}"${t.data.series.position ? ', volume ' + t.data.series.position : ''}.` : '';
      const sys = `You check books for content, like a parents' guide. Book: "${t.title}"${who ? ' by ' + who : ''}${t.year ? ' (' + t.year + ')' : ''}.${series}
Answer for THIS book (this volume, if it's a series). No plot spoilers. If you don't really know this book, say "unknown" rather than guess.
Return only JSON: {"sex": "none" | "mild" | "explicit" | "unknown", "sex_note": string, "warnings": string[], "note": string, "sure": "high" | "medium" | "low"}
- sex: none = no sex scenes; mild = sex happens but fades to black / not described in detail; explicit = described on the page.
- sex_note: one short line on what kind (e.g. "several explicit scenes, one non-consensual"); empty if none.
- warnings: up to 6 short labels of other heavy content (e.g. "Violence", "Sexual assault", "Self-harm", "Drug use", "Abuse", "Gore", "Suicide").
- note: one or two plain sentences that sum it up for someone deciding whether to read it.`;
      const body = { systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: 'user', parts: [{ text: 'Check this book.' }] }], tools: [{ google_search: {} }] };
      const m1 = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash', m2 = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-3.5-flash-lite';
      let out: string; try { out = await gemini(m1, body); } catch { out = await gemini(m2, body); }
      let j: any = null;
      try { const m = out.match(/\{[\s\S]*\}/); j = m ? JSON.parse(m[0]) : null; } catch { j = null; }
      if (!j) return Response.json({ error: 'The AI didn’t answer properly — try again.' }, { headers: CORS });
      const pick = (v: unknown, ok: string[], d: string) => (ok.includes(String(v)) ? String(v) : d);
      const content = {
        sex: pick(j.sex, ['none', 'mild', 'explicit', 'unknown'], 'unknown'), sex_note: String(j.sex_note ?? '').slice(0, 200),
        warnings: (Array.isArray(j.warnings) ? j.warnings : []).map((x: unknown) => String(x).slice(0, 40)).filter(Boolean).slice(0, 6),
        note: String(j.note ?? '').slice(0, 400), sure: pick(j.sure, ['high', 'medium', 'low'], 'low'), at: new Date().toISOString()
      };
      // kept on the book (titles are shared; only the server may write them)
      const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
      const { data: cur } = await admin.from('titles').select('data').eq('id', t.id).maybeSingle();
      await admin.from('titles').update({ data: { ...((cur as any)?.data ?? {}), content_ai: content } }).eq('id', t.id);
      return Response.json({ content }, { headers: CORS });
    }
    // AI usage: counted per person, with a daily limit (set in Admin → Settings); the admin has none
    {
      const { data: okAi } = await createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
        .rpc('ai_take', { kind: mode === 'translate' ? 'translate' : mode === 'tonight' ? 'tonight' : mode === 'recap' ? 'recap' : 'ask' });
      if (okAi === false) return Response.json({ error: 'You’ve used today’s AI picks — try again tomorrow.' }, { status: 429, headers: CORS });
    }
    // mode "translate": a book description in the language you read in (signed-in users only)
    if (mode === 'translate') {
      const { data: who } = await createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } }).auth.getUser();
      if (!who?.user) return Response.json({ error: 'Sign in first' }, { status: 401, headers: CORS });
      const src = String(text ?? '').slice(0, 6000); if (!src) return Response.json({ text: '' }, { headers: CORS });
      const target = lang === 'ru' ? 'Russian' : 'English';
      const tBody = { systemInstruction: { parts: [{ text: `Translate this book description into natural, literary ${target}. Keep names as they are usually written in ${target} editions. Reply with the translation only.` }] }, contents: [{ role: 'user', parts: [{ text: src }] }] };
      const m1 = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash', m2 = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-3.5-flash-lite';
      let out: string; try { out = await gemini(m1, tBody); } catch { out = await gemini(m2, tBody); }
      return Response.json({ text: out }, { headers: CORS });
    }
    // mode "tonight": pick one thing from your backlog for tonight (time, mood, what you've liked)
    if (mode === 'tonight') {
      const { data: who } = await createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } }).auth.getUser();
      if (!who?.user) return Response.json({ error: 'Sign in first' }, { status: 401, headers: CORS });
      const reqBody = text as { wish?: string; candidates?: unknown[]; liked?: unknown[]; skip?: string[] } | undefined;
      const cands = (reqBody?.candidates ?? []).slice(0, 120);
      if (!cands.length) return Response.json({ error: 'Your backlog is empty.' }, { status: 400, headers: CORS });
      const tBody = {
        systemInstruction: { parts: [{ text:
          'You help someone pick ONE thing from their own backlog for tonight. The backlog mixes movies, TV shows, games and books (the "kind" field) — treat every kind as equally possible and don’t lean towards one kind unless the wish asks for it; games have a \"platform\" (ps5, pc, steam-deck, switch…) — if the wish names a device or a place (\"on the Steam Deck\", \"on the couch\", \"on the go\"), pick a game on a fitting platform; their favourites ("liked") are taste hints across kinds, not a reason to pick the same kind. Consider the time they have (runtime, episode length, time to beat / to read) and their mood. ' +
          'Use what they rated highly as taste hints. Never pick an id from "skip". Reply ONLY with JSON: {"id": "<id from the list>", "why": "<one or two warm sentences, in the language of the wish>"}. No markdown.' }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify({ wish: reqBody?.wish ?? 'something good tonight', skip: reqBody?.skip ?? [], liked: (reqBody?.liked ?? []).slice(0, 30), backlog: cands }) }] }]
      };
      const m1 = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash', m2 = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-3.5-flash-lite';
      let raw: string; try { raw = await gemini(m1, tBody); } catch { raw = await gemini(m2, tBody); }
      try { const j = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] ?? raw); return Response.json({ id: String(j.id), why: String(j.why ?? '') }, { headers: CORS }); }
      catch { return Response.json({ error: 'Couldn’t pick — try again.' }, { status: 502, headers: CORS }); }
    }
    // mode "recap": the year's verdict, a few roast lines and forecasts for next year — as JSON, short lines
    if (mode === 'recap') {
      const { data: who } = await createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } }).auth.getUser();
      if (!who?.user) return Response.json({ error: 'Sign in first' }, { status: 401, headers: CORS });
      const r = text as { facts?: unknown; year?: number } | undefined;
      const next = (r?.year ?? new Date().getFullYear()) + 1;
      const sys = `You are a witty friend looking at someone's year in movies, TV shows, games and books (the facts are JSON).
Write in English. Every item in the facts is tagged with its kind (movie, show, game, book) and release year: always treat it as that kind — e.g. a "movie" called The Odyssey is the film, never the poem. Use only the facts given; never invent numbers, titles or habits.
Return JSON: {"verdict": string, "roast": [string, string, string], "forecast": [string, string, string]}.
- verdict: the whole year in one punchy line, max 12 words, like a headline. No emoji.
- roast: 3 separate jokes, each max 20 words, each built on ONE specific fact (a title, a number, a contrast). Affectionate teasing, never mean, nothing about looks, health or private life.
- forecast: 3 predictions for ${next}, each max 18 words, starting with one emoji, specific and playful, following from the facts (a franchise they'll return to, a habit that continues, a backlog joke). No hedging words like "might".
Avoid clichés like "touch grass", "eyes haven't seen sunlight". No markdown.`;
      const tBody = {
        systemInstruction: { parts: [{ text: sys }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(r?.facts ?? {}).slice(0, 12000) }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 1 }
      };
      const m1 = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash', m2 = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-3.5-flash-lite';
      let out: string; try { out = await gemini(m1, tBody); } catch { out = await gemini(m2, tBody); }
      let j: { verdict?: unknown; roast?: unknown; forecast?: unknown } = {};
      try { j = JSON.parse(out.replace(/^```(json)?|```$/g, '').trim()); } catch { /* fall through */ }
      const lines = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 3) : []);
      const res = { verdict: String(j.verdict ?? '').trim(), roast: lines(j.roast), forecast: lines(j.forecast) };
      if (!res.verdict && !res.roast.length && !res.forecast.length) return Response.json({ error: 'The AI didn’t answer properly — try again.' }, { headers: CORS });
      return Response.json(res, { headers: CORS });
    }
    const q = String(question ?? '').trim();
    if (!libraryId || !q) return Response.json({ error: 'libraryId and question are required' }, { status: 400, headers: CORS });

    // act as the signed-in user, so row level security proves the item is theirs
    const auth = req.headers.get('Authorization') ?? '';
    const userDb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const { data: item, error } = await userDb.from('library').select('id, user_id, section, platform, overrides, title:titles(*)').eq('id', libraryId).single();
    if (error || !item) return Response.json({ error: 'Not found' }, { status: 404, headers: CORS });
    const t: any = { ...(item as any).title, ...((item as any).overrides ?? {}) };
    // the version you actually play: games often differ a lot between platforms (Harry Potter on PS1 vs PC vs Game Boy Color)
    const PLAT_NAME: Record<string, string> = { ps5: 'PlayStation 5', ps4: 'PlayStation 4', ps3: 'PlayStation 3', ps2: 'PlayStation 2', ps1: 'PlayStation (PS1)', psp: 'PSP', vita: 'PS Vita',
      'xbox-series': 'Xbox Series X|S', 'xbox-one': 'Xbox One', 'xbox-360': 'Xbox 360', xbox: 'Xbox', switch: 'Nintendo Switch', 'switch-2': 'Nintendo Switch 2', 'wii-u': 'Wii U', wii: 'Wii',
      gamecube: 'GameCube', n64: 'Nintendo 64', snes: 'SNES', nes: 'NES', '3ds': 'Nintendo 3DS', ds: 'Nintendo DS', gba: 'Game Boy Advance', gbc: 'Game Boy Color', gb: 'Game Boy',
      pc: 'PC', 'steam-deck': 'PC (Steam Deck)', psvr: 'PlayStation VR', 'psvr2-ps5': 'PlayStation VR2', 'psvr2-pc': 'PlayStation VR2 on PC' };
    const myPlat = t.kind === 'game' && (item as any).platform ? PLAT_NAME[(item as any).platform] ?? String((item as any).platform) : '';

    const { data: history } = await userDb.from('chats').select('role, content').eq('library_id', libraryId).order('created_at').limit(20);

    const context = [
      `Title: ${t.title}${t.year ? ` (${t.year})` : ''}`,
      t.kind === 'game' ? 'Type: video game' : t.kind === 'book' ? 'Type: book' : t.kind === 'tv' ? 'Type: TV show' : 'Type: movie',
      t.directors?.length ? `${t.kind === 'game' ? 'Developer' : t.kind === 'book' ? 'Author' : t.kind === 'tv' ? 'Created by' : 'Director'}: ${t.directors.join(', ')}` : '',
      myPlat ? `The user plays the ${myPlat} version. Versions of a game can differ a lot between platforms (levels, chapters, length) — answer about THIS version.` : '',
      t.kind === 'game' && t.data?.platforms?.length ? `Released on: ${t.data.platforms.map((p: any) => p.name).join(', ')}` : '',
      t.kind === 'game' && t.data?.ttb?.main ? `Time to beat (story): about ${t.data.ttb.main} h` : '',
      t.genres?.length ? `Genres: ${t.genres.join(', ')}` : '',
      t.overview ? `Overview: ${t.overview}` : ''
    ].filter(Boolean).join('\n');

    const body = {
      systemInstruction: { parts: [{ text:
        (t.kind === 'game'
          ? 'You are a friendly video game expert inside a personal backlog app. Answer questions about the game below. '
          : t.kind === 'book'
          ? 'You are a friendly literature expert inside a personal reading log. Answer questions about the book below; avoid spoilers unless asked. Reply in the language of the question. '
          : 'You are a friendly film and TV expert inside a personal watch-log app. Answer questions about the title below. ') +
        'Reply in the same language as the question, briefly (2–6 sentences) unless asked for more. ' +
        'Use web search for facts you are not sure about. Do not reveal major plot twists unless the user clearly asks about the plot or ending.\n\n' + context } ] },
      contents: [...(history ?? []).map((h: any) => ({ role: h.role, parts: [{ text: h.content }] })), { role: 'user', parts: [{ text: q }] }],
      tools: [{ google_search: {} }]
    };

    const primary = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash';
    const fallback = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-3.5-flash-lite';

    // mode "progress": estimate how far into the game the player is (0–100 %) from their description; saves it on the item
    if (mode === 'progress') {
      const pBody = {
        systemInstruction: { parts: [{ text:
          (t.kind === 'book' ? 'You estimate how far a reader is through a book (percent of the whole book). Use web search to check its structure (parts, chapters, key events). ' : 'You estimate a player\'s progress through a video game\'s main story. Use web search to check the game\'s structure (chapters, missions, bosses). ') +
          'Reply ONLY with JSON: {"progress": <integer 0-100>, "note": "<one short sentence: where that point is in the game>"}. No markdown.\n\n' + context } ] },
        contents: [{ role: 'user', parts: [{ text: 'Where I am: ' + q }] }],
        tools: [{ google_search: {} }]
      };
      let raw: string;
      try { raw = await gemini(primary, pBody); } catch (e) { if (!fallback) throw e; raw = await gemini(fallback, pBody); }
      const m = raw.match(/\{[\s\S]*\}/);
      let progress = NaN, note = '';
      try { const j = JSON.parse(m ? m[0] : raw); progress = Number(j.progress); note = String(j.note ?? ''); } catch { const n = raw.match(/(\d{1,3})\s*%?/); progress = n ? Number(n[1]) : NaN; }
      if (!Number.isFinite(progress)) return Response.json({ error: 'Couldn’t work out the progress — try describing it differently.' }, { status: 422, headers: CORS });
      progress = Math.max(0, Math.min(100, Math.round(progress)));
      const { error: upErr } = await userDb.from('library').update({ progress }).eq('id', libraryId);
      if (upErr) return Response.json({ error: upErr.message }, { status: 500, headers: CORS });
      return Response.json({ progress, note }, { headers: CORS });
    }
    let answer: string;
    try { answer = await gemini(primary, body); }
    catch (e) { if (!fallback) throw e; answer = await gemini(fallback, body); }

    const { error: insErr } = await userDb.from('chats').insert([
      { library_id: libraryId, role: 'user', content: q },
      { library_id: libraryId, role: 'model', content: answer }
    ]);
    if (insErr) return Response.json({ error: insErr.message }, { status: 500, headers: CORS });
    return Response.json({ answer }, { headers: CORS });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500, headers: CORS });
  }
});
