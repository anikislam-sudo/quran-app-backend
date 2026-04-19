import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { HTTPException } from "hono/http-exception";

// Types
interface Verse {
  id: number;
  text: string;
  translation: string;
  transliteration?: string;
}

interface Surah {
  id: number;
  name: string;
  transliteration: string;
  translation: string;
  type: "meccan" | "medinan";
  total_verses: number;
  verses: Verse[];
}

// Load metadata and fetch all surahs with verses
const quranModule = await import("quran-json");
const surahsMeta = quranModule.default ?? quranModule;

console.log("🔄 Loading complete Quran data...");
const quranData: Surah[] = [];

for (const meta of surahsMeta) {
  const response = await fetch(meta.link);
  const fullSurah = await response.json();

  quranData.push({
    id: meta.id,
    name: meta.name,
    transliteration: meta.transliteration,
    translation: meta.translation,
    type: meta.type as "meccan" | "medinan",
    total_verses: meta.total_verses,
    verses: fullSurah.verses,
  });

  console.log(`  ✅ Loaded Surah ${meta.id}: ${meta.name}`);
}

console.log(
  `✅ Quran loaded: ${quranData.length} surahs, ${quranData.reduce((sum, s) => sum + s.verses.length, 0)} verses`,
);

// Pre-compute metadata
const surahsMetadata = quranData.map((s) => ({
  id: s.id,
  name: s.name,
  transliteration: s.transliteration,
  translation: s.translation,
  type: s.type,
  total_verses: s.total_verses,
}));

// Helper functions
const parseId = (raw: string) => {
  const id = parseInt(raw);
  if (isNaN(id) || id < 1 || id > 114)
    throw new HTTPException(400, { message: "Invalid ID (must be 1-114)" });
  return id;
};

const searchVerse = (query: string, limit: number, offset: number = 0) => {
  const results = [];
  let skipped = 0;

  for (const surah of quranData) {
    for (const verse of surah.verses) {
      if (verse.translation.toLowerCase().includes(query)) {
        if (skipped < offset) {
          skipped++;
          continue;
        }
        results.push({
          surah_id: surah.id,
          surah_name: surah.name,
          surah_transliteration: surah.transliteration,
          surah_translation: surah.translation,
          verse_id: verse.id,
          text: verse.text,
          translation: verse.translation,
          transliteration: verse.transliteration,
        });
        if (results.length >= limit) return results;
      }
    }
  }
  return results;
};

const getTotalMatches = (query: string): number => {
  let total = 0;
  for (const surah of quranData) {
    for (const verse of surah.verses) {
      if (verse.translation.toLowerCase().includes(query)) {
        total++;
      }
    }
  }
  return total;
};

// App
const app = new Hono();

app.use("*", logger());
app.use("*", cors());

// Routes
app.get("/", (c) =>
  c.json({
    message: "Quran API is running",
    total_surahs: quranData.length,
    total_verses: quranData.reduce((sum, s) => sum + s.verses.length, 0),
  }),
);

app.get("/health", (c) => c.json({ ok: true, total_surahs: quranData.length }));

// GET /api/surahs - List all surahs (metadata only)
app.get("/api/surahs", (c) => c.json(surahsMetadata));

// GET /api/surah/:id - Get complete surah with verses
app.get("/api/surah/:id", (c) => {
  const id = parseId(c.req.param("id"));
  const surah = quranData[id - 1];
  if (!surah) throw new HTTPException(404, { message: "Surah not found" });
  return c.json(surah);
});

// GET /api/search - Search across all verses
app.get("/api/search", (c) => {
  const query = c.req.query("q")?.toLowerCase().trim();
  if (!query || query.length < 2) {
    return c.json({
      results: [],
      total: 0,
      totalAvailable: 0,
      query: query || "",
    });
  }

  const limit = Math.min(Number(c.req.query("limit") || 10), 200);
  const offset = Number(c.req.query("offset") || 0);
  const results = searchVerse(query, limit, offset);
  const totalAvailable = getTotalMatches(query);

  return c.json({
    results,
    total: results.length,
    totalAvailable,
    query,
    limit,
    offset,
  });
});

// Error handlers
app.onError((err, c) => {
  console.error(err);
  const status = err instanceof HTTPException ? err.status : 500;
  const message = err instanceof HTTPException ? err.message : "Server error";
  return c.json({ error: message }, status);
});

app.notFound((c) => c.json({ error: "Endpoint not found" }, 404));

// Start
const port = process.env.PORT || 3001;
console.log(`\n🚀 Server running on http://localhost:${port}`);
console.log(`📖 API ready:`);
console.log(`   - GET /api/surahs`);
console.log(`   - GET /api/surah/:id`);
console.log(`   - GET /api/search?q=mercy&limit=10`);

export default { port, fetch: app.fetch };
