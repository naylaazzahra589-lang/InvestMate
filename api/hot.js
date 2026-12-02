// InvestMate - Vercel serverless function: /api/hot
// Pulls trending symbols + popular Indonesian (IDX) stocks from Yahoo Finance's public JSON endpoints.
// Unofficial endpoints: Yahoo can change or rate-limit them. The website falls back to its news snapshot if this fails.

const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; InvestMate/1.0)", "Accept": "application/json" };
const IDX = ["BBCA","BBRI","BMRI","BBNI","TLKM","ASII","UNVR","GOTO","ADRO","AMRT","ICBP","INDF","ANTM","BRIS","MDKA","PTBA","ITMG","UNTR","KLBF","CPIN","BRPT","AMMN","BREN","EMTK","MEDC","SMGR","INKP","PGAS","ACES","MAPI"];

async function getJSON(url) {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

async function quote(symbol) {
  const d = await getJSON("https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(symbol) + "?range=5d&interval=1d");
  const c = d && d.chart && d.chart.result && d.chart.result[0];
  if (!c) throw new Error("no data for " + symbol);
  const m = c.meta || {};
  const closes = ((c.indicators && c.indicators.quote && c.indicators.quote[0].close) || []).filter(v => v != null);
  const price = m.regularMarketPrice != null ? m.regularMarketPrice : closes[closes.length - 1];
  const prev = closes.length > 1 ? closes[closes.length - 2] : m.chartPreviousClose;
  if (price == null || !prev) throw new Error("incomplete data for " + symbol);
  return { symbol, name: m.shortName || m.longName || symbol, price, currency: m.currency || "", change: (price / prev - 1) * 100 };
}

module.exports = async (req, res) => {
  try {
    const region = String((req.query && req.query.region) || "US").toUpperCase().slice(0, 2);
    let symbols = [];
    try {
      const t = await getJSON("https://query1.finance.yahoo.com/v1/finance/trending/" + region + "?count=12");
      symbols = ((t.finance.result[0].quotes) || []).map(q => q.symbol);
    } catch (e) { /* trending list is optional */ }
    const [tr, ix] = await Promise.all([
      Promise.allSettled(symbols.slice(0, 12).map(quote)),
      Promise.allSettled(IDX.map(s => quote(s + ".JK")))
    ]);
    const ok = a => a.filter(x => x.status === "fulfilled").map(x => x.value);
    const trending = ok(tr);
    const idx = ok(ix).sort((a, b) => b.change - a.change);
    if (!trending.length && !idx.length) throw new Error("Yahoo Finance returned no data");
    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    res.status(200).json({
      ok: true,
      t: new Date().toISOString(),
      source: "Yahoo Finance",
      trending,
      gainers: idx.slice(0, 6),
      losers: idx.slice(-6).reverse()
    });
  } catch (e) {
    res.status(502).json({ ok: false, error: String(e.message || e) });
  }
};
