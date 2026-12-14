const STOP_WORDS = new Set([
  "the", "is", "a", "an", "of", "to", "for", "in", "on", "at", "and", "or", "what", "when", "where", "how", "do", "does", "can", "i", "me", "my", "please", "tell", "about", "are", "there", "this", "that", "you", "your", "we", "with", "be", "it", "get", "वे", "क्या", "कैसे", "कहाँ", "कब", "कौन", "है", "हैं", "का", "की", "के", "को", "में", "से", "पर", "मुझे", "बताएं", "बताइए", "कर", "सकता", "सकती", "हैं", "और", "एक", "मेरी", "मेरा"
]);

function normalize(value) {
  return String(value || "").normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

function tokens(value) {
  return normalize(value).split(" ").filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

function detectLanguage(question, requested = "auto") {
  if (requested === "en" || requested === "hi") return requested;
  return /[\u0900-\u097f]/u.test(question) ? "hi" : "en";
}

function matchFaq(question, faqs) {
  const queryTokens = new Set(tokens(question));
  if (!queryTokens.size) return { faq: null, confidence: 0.12 };

  let bestFaq = null;
  let bestScore = 0;
  for (const faq of faqs) {
    const terms = [...(faq.keywords || []), ...(faq.keywordsHi || []), faq.question, faq.questionHi, faq.category]
      .filter(Boolean);
    const faqTokens = new Set(terms.flatMap(tokens));
    let overlap = 0;
    for (const token of queryTokens) if (faqTokens.has(token)) overlap += 1;
    const queryCoverage = overlap / queryTokens.size;
    const faqCoverage = overlap / Math.max(faqTokens.size, 1);
    const phraseBoost = terms.some((term) => normalize(term).includes(" ") && normalize(term).length > 4 && normalize(question).includes(normalize(term))) ? 0.18 : 0;
    const score = Math.min(1, queryCoverage * 0.66 + faqCoverage * 0.34 + phraseBoost);
    if (score > bestScore) { bestScore = score; bestFaq = faq; }
  }

  const confidence = Math.round(Math.min(0.99, 0.22 + bestScore * 0.77) * 100) / 100;
  return bestScore >= 0.18 ? { faq: bestFaq, confidence } : { faq: null, confidence: Math.min(confidence, 0.39) };
}

module.exports = { normalize, tokens, detectLanguage, matchFaq };
